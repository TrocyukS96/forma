'use client';

import { ManualEntryDialog } from '@/features/time-tracking/ui/manual-entry-dialog';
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
import { ChevronLeft, ChevronRight, Pencil, Play, Plus } from 'lucide-react';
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
  const [editor, setEditor] = useState<TimeEntryView | 'new' | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const date = selectedDate ?? today;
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

  const displaySummary = summary && {
    activeMs: summary.activeMs + liveDelta,
    totalMs: summary.totalMs + liveDelta,
  };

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
            {!tracking.entry && (
              <TimeEntryFields idPrefix="page-timer" value={draft} onChange={setDraft} lifeAreas={tracking.lifeAreas} />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-3xl tabular-nums">{tracking.entry ? clockState.label : '00:00:00'}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setEditor('new')}>
                  <Plus />{t('addTime')}
                </Button>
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{t('todaySummary')}</h2>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('previousDay')}
                  disabled={!date}
                  onClick={() => date && setSelectedDate(addCalendarDays(date, -1))}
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
                  onClick={() => date && setSelectedDate(addCalendarDays(date, 1) === today ? null : addCalendarDays(date, 1))}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
            {displaySummary ? (
              <>
                <p className="font-mono text-2xl tabular-nums">{formatElapsed(displaySummary.totalMs)}</p>
                {displaySummary.activeMs > 0 && (
                  <p className="text-xs text-muted-foreground">{t('activeTime', { time: formatElapsed(displaySummary.activeMs) })}</p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{loading ? t('loading') : t('emptyHistory')}</p>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold">{t('history')}</h2>
            {loading ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : completed.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">{t('emptyHistory')}</p>
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {completed.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-1 px-2 py-3 sm:gap-3 sm:px-4">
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
                    <Button type="button" variant="ghost" size="icon-sm"
                      aria-label={`${t('editTime')} · ${entry.title}`} title={t('editTime')} onClick={() => setEditor(entry)}>
                      <Pencil />
                    </Button>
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
          <ManualEntryDialog
            open={editor !== null}
            entry={editor === 'new' ? null : editor}
            initialDraft={editor === 'new' ? draft : undefined}
            lifeAreas={tracking.lifeAreas}
            onOpenChange={(open) => { if (!open) setEditor(null); }}
            onSaved={(savedDate) => {
              if (editor === 'new') setDraft(emptyDraft);
              setSelectedDate(savedDate === today ? null : savedDate);
              tracking.signalChange();
            }}
          />
        </>
      )}
    </TimeTrackerShell>
  );
}
