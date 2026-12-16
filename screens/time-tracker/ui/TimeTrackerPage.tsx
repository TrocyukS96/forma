'use client';

import { SignInButton } from '@/features/auth';
import { useElapsedTimer, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { lifeAreaName, TimeEntryFields, type TimeEntryDraft } from '@/features/time-tracking/ui/time-entry-fields';
import { TimeTrackerShell } from '@/features/time-tracking/ui/time-tracker-shell';
import { browserTimeZone, calendarDateOfInstant, addCalendarDays, zonedDayStart } from '@/shared/lib/planner/calendar-date';
import { fetchTimeEntries } from '@/entities/time-tracking/api/time-tracking-client';
import { formatElapsed, LONG_TIMER_MS, overlapMs } from '@/shared/lib/time-tracking/time-entry-stats';
import type { DailyTimeSummary } from '@/shared/lib/time-tracking/time-entry-stats';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
import { Button } from '@/shared/ui/button';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

const emptyDraft: TimeEntryDraft = { title: '', lifeAreaId: '', projectId: '', taskId: '' };

function clock(iso: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(new Date(iso));
}

export function TimeTrackerPage() {
  const t = useTranslations('timeTracker');
  const locale = useLocale();
  const tracking = useTimeTracking();
  const clockState = useElapsedTimer();
  const [draft, setDraft] = useState<TimeEntryDraft>(emptyDraft);
  const timeZone = useSyncExternalStore(
    () => () => undefined,
    () => browserTimeZone(),
    () => null
  );
  const today = timeZone ? calendarDateOfInstant(new Date(), timeZone) : null;
  const [dayOffset, setDayOffset] = useState(0);
  const date = today ? addCalendarDays(today, dayOffset) : null;
  const [loaded, setLoaded] = useState<{
    date: string;
    entries: TimeEntryView[];
    summary: DailyTimeSummary;
    serverNowMs: number;
  } | null>(null);

  useEffect(() => {
    if (!tracking.userId || !date || !timeZone) return;
    let cancelled = false;
    void fetchTimeEntries({ date, timeZone, limit: 100 })
      .then((result) => {
        if (cancelled) return;
        setLoaded({
          date,
          entries: result.entries,
          summary: result.summary,
          serverNowMs: Date.parse(result.serverNow),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded({
            date,
            entries: [],
            summary: {
              totalMs: 0,
              completedMs: 0,
              activeMs: 0,
              byLifeArea: [],
              entryCount: 0,
              calendarDays: 1,
              daysWithTime: 0,
              averagePerCalendarDayMs: 0,
            },
            serverNowMs: Date.now(),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [date, timeZone, tracking.revision, tracking.userId]);

  const current = loaded?.date === date ? loaded : null;
  const entries = current?.entries ?? [];
  const summary = current?.summary ?? null;
  const loading = Boolean(tracking.userId && date && !current);

  const summaryAtMs = current?.serverNowMs ?? null;
  const clientNowMs = tracking.entry ? Date.parse(tracking.entry.startedAt) + clockState.elapsedMs : null;
  let liveDelta = 0;
  if (
    date &&
    timeZone &&
    today &&
    date === today &&
    tracking.entry &&
    summaryAtMs != null &&
    clientNowMs != null &&
    clientNowMs > summaryAtMs &&
    Date.parse(tracking.entry.startedAt) <= summaryAtMs
  ) {
    liveDelta = overlapMs(
      new Date(summaryAtMs),
      new Date(clientNowMs),
      zonedDayStart(date, timeZone),
      zonedDayStart(addCalendarDays(date, 1), timeZone)
    );
  }

  const displaySummary = summary
    ? {
        ...summary,
        activeMs: summary.activeMs + liveDelta,
        totalMs: summary.totalMs + liveDelta,
        byLifeArea: summary.byLifeArea.map((area) =>
          tracking.entry && area.lifeAreaId === tracking.entry.lifeAreaId
            ? { ...area, ms: area.ms + liveDelta }
            : area
        ),
      }
    : null;

  const completed = entries.filter((entry) => entry.endedAt);

  const submit = async () => {
    const title = draft.title.trim();
    if (!title) return;
    const result = await tracking.start({
      title,
      lifeAreaId: draft.lifeAreaId || null,
      projectId: draft.projectId || null,
      taskId: draft.taskId || null,
      timeZone: timeZone ?? undefined,
    });
    if (result === 'started') setDraft(emptyDraft);
  };

  return (
    <TimeTrackerShell>
      {!tracking.userId ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
          <div className="mt-4 max-w-xs">
            <SignInButton />
          </div>
        </section>
      ) : (
        <>
          <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <TimeEntryFields idPrefix="page-timer" value={draft} onChange={setDraft} lifeAreas={tracking.lifeAreas} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-3xl tabular-nums">{tracking.entry ? clockState.label : '00:00:00'}</p>
              {tracking.entry ? (
                <Button type="button" variant="destructive" disabled={tracking.busy} onClick={() => void tracking.stop()}>
                  {t('stop')}
                </Button>
              ) : (
                <Button type="button" disabled={tracking.busy || !draft.title.trim()} onClick={() => void submit()}>
                  {t('start')}
                </Button>
              )}
            </div>
            {tracking.entry ? (
              <p className="truncate text-sm text-muted-foreground">
                <span className="mr-2 inline-block size-2 rounded-full align-middle" style={{ backgroundColor: tracking.entry.lifeAreaColor ?? '#9299A4' }} />
                {tracking.entry.title}
              </p>
            ) : null}
            {clockState.elapsedMs > LONG_TIMER_MS && tracking.entry ? (
              <p className="text-sm text-amber-700 dark:text-amber-300">{t('longTimer')}</p>
            ) : null}
          </section>

          <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{t('todaySummary')}</h2>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('previousDay')}
                  disabled={!date}
                  onClick={() => setDayOffset((value) => value - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span className="min-w-32 text-center text-sm">
                  {date && timeZone
                    ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', timeZone }).format(
                        zonedDayStart(date, timeZone)
                      )
                    : t('loading')}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('nextDay')}
                  disabled={!date || !today || date >= today}
                  onClick={() => setDayOffset((value) => value + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
            {displaySummary ? (
              <>
                <p className="font-mono text-2xl tabular-nums">{formatElapsed(displaySummary.totalMs)}</p>
                <p className="text-xs text-muted-foreground">
                  {t('completedTime', { time: formatElapsed(displaySummary.completedMs) })}
                  {' · '}
                  {t('activeTime', { time: formatElapsed(displaySummary.activeMs) })}
                </p>
                {displaySummary.totalMs > 0 ? (
                  <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                    {displaySummary.byLifeArea.map((area) => (
                      <div
                        key={area.lifeAreaId ?? area.key ?? 'none'}
                        style={{ width: `${(area.ms / displaySummary.totalMs) * 100}%`, backgroundColor: area.color ?? '#9299A4' }}
                      />
                    ))}
                  </div>
                ) : null}
                <ul className="space-y-1 text-sm">
                  {displaySummary.byLifeArea.map((area) => (
                    <li key={area.lifeAreaId ?? area.key ?? 'none'} className="flex items-center justify-between gap-3">
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: area.color ?? '#9299A4' }} />
                        <span className="truncate">
                          {area.key
                            ? lifeAreaName(
                                { key: area.key, title: area.title, titleOverridden: area.titleOverridden },
                                t as (key: string) => string
                              )
                            : t('lifeAreas.OTHER')}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums">{formatElapsed(area.ms)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{loading ? t('loading') : t('emptyHistory')}</p>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold">{t('history')}</h2>
            {completed.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">{t('emptyHistory')}</p>
            ) : (
              <ul className="space-y-2">
                {completed.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-3">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.lifeAreaColor ?? '#9299A4' }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{entry.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[
                          entry.lifeAreaKey
                            ? lifeAreaName(
                                {
                                  key: entry.lifeAreaKey,
                                  title: entry.lifeAreaTitle,
                                  titleOverridden: entry.lifeAreaTitleOverridden,
                                },
                                t as (key: string) => string
                              )
                            : null,
                          entry.projectTitleSnapshot || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {timeZone ? (
                        <p className="text-xs text-muted-foreground">
                          {clock(entry.startedAt, timeZone, locale)}
                          {entry.endedAt ? ` – ${clock(entry.endedAt, timeZone, locale)}` : ''}
                        </p>
                      ) : null}
                    </div>
                    <span className="font-mono text-sm tabular-nums">{formatElapsed(entry.overlapMs ?? 0)}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('resume')}
                      disabled={tracking.busy}
                      onClick={() =>
                        void tracking.resume({
                          id: entry.id,
                          title: entry.title,
                          projectId: entry.projectId,
                          taskId: entry.taskId,
                          weekLocalTaskId: entry.weekLocalTaskId,
                          lifeAreaId: entry.lifeAreaId,
                        })
                      }
                    >
                      <Play />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </TimeTrackerShell>
  );
}
