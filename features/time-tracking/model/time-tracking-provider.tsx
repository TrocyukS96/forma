'use client';

import {
  createIdempotencyKey,
  fetchActiveTimer,
  fetchLifeAreas,
  resumeTimer,
  startTimer,
  stopTimer,
  switchTimer,
  TimeTrackingClientError,
  type StartTimerBody,
} from '@/entities/time-tracking/api/time-tracking-client';
import { isAuthenticatedUser } from '@/entities/user';
import { useAccess } from '@/features/access';
import { browserTimeZone } from '@/shared/lib/planner/calendar-date';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { formatElapsed } from '@/shared/lib/time-tracking/time-entry-stats';
import {
  elapsedMs,
  emptyTimeTrackingSnapshot,
  reduceTimeTracking,
  type TimeTrackingAction,
  type TimeTrackingSnapshot,
  type TrackedEntryRef,
} from '@/shared/lib/time-tracking/time-tracking-state';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { useTranslations } from 'next-intl';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';

export interface StartTimerInput {
  title: string;
  description?: string;
  projectId?: string | null;
  taskId?: string | null;
  weekLocalTaskId?: string | null;
  lifeAreaId?: string | null;
  timeZone?: string;
}

interface PendingSwitch {
  input: StartTimerInput;
  active: TimeEntryView;
  idempotencyKey: string;
}

interface TimeTrackingContextValue {
  userId: string | null;
  entry: TrackedEntryRef | null;
  serverNowMs: number | null;
  monotonicOriginMs: number | null;
  lifeAreas: LifeAreaView[];
  busy: boolean;
  revision: number;
  start: (input: StartTimerInput) => Promise<'started' | 'conflict' | 'idle'>;
  stop: () => Promise<void>;
  resume: (source: {
    id: string;
    title: string;
    projectId?: string | null;
    taskId?: string | null;
    weekLocalTaskId?: string | null;
    lifeAreaId?: string | null;
  }) => Promise<void>;
  refresh: () => Promise<void>;
  reset: () => void;
  signalChange: () => void;
}

const TimeTrackingContext = createContext<TimeTrackingContextValue | null>(null);

function toRef(entry: TimeEntryView): TrackedEntryRef {
  return {
    id: entry.id,
    title: entry.title,
    startedAt: entry.startedAt,
    endedAt: entry.endedAt,
    projectTitleSnapshot: entry.projectTitleSnapshot,
    taskTitleSnapshot: entry.taskTitleSnapshot,
    lifeAreaId: entry.lifeAreaId,
    lifeAreaKey: entry.lifeAreaKey,
    lifeAreaColor: entry.lifeAreaColor,
    taskId: entry.taskId,
    weekLocalTaskId: entry.weekLocalTaskId,
    projectId: entry.projectId,
  };
}

export function timeTrackingErrorText(t: ReturnType<typeof useTranslations<'timeTracker'>>, error: unknown): string {
  if (!(error instanceof TimeTrackingClientError)) return t('errors.generic');
  switch (error.code) {
    case 'TITLE_REQUIRED':
    case 'TITLE_TOO_LONG':
    case 'DESCRIPTION_INVALID':
    case 'DESCRIPTION_TOO_LONG':
    case 'INVALID_TIME_ZONE':
    case 'CLIENT_TIME_FORBIDDEN':
    case 'INVALID_IDEMPOTENCY_KEY':
    case 'PROJECT_NOT_FOUND':
    case 'TASK_NOT_FOUND':
    case 'LOCAL_TASK_NOT_FOUND':
    case 'LIFE_AREA_NOT_FOUND':
    case 'LIFE_AREA_ARCHIVED':
    case 'CONFLICTING_LINKS':
    case 'CONFLICTING_PROJECT':
    case 'ACTIVE_TIMER_EXISTS':
    case 'ACTIVE_TIMER_CONFLICT':
    case 'IDEMPOTENCY_MISMATCH':
    case 'INVALID_RANGE':
    case 'INVALID_LIMIT':
    case 'NOT_FOUND':
    case 'NETWORK':
    case 'REQUEST_FAILED':
    case 'INVALID_INTERVAL':
    case 'ENDED_IN_FUTURE':
    case 'AMBIGUOUS_LOCAL_TIME':
    case 'NONEXISTENT_LOCAL_TIME':
    case 'INTERVAL_OVERLAP':
    case 'ACTIVE_ENTRY_LOCKED':
    case 'SOURCE_INVALID':
    case 'LIFE_AREA_TITLE_REQUIRED':
    case 'LIFE_AREA_TITLE_TOO_LONG':
    case 'LIFE_AREA_TITLE_TAKEN':
    case 'LIFE_AREA_COLOR_INVALID':
    case 'LIFE_AREA_ICON_INVALID':
    case 'LIFE_AREA_PROTECTED':
    case 'LIFE_AREA_IN_USE':
    case 'GOAL_BOUNDS_REQUIRED':
    case 'GOAL_BOUNDS_INVALID':
    case 'GOAL_NOT_FOUND':
    case 'GOAL_ALREADY_EXISTS':
      return t(`errors.${error.code}`);
    default:
      return t('errors.generic');
  }
}

