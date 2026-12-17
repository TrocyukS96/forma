'use client';

import { TrackerDate, TrackerSelect } from '@/features/time-tracking/ui/tracker-controls';

import { SignInButton } from '@/features/auth';
import { fetchLifeAreaGoals, fetchTimeAnalytics } from '@/entities/time-tracking/api/time-tracking-client';
import { timeTrackingErrorText, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { AnalyticsBars } from '@/features/time-tracking/ui/analytics-bars';
import { AnalyticsDonut } from '@/features/time-tracking/ui/analytics-donut';
import { AnalyticsProjects } from '@/features/time-tracking/ui/analytics-projects';
import { LifeAreaGoalDialog } from '@/features/time-tracking/ui/life-area-goal-dialog';
import { LifeAreaIcon } from '@/features/time-tracking/ui/life-area-icon';
import { lifeAreaName } from '@/features/time-tracking/ui/time-entry-fields';
import { TimeTrackerShell } from '@/features/time-tracking/ui/time-tracker-shell';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import { browserTimeZone, calendarDateOfInstant, isRealIsoDate } from '@/shared/lib/planner/calendar-date';
import {
  applyProvisionalExtra,
  provisionalExtraMs,
  type AnalyticsArea,
  type TimeAnalyticsResponse,
} from '@/shared/lib/time-tracking/analytics';
import {
  ANALYTICS_PRESETS,
  defaultGranularity,
  isAnalyticsGranularity,
  isAnalyticsPreset,
  resolveAnalyticsPeriod,
  type AnalyticsGranularity,
  type AnalyticsPreset,
} from '@/shared/lib/time-tracking/analytics-period';
import {
  areaSwatch,
  formatAnalyticsDuration,
  formatCalendarLabel,
  formatShare,
  formatSignedDuration,
  formatSignedPercent,
} from '@/shared/lib/time-tracking/duration-format';
import { assertHistorySpan } from '@/shared/lib/time-tracking/history-range';
import type { LifeAreaGoalList, LifeAreaGoalView, WeeklyGoalStatus } from '@/shared/lib/time-tracking/life-area-goal-progress';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

const STATUS_KEY: Record<WeeklyGoalStatus, string> = {
  'no-time': 'noTime',
  'in-progress': 'inProgress',
  'below-minimum': 'belowMinimum',
  'min-reached': 'minReached',
  'within-range': 'withinRange',
  'max-reached': 'maxReached',
  'max-exceeded': 'maxExceeded',
};

export function TimeAnalyticsPage() {
  const t = useTranslations('timeTracker');
  const translate = t as (key: string) => string;
  const locale = useLocale();
  const tracking = useTimeTracking();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const timeZone = useSyncExternalStore(() => () => undefined, () => browserTimeZone(), () => null);
  const presetParam = params.get('preset');
  const preset: AnalyticsPreset = presetParam && isAnalyticsPreset(presetParam) ? presetParam : 'thisWeek';
  const customFrom = params.get('dateFrom') ?? '';
  const customTo = params.get('dateTo') ?? '';
  const granularityParam = params.get('granularity');
  const [report, setReport] = useState<TimeAnalyticsResponse | null>(null);
  const [goals, setGoals] = useState<LifeAreaGoalList | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [hidden, setHidden] = useState<string[]>([]);
  const [sortDesc, setSortDesc] = useState(true);
  const [goalOpen, setGoalOpen] = useState(false);
  const [clientNowMs, setClientNowMs] = useState<number | null>(null);

  const rangeError = useMemo(() => {
    if (preset !== 'custom' || !isRealIsoDate(customFrom) || !isRealIsoDate(customTo)) return '';
    try {
      assertHistorySpan(customFrom, customTo);
      return '';
    } catch {
      return t('errors.INVALID_RANGE');
    }
  }, [customFrom, customTo, preset, t]);

  const requestKey = tracking.userId && timeZone && !rangeError && (preset !== 'custom' || (isRealIsoDate(customFrom) && isRealIsoDate(customTo)))
    ? `${tracking.userId}|${timeZone}|${preset}|${customFrom}|${customTo}|${granularityParam ?? 'auto'}|${tracking.revision}|${attempt}`
    : '';
  const fetchError = failure && failure.key === requestKey ? failure.message : '';
  const loading = Boolean(requestKey) && loadedKey !== requestKey && !fetchError;

  useEffect(() => {
    if (!requestKey || !tracking.userId || !timeZone) return;
    let cancelled = false;
    const granularity = granularityParam && isAnalyticsGranularity(granularityParam) ? granularityParam : 'auto';
    void Promise.all([
      fetchTimeAnalytics({
        preset,
        timeZone,
        granularity,
        dateFrom: preset === 'custom' ? customFrom : undefined,
        dateTo: preset === 'custom' ? customTo : undefined,
      }),
      fetchLifeAreaGoals(timeZone),
    ])
      .then(([analytics, goalList]) => {
        if (cancelled) return;
        setReport(analytics);
        setGoals(goalList);
        setFailure(null);
        setLoadedKey(requestKey);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setFailure({ key: requestKey, message: timeTrackingErrorText(t, caught) });
      });
    return () => {
      cancelled = true;
    };
  }, [customFrom, customTo, granularityParam, preset, requestKey, t, timeZone, tracking.userId]);

  useEffect(() => {
    if (!report?.activeTimer || tracking.entry?.id !== report.activeTimer.entryId) return;
    const timer = window.setInterval(() => setClientNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [report?.activeTimer, tracking.entry?.id]);

  const view = useMemo(() => {
    if (!report) return null;
    const extra = provisionalExtraMs({
      active: report.activeTimer,
      currentEntryId: tracking.entry && tracking.entry.endedAt == null ? tracking.entry.id : null,
      serverNowMs: Date.parse(report.serverNow),
      clientNowMs: clientNowMs ?? Date.parse(report.serverNow),
      periodStartMs: Date.parse(report.period.start),
      periodEndMs: Date.parse(report.period.end),
    });
    return applyProvisionalExtra(report, extra);
  }, [clientNowMs, report, tracking.entry]);

  const replaceQuery = (next: URLSearchParams) => {
    const search = next.toString();
    router.replace(search ? `${pathname}?${search}` : pathname);
  };

  const choosePreset = (next: AnalyticsPreset) => {
    const query = new URLSearchParams(params.toString());
    query.set('preset', next);
    if (next === 'custom') {
      if (!isRealIsoDate(query.get('dateFrom') ?? '') || !isRealIsoDate(query.get('dateTo') ?? '')) {
        const today = timeZone ? calendarDateOfInstant(new Date(), timeZone) : null;
        const seed = view?.period ?? (today ? resolveAnalyticsPeriod('thisWeek', today) : null);
        if (seed) {
          query.set('dateFrom', seed.dateFrom);
          query.set('dateTo', seed.dateTo);
        }
      }
    } else {
      query.delete('dateFrom');
      query.delete('dateTo');
    }
    replaceQuery(query);
  };

  const chooseGranularity = (next: AnalyticsGranularity) => {
    const query = new URLSearchParams(params.toString());
    query.set('preset', preset);
    query.set('granularity', next);
    replaceQuery(query);
  };

  const nameFor = (area: Pick<AnalyticsArea, 'lifeAreaId' | 'key' | 'title' | 'titleOverridden'>) => {
    if (!area.lifeAreaId) return t('analytics.unassignedArea');
    return lifeAreaName({ key: area.key ?? '', title: area.title, titleOverridden: area.titleOverridden }, translate);
  };

  const historyHref = (lifeAreaId: string) => {
    if (!view) return '/time-tracker/history';
    const query = new URLSearchParams({
      preset: 'custom',
      dateFrom: view.period.dateFrom,
      dateTo: view.period.dateTo,
      lifeAreaId,
    });
    return `/time-tracker/history?${query.toString()}`;
  };

  const openArea = (area: AnalyticsArea) => {
    if (!area.lifeAreaId) return;
    router.push(historyHref(area.lifeAreaId));
  };

  const granularity = view && granularityParam && isAnalyticsGranularity(granularityParam)
    ? granularityParam
    : view?.granularity ?? defaultGranularity(view?.period.dateFrom ?? '2026-01-01', view?.period.dateTo ?? '2026-01-01');
  const sortedAreas = [...(view?.areas ?? [])].sort((left, right) => (sortDesc ? right.ms - left.ms : left.ms - right.ms));
  const participating = goals?.goals.filter((goal) => goal.participates) ?? [];

  return (
    <TimeTrackerShell wide>
      {!tracking.userId ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
          <div className="mt-4 max-w-xs"><SignInButton /></div>
        </section>
      ) : (
        <div className="space-y-4">
          <section className="space-y-2">
            <TrackerSelect compact label={t('period')} value={preset}
              onChange={(value) => choosePreset(value as AnalyticsPreset)}
              options={ANALYTICS_PRESETS.map((item) => ({ value: item, label: t(`periods.${item}`) }))} />
            {preset === 'custom' ? (
              <div className="flex flex-wrap gap-2">
                <TrackerDate label={t('dateFrom')} value={customFrom} onChange={(next) => {
                  const query = new URLSearchParams(params.toString());
                  query.set('preset', 'custom');
                  query.set('dateFrom', next);
                  if (customTo) query.set('dateTo', customTo);
                  replaceQuery(query);
                }} />
                <TrackerDate label={t('dateTo')} value={customTo} onChange={(next) => {
                  const query = new URLSearchParams(params.toString());
                  query.set('preset', 'custom');
                  query.set('dateTo', next);
                  if (customFrom) query.set('dateFrom', customFrom);
                  replaceQuery(query);
                }} />
              </div>
            ) : null}
            {view && !rangeError ? (
              <p className="text-xs text-muted-foreground">
                {t('analytics.range', {
                  from: formatCalendarLabel(view.period.dateFrom, locale, true),
                  to: formatCalendarLabel(view.period.dateTo, locale, true),
                })}
              </p>
            ) : null}
          </section>

          {rangeError || fetchError ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 px-3 py-2">
              <p className="text-sm text-destructive">{rangeError || fetchError}</p>
              {fetchError ? <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((value) => value + 1)}>{t('analytics.retry')}</Button> : null}
            </div>
          ) : null}
          {loading && !view ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : null}

          {view && !rangeError ? (
            <>
              {view.activeTimer ? <p className="text-xs text-muted-foreground">{t('analytics.provisional')}</p> : null}
              <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Metric label={t('analytics.total')} value={formatAnalyticsDuration(view.totals.totalMs, locale)} detail={changeDetail(view.comparison.total, (ms) => formatSignedDuration(ms, locale), locale, t('analytics.noComparison'), view.comparison.previousEmpty)} />
                <Metric label={t('analytics.average')} value={formatAnalyticsDuration(view.totals.totalMs / Math.max(view.totals.calendarDays, 1), locale)} detail={changeDetail(view.comparison.averageMs, (ms) => formatSignedDuration(ms, locale), locale, t('analytics.noComparison'), view.comparison.previousEmpty)} />
                <Metric label={t('analytics.entries')} value={String(view.totals.entryCount)} detail={changeDetail(view.comparison.entryCount, formatSignedCount, locale, t('analytics.noComparison'), view.comparison.entryCount.previous === 0)} />
                <Metric label={t('analytics.daysWithTime')} value={String(view.totals.daysWithTime)} detail={changeDetail(view.comparison.daysWithTime, formatSignedCount, locale, t('analytics.noComparison'), view.comparison.daysWithTime.previous === 0)} />
              </section>

              <section className="rounded-xl border border-border bg-card p-3">
                <h2 className="text-sm font-semibold">{t('analytics.areasTitle')}</h2>
                {view.totals.totalMs <= 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">{t('analytics.areasEmpty')}</p>
                ) : (
                  <div className="mt-3 grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
                    <AnalyticsDonut
                      areas={view.areas}
                      totalLabel={formatAnalyticsDuration(view.totals.totalMs, locale)}
                      locale={locale}
                      nameFor={nameFor}
                      describedBy="analytics-area-table"
                      onSelect={openArea}
                    />
                    <div className="overflow-x-auto" id="analytics-area-table">
                      <table className="w-full min-w-[18rem] text-sm">
                        <thead className="text-xs text-muted-foreground">
                          <tr>
                            <th className="py-1 text-left font-medium">{t('analytics.area')}</th>
                            <th className="py-1 text-right font-medium">{t('analytics.time')}</th>
                            <th className="py-1 text-right font-medium">{t('analytics.share')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {view.areas.filter((area) => area.ms > 0).map((area) => (
                            <tr key={area.lifeAreaId ?? 'none'} className="border-t border-border">
                              <td className="py-1.5">
                                <span className="inline-flex min-w-0 items-center gap-2">
                                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: areaSwatch(area.color) }} aria-hidden />
                                  {area.lifeAreaId ? (
                                    <Link href={historyHref(area.lifeAreaId)} className="truncate underline-offset-2 hover:underline">{nameFor(area)}</Link>
                                  ) : (
                                    <span className="truncate">{nameFor(area)}</span>
                                  )}
                                </span>
                              </td>
                              <td className="py-1.5 text-right tabular-nums">{formatAnalyticsDuration(area.ms, locale)}</td>
                              <td className="py-1.5 text-right tabular-nums">{formatShare(area.share, locale)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">{t('analytics.chartTitle')}</h2>
                  <div className="flex gap-1" role="group" aria-label={t('analytics.granularity')}>
                    {(['day', 'week', 'month'] as const).map((value) => (
                      <Button key={value} type="button" size="sm" variant={granularity === value ? 'default' : 'outline'} onClick={() => chooseGranularity(value)}>
                        {t(value === 'day' ? 'analytics.byDay' : value === 'week' ? 'analytics.byWeek' : 'analytics.byMonth')}
                      </Button>
                    ))}
                  </div>
                </div>
                {view.totals.totalMs <= 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">{t('analytics.chartEmpty')}</p>
                ) : (
                  <div className="mt-3">
                    <AnalyticsBars
                      buckets={view.buckets}
                      areas={view.areas}
                      hidden={new Set(hidden)}
                      locale={locale}
                      granularity={granularity}
                      nameFor={nameFor}
                      onToggle={(key) => setHidden((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])}
                      legendLabel={t('analytics.legend')}
                      hideLabel={(name) => t('analytics.hideArea', { name })}
                      showLabel={(name) => t('analytics.showArea', { name })}
                    />
                  </div>
                )}
              </section>

              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-semibold">{t('analytics.projectsTitle')}</summary>
                <div className="mt-3">
                  {view.projects.every((project) => project.ms <= 0) ? (
                    <p className="mt-3 text-sm text-muted-foreground">{t('analytics.projectsEmpty')}</p>
                  ) : (
                    <AnalyticsProjects
                      projects={view.projects}
                      locale={locale}
                      projectName={(project) => (project.projectId || project.title ? project.title : t('noProject'))}
                      taskName={(title) => title || t('noTask')}
                      folderLabel={(folder) => t('analytics.inFolder', { folder })}
                      expandLabel={(name) => t('analytics.expandProject', { name })}
                      collapseLabel={(name) => t('analytics.collapseProject', { name })}
                      entryLabel={(count) => t('summaryEntries', { count })}
                    />
                  )}
                </div>
              </details>

              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-semibold">{t('analytics.detailsTitle')}</summary>
                <div className="mt-3">
                  <div className="flex items-center justify-end gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setSortDesc((value) => !value)}>{t('analytics.sortDuration')}</Button>
                  </div>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[36rem] text-xs sm:text-sm">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="py-1 text-left font-medium">{t('analytics.area')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.time')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.share')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.averagePerDay')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.records')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.change')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedAreas.length === 0 ? (
                          <tr><td className="py-3 text-muted-foreground" colSpan={6}>{t('analytics.areasEmpty')}</td></tr>
                        ) : sortedAreas.map((area) => (
                          <tr key={area.lifeAreaId ?? 'none'} className="border-t border-border">
                            <td className="py-1.5">
                              <span className="inline-flex items-center gap-2">
                                <span className="size-2.5 rounded-full" style={{ backgroundColor: areaSwatch(area.color) }} aria-hidden />
                                {area.lifeAreaId ? <Link href={historyHref(area.lifeAreaId)} className="hover:underline">{nameFor(area)}</Link> : nameFor(area)}
                                {area.archived ? <span className="text-muted-foreground">{t('archived')}</span> : null}
                              </span>
                            </td>
                            <td className="py-1.5 text-right tabular-nums">{formatAnalyticsDuration(area.ms, locale)}</td>
                            <td className="py-1.5 text-right tabular-nums">{formatShare(area.share, locale)}</td>
                            <td className="py-1.5 text-right tabular-nums">{formatAnalyticsDuration(area.averagePerDayMs, locale)}</td>
                            <td className="py-1.5 text-right tabular-nums">{area.entryCount}</td>
                            <td className="py-1.5 text-right text-muted-foreground tabular-nums">
                              {area.previousMs <= 0 ? t('analytics.noComparison') : `${formatSignedDuration(area.deltaMs, locale)} · ${formatSignedPercent(area.percent, locale)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>

              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-semibold">{t('analytics.comparisonTitle')}</summary>
                <div className="mt-3">
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('analytics.previousRange', {
                      from: formatCalendarLabel(view.comparisonPeriod.dateFrom, locale, true),
                      to: formatCalendarLabel(view.comparisonPeriod.dateTo, locale, true),
                    })}
                  </p>
                  {view.comparisonPeriod.lengthsDiffer ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('analytics.lengthsDiffer', { current: view.period.calendarDays, previous: view.comparisonPeriod.calendarDays })}
                    </p>
                  ) : null}
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr>
                          <th className="py-1 text-left font-medium">{t('analytics.metric')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.currentValue')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.previousValue')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.absoluteChange')}</th>
                          <th className="py-1 text-right font-medium">{t('analytics.percentChange')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <ComparisonRow label={t('analytics.total')} current={formatAnalyticsDuration(view.comparison.total.current, locale)} previous={formatAnalyticsDuration(view.comparison.total.previous, locale)} delta={formatSignedDuration(view.comparison.total.delta, locale)} percent={view.comparison.previousEmpty ? null : formatSignedPercent(view.comparison.total.percent, locale)} emptyLabel={t('analytics.noComparison')} />
                        <ComparisonRow label={t('analytics.average')} current={formatAnalyticsDuration(view.comparison.averageMs.current, locale)} previous={formatAnalyticsDuration(view.comparison.averageMs.previous, locale)} delta={formatSignedDuration(view.comparison.averageMs.delta, locale)} percent={view.comparison.previousEmpty ? null : formatSignedPercent(view.comparison.averageMs.percent, locale)} emptyLabel={t('analytics.noComparison')} />
                        <ComparisonRow label={t('analytics.entries')} current={String(view.comparison.entryCount.current)} previous={String(view.comparison.entryCount.previous)} delta={formatSignedCount(view.comparison.entryCount.delta)} percent={view.comparison.entryCount.previous === 0 ? null : formatSignedPercent(view.comparison.entryCount.percent, locale)} emptyLabel={t('analytics.noComparison')} />
                        <ComparisonRow label={t('analytics.daysWithTime')} current={String(view.comparison.daysWithTime.current)} previous={String(view.comparison.daysWithTime.previous)} delta={formatSignedCount(view.comparison.daysWithTime.delta)} percent={view.comparison.daysWithTime.previous === 0 ? null : formatSignedPercent(view.comparison.daysWithTime.percent, locale)} emptyLabel={t('analytics.noComparison')} />
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>

              <details className="rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-semibold">{t('analytics.goalsTitle')}</summary>
                <div className="mt-3">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setGoalOpen(true)}>{t('analytics.manageGoals')}</Button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {goals ? t('analytics.goalsWeek', { from: formatCalendarLabel(goals.week.dateFrom, locale, true), to: formatCalendarLabel(goals.week.dateTo, locale, true) }) : t('analytics.goalsHint')}
                  </p>
                  {goals && goals.week.through < goals.week.dateTo ? (
                    <p className="text-xs text-muted-foreground">{t('analytics.goalsThrough', { date: formatCalendarLabel(goals.week.through, locale, true) })}</p>
                  ) : null}
                  {participating.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">{t('analytics.goalsEmpty')}</p>
                  ) : (
                    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                      {participating.map((goal) => (
                        <li key={goal.id} className="rounded-lg border border-border px-3 py-2">
                          <div className="flex items-center gap-2">
                            <LifeAreaIcon name={goal.lifeArea.icon} className="size-4" />
                            <p className="min-w-0 flex-1 truncate text-sm font-medium">{lifeAreaName(goal.lifeArea, translate)}</p>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{goalLine(goal, locale, t)}</p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <div className="h-full rounded-full" style={{ width: `${goalRatio(goal) * 100}%`, backgroundColor: areaSwatch(goal.lifeArea.color) }} />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{goal.status ? t(`analytics.status.${STATUS_KEY[goal.status]}`) : ''}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            </>
          ) : null}
          <LifeAreaGoalDialog
            open={goalOpen}
            area={null}
            areas={tracking.lifeAreas}
            goals={goals?.goals ?? []}
            onOpenChange={setGoalOpen}
            onSaved={() => tracking.signalChange()}
          />
        </div>
      )}
    </TimeTrackerShell>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className={cn('rounded-xl border border-border bg-card px-3 py-2.5')}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function ComparisonRow({
  label,
  current,
  previous,
  delta,
  percent,
  emptyLabel,
}: {
  label: string;
  current: string;
  previous: string;
  delta: string;
  percent: string | null;
  emptyLabel: string;
}) {
  return (
    <tr className="border-t border-border">
      <td className="py-1.5">{label}</td>
      <td className="py-1.5 text-right tabular-nums">{current}</td>
      <td className="py-1.5 text-right tabular-nums">{previous}</td>
      <td className="py-1.5 text-right text-muted-foreground tabular-nums">{delta}</td>
      <td className="py-1.5 text-right text-muted-foreground tabular-nums">{percent ?? emptyLabel}</td>
    </tr>
  );
}

function changeDetail(
  comparison: { current: number; previous: number; delta: number; percent: number | null },
  formatDelta: (value: number) => string,
  locale: string,
  emptyLabel: string,
  previousEmpty: boolean
): string {
  if (previousEmpty && comparison.current === 0) return emptyLabel;
  const percent = previousEmpty ? null : formatSignedPercent(comparison.percent, locale);
  return percent ? `${formatDelta(comparison.delta)} · ${percent}` : `${formatDelta(comparison.delta)} · ${emptyLabel}`;
}

function formatSignedCount(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  return value > 0 ? `+${value}` : `−${Math.abs(value)}`;
}

function goalLine(goal: LifeAreaGoalView, locale: string, t: (key: string, values?: Record<string, string>) => string): string {
  const current = formatAnalyticsDuration(goal.trackedMs, locale);
  const min = goal.minSeconds == null ? null : formatAnalyticsDuration(goal.minSeconds * 1000, locale);
  const max = goal.maxSeconds == null ? null : formatAnalyticsDuration(goal.maxSeconds * 1000, locale);
  if (min && max) return t('analytics.rangeTarget', { current, min, max });
  if (min) return t('analytics.ofTarget', { current, target: min });
  if (max) return t('analytics.maxTarget', { current, max });
  return current;
}

function goalRatio(goal: LifeAreaGoalView): number {
  const cap = (goal.maxSeconds ?? goal.minSeconds ?? 0) * 1000;
  if (cap <= 0) return 0;
  return Math.max(0, Math.min(1, goal.trackedMs / cap));
}