export function TimeTrackingProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAccess();
  const userId = isAuthenticatedUser(profile) ? profile.id : null;
  const t = useTranslations('timeTracker');
  const snapshotRef = useRef<TimeTrackingSnapshot>(emptyTimeTrackingSnapshot);
  const [snapshot, setSnapshot] = useState<TimeTrackingSnapshot>(emptyTimeTrackingSnapshot);
  const busyRef = useRef(false);
  const [lifeAreas, setLifeAreas] = useState<LifeAreaView[]>([]);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<PendingSwitch | null>(null);
  const refreshLock = useRef<Promise<void> | null>(null);

  const apply = useCallback((action: TimeTrackingAction) => {
    const next = reduceTimeTracking(snapshotRef.current, action);
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const commit = useCallback(
    (entry: TimeEntryView | null, serverNow: string) => {
      apply({
        type: 'commit',
        entry: entry && entry.endedAt == null ? toRef(entry) : null,
        serverNowMs: Date.parse(serverNow),
        monotonicMs: performance.now(),
      });
      setRevision((value) => value + 1);
    },
    [apply]
  );

  const refresh = useCallback(async () => {
    if (!userId) return;
    if (refreshLock.current) return refreshLock.current;

    const run = (async () => {
      apply({ type: 'fetch-started' });
      const generation = snapshotRef.current.generation;
      try {
        const [active, areas] = await Promise.all([fetchActiveTimer(), fetchLifeAreas()]);
        apply({
          type: 'fetch-finished',
          generation,
          entry: active.entry ? toRef(active.entry) : null,
          serverNowMs: Date.parse(active.serverNow),
          monotonicMs: performance.now(),
        });
        setLifeAreas(areas.lifeAreas);
      } catch (error) {
        if (error instanceof TimeTrackingClientError && error.status === 401) {
          apply({ type: 'replace-user', userId: null });
          return;
        }
      }
    })();

    refreshLock.current = run;
    try {
      await run;
    } finally {
      refreshLock.current = null;
    }
  }, [apply, userId]);

  useEffect(() => {
    apply({ type: 'replace-user', userId });
    setPending(null);
    if (!userId) {
      setLifeAreas([]);
      return;
    }
    void refresh();
  }, [apply, refresh, userId]);

  useEffect(() => {
    if (!userId) return;

    const onFocus = () => {
      void refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('mindhaven-time-tracking');
      channel.onmessage = (event: MessageEvent<{ userId?: string }>) => {
        if (event.data?.userId !== userId) return;
        setRevision((value) => value + 1);
        void refresh();
      };
    }

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      channel?.close();
    };
  }, [refresh, userId]);

  const publish = useCallback(() => {
    if (!userId || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('mindhaven-time-tracking');
    channel.postMessage({ userId });
    channel.close();
  }, [userId]);

  const runMutation = useCallback(
    async (send: () => Promise<{ entry: TimeEntryView; serverNow: string }>) => {
      try {
        const result = await send();
        commit(result.entry, result.serverNow);
        publish();
      } catch (error) {
        if (error instanceof TimeTrackingClientError && error.code === 'NETWORK') {
          const result = await send();
          commit(result.entry, result.serverNow);
          publish();
          return;
        }
        throw error;
      }
    },
    [commit, publish]
  );

  const begin = useCallback(
    async (input: StartTimerInput, idempotencyKey = createIdempotencyKey()): Promise<'started' | 'conflict' | 'idle'> => {
      if (!userId || busyRef.current) return 'idle';
      busyRef.current = true;
      const body: StartTimerBody = {
        title: input.title,
        description: input.description,
        projectId: input.projectId || null,
        taskId: input.taskId || null,
        weekLocalTaskId: input.weekLocalTaskId || null,
        lifeAreaId: input.lifeAreaId || null,
        timeZone: input.timeZone || browserTimeZone(),
        idempotencyKey,
      };
      setBusy(true);
      try {
        await runMutation(() => startTimer(body));
        return 'started';
      } catch (error) {
        if (error instanceof TimeTrackingClientError && error.code === 'ACTIVE_TIMER_EXISTS' && error.active) {
          if (error.serverNow) commit(error.active, error.serverNow);
          setPending({ input, active: error.active, idempotencyKey: createIdempotencyKey() });
          return 'conflict';
        }
        toast.error(timeTrackingErrorText(t, error));
        return 'idle';
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [commit, runMutation, t, userId]
  );

  const stop = useCallback(async () => {
    const entry = snapshotRef.current.entry;
    if (!userId || !entry || busyRef.current) return;
    busyRef.current = true;
    const idempotencyKey = createIdempotencyKey();
    setBusy(true);
    try {
      await runMutation(() => stopTimer(entry.id, idempotencyKey));
    } catch (error) {
      toast.error(timeTrackingErrorText(t, error));
      void refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [refresh, runMutation, t, userId]);

  const resume = useCallback(
    async (source: {
      id: string;
      title: string;
      projectId?: string | null;
      taskId?: string | null;
      weekLocalTaskId?: string | null;
      lifeAreaId?: string | null;
    }) => {
      if (!userId || busyRef.current) return;
      const idempotencyKey = createIdempotencyKey();
      const timeZone = browserTimeZone();
      busyRef.current = true;
      setBusy(true);
      try {
        await runMutation(() =>
          resumeTimer(source.id, { timeZone, idempotencyKey, lifeAreaId: source.lifeAreaId })
        );
      } catch (error) {
        if (error instanceof TimeTrackingClientError && error.code === 'ACTIVE_TIMER_EXISTS' && error.active) {
          if (error.serverNow) commit(error.active, error.serverNow);
          setPending({
            input: {
              title: source.title,
              lifeAreaId: source.lifeAreaId,
              projectId: source.projectId,
              taskId: source.taskId,
              weekLocalTaskId: source.weekLocalTaskId,
              timeZone,
            },
            active: error.active,
            idempotencyKey: createIdempotencyKey(),
          });
          return;
        }
        toast.error(timeTrackingErrorText(t, error));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [commit, runMutation, t, userId]
  );

  const confirmSwitch = useCallback(async () => {
    if (!pending || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await runMutation(() =>
        switchTimer({
          title: pending.input.title,
          description: pending.input.description,
          projectId: pending.input.projectId || null,
          taskId: pending.input.taskId || null,
          weekLocalTaskId: pending.input.weekLocalTaskId || null,
          lifeAreaId: pending.input.lifeAreaId || null,
          timeZone: pending.input.timeZone || browserTimeZone(),
          idempotencyKey: pending.idempotencyKey,
          expectedActiveId: pending.active.id,
        })
      );
      setPending(null);
    } catch (error) {
      if (error instanceof TimeTrackingClientError && error.code === 'ACTIVE_TIMER_CONFLICT') {
        toast.error(t('errors.ACTIVE_TIMER_CONFLICT'));
        setPending(null);
        void refresh();
        return;
      }
      toast.error(timeTrackingErrorText(t, error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [pending, refresh, runMutation, t]);

  const signalChange = useCallback(() => {
    setRevision((value) => value + 1);
    publish();
  }, [publish]);

  const reset = useCallback(() => {
    apply({ type: 'replace-user', userId: null });
    setLifeAreas([]);
    setPending(null);
    setRevision((value) => value + 1);
  }, [apply]);

  const value = useMemo<TimeTrackingContextValue>(
    () => ({
      userId: snapshot.userId,
      entry: snapshot.entry,
      serverNowMs: snapshot.serverNowMs,
      monotonicOriginMs: snapshot.monotonicOriginMs,
      lifeAreas,
      busy,
      revision,
      start: begin,
      stop,
      resume,
      refresh,
      reset,
      signalChange,
    }),
    [begin, busy, lifeAreas, refresh, reset, resume, revision, signalChange, snapshot, stop]
  );

  return (
    <TimeTrackingContext.Provider value={value}>
      {children}
      <AlertDialog open={pending != null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('conflictTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('conflictBody', { title: pending?.active.title ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <Button type="button" onClick={() => void confirmSwitch()} disabled={busy}>
              {t('switchActivity')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TimeTrackingContext.Provider>
  );
}

export function useTimeTracking(): TimeTrackingContextValue {
  const context = useContext(TimeTrackingContext);
  if (!context) throw new Error('useTimeTracking must be used within TimeTrackingProvider');
  return context;
}

export function useElapsedTimer(): { label: string; elapsedMs: number } {
  const { entry, serverNowMs, monotonicOriginMs } = useTimeTracking();
  const startedAt = entry?.endedAt == null ? entry?.startedAt ?? null : null;
  const [sample, setSample] = useState<{ startedAt: string; elapsed: number } | null>(null);

  useEffect(() => {
    if (!startedAt || serverNowMs == null || monotonicOriginMs == null) return;
    const startedAtMs = Date.parse(startedAt);
    const tick = () => {
      setSample({
        startedAt,
        elapsed: elapsedMs({
          startedAtMs,
          serverNowMs,
          monotonicOriginMs,
          monotonicNowMs: performance.now(),
        }),
      });
    };
    const timeout = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, [monotonicOriginMs, serverNowMs, startedAt]);

  const elapsed = sample?.startedAt === startedAt ? sample.elapsed : 0;
  return { label: formatElapsed(elapsed), elapsedMs: elapsed };
}
