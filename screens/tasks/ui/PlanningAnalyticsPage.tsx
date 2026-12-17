'use client';

import { usePlannerDay } from '@/features/planner/hooks/use-planner-day';

import type { DailyReviewReasonCode } from '@/entities/daily-review/model/types';
import { DAILY_REVIEW_REASONS } from '@/entities/daily-review/model/types';
import { getPlanningAnalyticsRequest, getPlanningCommentsRequest } from '@/entities/planning-analytics/api/planning-analytics-client';
import { PlannerApiError } from '@/entities/planner/api/planner-client';
import { DailyReviewDialog } from '@/features/task/ui/daily-review-panel';
import { AnalyticsCalendar, formatAnalyticsDate, MeterRow, TrendChart, VolumeChart } from '@/features/task/ui/planning-analytics-charts';
import { TasksSectionTabs } from '@/features/task/ui/tasks-section-tabs';
import { SignInButton } from '@/features/auth';
import { Link } from '@/i18n/routing';
import { addCalendarDays, browserTimeZone, calendarDaysBetween, isRealIsoDate } from '@/shared/lib/planner/calendar-date';
import type { AnalyticsPreset, CalendarCell, PlanningAnalyticsReport, PlanningCommentItem, WorkloadBucketId } from '@/shared/lib/planner/planning-analytics-rules';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { DatePicker } from '@/shared/ui/date-picker';
import { Input } from '@/shared/ui/input';
import { cn } from '@/shared/lib/utils';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';

const PRESETS: AnalyticsPreset[] = ['7d', '30d', '90d', 'month', 'custom'];
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function pickerValue(iso: string): string {
  return iso ? `${iso}T12:00:00` : '';
}

function isoFromPicker(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatPercent(value: number | null, empty: string): string {
  return value === null ? empty : `${value}%`;
}

function formatDecimal(value: number | null, locale: string, empty: string): string {
  if (value === null) return empty;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function formatDelta(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { signDisplay: 'exceptZero', maximumFractionDigits: 0 }).format(value);
}

function Kpi({ title, value, detail }: { title: string; value: string; detail?: string }) {
  return (
    <Card className="gap-2 py-4 shadow-none">
      <CardHeader className="px-4">
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      {detail ? <CardContent className="px-4 text-xs text-muted-foreground">{detail}</CardContent> : null}
    </Card>
  );
}

export function PlanningAnalyticsPage({ authenticated }: { authenticated: boolean }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const [preset, setPreset] = useState<AnalyticsPreset>('30d');
  const [dateFrom, setDateFrom] = useState(() => addCalendarDays(localToday(), -29));
  const [dateTo, setDateTo] = useState(localToday);
  const [report, setReport] = useState<PlanningAnalyticsReport | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const requestRef = useRef(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState<DailyReviewReasonCode[]>([]);
  const [notes, setNotes] = useState<PlanningCommentItem[]>([]);
  const [notesCursor, setNotesCursor] = useState<string | null>(null);
  const [notesLoadedKey, setNotesLoadedKey] = useState<string | null>(null);
  const [notesPaging, setNotesPaging] = useState(false);
  const [notesError, setNotesError] = useState(false);
  const [selected, setSelected] = useState<{ reviewId: string; date: string } | null>(null);
  const notesRequestRef = useRef(0);

  const customError = useMemo(() => {
    if (preset !== 'custom') return null;
    if (!isRealIsoDate(dateFrom) || !isRealIsoDate(dateTo) || dateFrom > dateTo) return t('analytics.invalidRange');
    if (calendarDaysBetween(dateFrom, dateTo) + 1 > 366) return t('analytics.rangeTooLong');
    return null;
  }, [preset, dateFrom, dateTo, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const day = usePlannerDay();
  const requestKey = `${day}|${preset}|${dateFrom}|${dateTo}|${refreshToken}`;
  const activeError = errorKey === requestKey ? error : null;
  const loading = authenticated && !customError && loadedKey !== requestKey && !activeError;

  useEffect(() => {
    if (!authenticated || customError) return;
    const controller = new AbortController();
    const requestId = ++requestRef.current;
    const params = new URLSearchParams({ preset, timeZone: browserTimeZone() });
    if (preset === 'custom') {
      params.set('dateFrom', dateFrom);
      params.set('dateTo', dateTo);
    }
    getPlanningAnalyticsRequest(params, controller.signal)
      .then((next) => {
        if (requestRef.current !== requestId) return;
        setReport(next);
        setLoadedKey(requestKey);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || requestRef.current !== requestId) return;
        setError(reason instanceof PlannerApiError ? reason.message : 'ERROR');
        setErrorKey(requestKey);
      });
    return () => controller.abort();
  }, [authenticated, preset, dateFrom, dateTo, customError, refreshToken, requestKey]);

  const periodKey = report && loadedKey === requestKey ? `${report.period.dateFrom}:${report.period.dateTo}` : '';
  const notesKey = `${periodKey}|${search}|${reasonFilter.join(',')}|${refreshToken}`;
  const notesLoading = Boolean(periodKey) && notesLoadedKey !== notesKey && !notesError;

  useEffect(() => {
    if (!authenticated || !report || !periodKey || customError) return;
    const controller = new AbortController();
    const requestId = ++notesRequestRef.current;
    const params = new URLSearchParams({
      dateFrom: report.period.dateFrom,
      dateTo: report.period.dateTo,
      timeZone: browserTimeZone(),
      limit: '8',
    });
    if (search) params.set('search', search);
    if (reasonFilter.length) params.set('reasons', reasonFilter.join(','));
    getPlanningCommentsRequest(params, controller.signal)
      .then((page) => {
        if (notesRequestRef.current !== requestId) return;
        setNotes(page.items);
        setNotesCursor(page.nextCursor);
        setNotesLoadedKey(notesKey);
        setNotesError(false);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || notesRequestRef.current !== requestId) return;
        setNotesError(true);
        if (reason instanceof PlannerApiError && reason.status === 401) {
          setError(reason.message);
          setErrorKey(requestKey);
        }
      });
    return () => controller.abort();
  }, [authenticated, periodKey, search, reasonFilter, refreshToken, report, customError, notesKey, requestKey]);

  const loadMoreNotes = () => {
    if (!report || !notesCursor || notesLoading || notesPaging) return;
    const requestId = ++notesRequestRef.current;
    setNotesPaging(true);
    const params = new URLSearchParams({
      dateFrom: report.period.dateFrom,
      dateTo: report.period.dateTo,
      timeZone: browserTimeZone(),
      limit: '8',
      cursor: notesCursor,
    });
    if (search) params.set('search', search);
    if (reasonFilter.length) params.set('reasons', reasonFilter.join(','));
    getPlanningCommentsRequest(params)
      .then((page) => {
        if (notesRequestRef.current !== requestId) return;
        setNotes((current) => [...current, ...page.items]);
        setNotesCursor(page.nextCursor);
      })
      .catch(() => {
        if (notesRequestRef.current === requestId) setNotesError(true);
      })
      .finally(() => {
        if (notesRequestRef.current === requestId) setNotesPaging(false);
      });
  };

  const openCell = (cell: CalendarCell) => {
    if (!cell.reviewId) return;
    setSelected({ reviewId: cell.reviewId, date: cell.date });
  };

  const emptyLabel = t('analytics.noCalculation');
  const view = loadedKey === requestKey ? report : null;
  const summary = view?.summary;
  const maxWeekday = Math.max(1, ...(view?.weekdayBreakdown.days.map((day) => day.completionPercentage ?? 0) ?? [1]));
  const maxReason = Math.max(1, ...(view?.reasonBreakdown.reasons.map((reason) => reason.days) ?? [1]));
  const maxWorkload = Math.max(1, ...(view?.workloadBreakdown.buckets.map((bucket) => bucket.completionPercentage ?? 0) ?? [1]));
  const hasHistory = (view?.coverage.historyDayCount ?? 0) > 0;

  return (
    <div className="w-full max-w-6xl space-y-6">
      <TasksSectionTabs />
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">{t('analytics.title')}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t('analytics.description')}</p>
      </div>

      {!authenticated ? (
        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle>{t('analytics.signInTitle')}</CardTitle>
            <CardDescription>{t('analytics.signInBody')}</CardDescription>
          </CardHeader>
          <CardContent><SignInButton /></CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            <div role="group" aria-label={t('analytics.periods.label')} className="flex flex-wrap gap-2">
              {PRESETS.map((item) => (
                <Button key={item} type="button" size="sm" variant={preset === item ? 'default' : 'outline'} aria-pressed={preset === item} onClick={() => setPreset(item)}>
                  {t(`analytics.periods.${item}`)}
                </Button>
              ))}
            </div>
            {preset === 'custom' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <DatePicker id="analytics-from" label={t('analytics.from')} value={pickerValue(dateFrom)} onChange={(value) => setDateFrom(isoFromPicker(value))} />
                <DatePicker id="analytics-to" label={t('analytics.to')} value={pickerValue(dateTo)} onChange={(value) => setDateTo(isoFromPicker(value))} />
              </div>
            ) : null}
            {customError ? <p className="text-sm text-destructive">{customError}</p> : null}
            {view ? <CoverageText report={view} /> : null}
          </div>

          {loading ? <p className="text-sm text-muted-foreground">{t('analytics.loading')}</p> : null}
          {activeError ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('analytics.loadError')}</CardTitle>
                <CardDescription>{activeError === 'Unauthorized' ? t('analytics.signInBody') : t('analytics.loadErrorHint')}</CardDescription>
              </CardHeader>
              <CardContent><Button type="button" variant="outline" onClick={() => setRefreshToken((value) => value + 1)}>{t('analytics.retry')}</Button></CardContent>
            </Card>
          ) : null}

          {view && !hasHistory ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('analytics.emptyTitle')}</CardTitle>
                <CardDescription>{t('analytics.emptyBody')}</CardDescription>
              </CardHeader>
              <CardContent><Button asChild><Link href="/tasks">{t('analytics.openBoard')}</Link></Button></CardContent>
            </Card>
          ) : null}

          {view && summary ? (
            <>
              {view.todayPreview ? <TodayCard preview={view.todayPreview} /> : null}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi title={t('analytics.kpi.completion')} value={formatPercent(summary.completionPercentage, emptyLabel)} detail={t('analytics.kpi.closedDays', { count: summary.closedDaysCount })} />
                <Kpi
                  title={t('analytics.kpi.done')}
                  value={summary.plannedCount > 0 ? t('analytics.kpi.doneOf', { completed: summary.completedCount, planned: summary.plannedCount }) : emptyLabel}
                  detail={summary.plannedCount > 0 ? t('analytics.kpi.incomplete', { count: summary.incompleteCount }) : undefined}
                />
                <Kpi
                  title={t('analytics.kpi.average')}
                  value={summary.averagePlanned === null ? emptyLabel : formatDecimal(summary.averagePlanned, locale, emptyLabel)}
                  detail={summary.daysWithPlannedTasks > 0 ? t('analytics.kpi.averageBasis', { planned: formatDecimal(summary.averagePlanned, locale, emptyLabel), completed: formatDecimal(summary.averageCompleted, locale, emptyLabel), days: summary.daysWithPlannedTasks }) : undefined}
                />
                <Kpi
                  title={t('analytics.kpi.transfers')}
                  value={formatPercent(summary.transferRate, emptyLabel)}
                  detail={t('analytics.kpi.removed', { value: formatPercent(summary.removedRate, emptyLabel) })}
                />
              </div>
              <ComparisonCard report={view} />

              {hasHistory ? (
                <>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.charts.trend')}</CardTitle>
                        <CardDescription>{t(`analytics.granularity.${view.period.granularity}`)}</CardDescription>
                      </CardHeader>
                      <CardContent><TrendChart points={view.timeline} /></CardContent>
                    </Card>
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.charts.volume')}</CardTitle>
                        <CardDescription>{t('analytics.charts.volumeHint')}</CardDescription>
                      </CardHeader>
                      <CardContent><VolumeChart points={view.timeline} /></CardContent>
                    </Card>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.weekday.title')}</CardTitle>
                        <CardDescription>{t('analytics.weekday.caveat')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {view.weekdayBreakdown.days.map((day) => (
                          <MeterRow
                            key={day.weekday}
                            label={t(`analytics.weekdays.${WEEKDAY_KEYS[day.weekday]}`)}
                            value={day.completionPercentage ?? 0}
                            max={maxWeekday}
                            detail={day.completionPercentage === null ? emptyLabel : `${day.completionPercentage}% · ${t('analytics.weekday.days', { count: day.daysWithPlannedTasks })}`}
                            marker={day.weekday === view.weekdayBreakdown.bestWeekday ? t('analytics.weekday.best') : day.weekday === view.weekdayBreakdown.worstWeekday ? t('analytics.weekday.worst') : day.daysWithPlannedTasks > 0 && !day.reliable ? t('analytics.weekday.insufficient') : null}
                          />
                        ))}
                      </CardContent>
                    </Card>
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.workload.title')}</CardTitle>
                        <CardDescription>{t('analytics.workload.equalWeight')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {view.workloadBreakdown.buckets.map((bucket) => (
                          <MeterRow
                            key={bucket.bucket}
                            label={t(`analytics.workload.buckets.${bucket.bucket}`)}
                            value={bucket.completionPercentage ?? 0}
                            max={maxWorkload}
                            detail={bucket.days === 0 ? t('analytics.workload.none') : `${bucket.completionPercentage ?? '—'}% · ${t('analytics.workload.days', { count: bucket.days })}`}
                          />
                        ))}
                        <p className="text-sm text-muted-foreground">
                          {view.workloadBreakdown.insight.available && view.workloadBreakdown.insight.higher && view.workloadBreakdown.insight.lower
                            ? t('analytics.workload.insight', {
                                higher: t(`analytics.workload.buckets.${view.workloadBreakdown.insight.higher as WorkloadBucketId}`),
                                lower: t(`analytics.workload.buckets.${view.workloadBreakdown.insight.lower as WorkloadBucketId}`),
                              })
                            : view.workloadBreakdown.insight.reason === 'NO_DIFFERENCE'
                              ? t('analytics.workload.noDifference')
                              : t('analytics.workload.insufficient')}
                        </p>
                      </CardContent>
                    </Card>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.reasons.title')}</CardTitle>
                        <CardDescription>
                          {view.reasonBreakdown.daysWithReasons > 0
                            ? t('analytics.reasons.days', { count: view.reasonBreakdown.daysWithReasons })
                            : t('analytics.reasons.empty')}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {view.reasonBreakdown.reasons.map((reason) => (
                          <MeterRow
                            key={reason.reason}
                            label={t(`dailyReview.reasons.${reason.reason}`)}
                            value={reason.days}
                            max={maxReason}
                            detail={t('analytics.reasons.mentions', { count: reason.days, share: reason.share ?? 0 })}
                          />
                        ))}
                        {view.reasonBreakdown.sharesMayExceed100 ? <p className="text-xs text-muted-foreground">{t('analytics.reasons.overlap')}</p> : null}
                      </CardContent>
                    </Card>
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle>{t('analytics.calendar.title')}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <AnalyticsCalendar mode={view.calendar.mode} months={view.calendar.months} heatmap={view.calendar.heatmap} onOpen={openCell} />
                      </CardContent>
                    </Card>
                  </div>
                </>
              ) : null}

              <Card className="shadow-none">
                <CardHeader>
                  <CardTitle>{t('analytics.notes.title')}</CardTitle>
                  <CardDescription>{t('analytics.notes.hint')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <Input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('analytics.notes.search')} aria-label={t('analytics.notes.search')} className="lg:max-w-sm" />
                    <div className="flex flex-wrap gap-1.5">
                      {DAILY_REVIEW_REASONS.map((reason) => {
                        const selectedReason = reasonFilter.includes(reason);
                        return (
                          <button
                            key={reason}
                            type="button"
                            aria-pressed={selectedReason}
                            onClick={() => setReasonFilter((current) => current.includes(reason) ? current.filter((item) => item !== reason) : [...current, reason])}
                            className={cn('rounded-full border px-2.5 py-1 text-xs', selectedReason ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground')}
                          >
                            {t(`dailyReview.reasons.${reason}`)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {notesError ? <p className="text-sm text-destructive">{t('analytics.loadError')}</p> : null}
                  {notes.length === 0 && !notesLoading ? <p className="text-sm text-muted-foreground">{t('analytics.notes.empty')}</p> : null}
                  <ul className="space-y-2">
                    {notes.map((note) => (
                      <li key={note.reviewId}>
                        <button type="button" onClick={() => setSelected({ reviewId: note.reviewId, date: note.date })} className="w-full rounded-lg border border-border/70 px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium">{formatAnalyticsDate(note.date, locale)}</span>
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {note.historyAvailable && note.plannedCount !== null
                                ? t('analytics.kpi.doneOf', { completed: note.completedCount ?? 0, planned: note.plannedCount })
                                : t('analytics.notes.noPercent')}
                              {note.completionPercentage !== null ? ` · ${note.completionPercentage}%` : ''}
                            </span>
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {note.weekAvailable ? note.weekTitle : `${t('analytics.notes.deletedWeek')} · ${note.weekTitle}`}
                          </span>
                          {note.comment ? <span className="mt-1 block whitespace-pre-wrap break-words text-sm">{note.comment}</span> : null}
                          {note.reasons.length > 0 ? (
                            <span className="mt-1 flex flex-wrap gap-1">
                              {note.reasons.map((reason) => <span key={reason} className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{t(`dailyReview.reasons.${reason}`)}</span>)}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {notesLoading || notesPaging ? <p className="text-sm text-muted-foreground">{t('analytics.loading')}</p> : null}
                  {notesCursor ? <Button type="button" variant="outline" onClick={loadMoreNotes} disabled={notesLoading || notesPaging}>{t('analytics.notes.more')}</Button> : null}
                </CardContent>
              </Card>
            </>
          ) : null}

          <DailyReviewDialog
            reviewId={selected?.reviewId ?? null}
            date={selected?.date ?? null}
            open={Boolean(selected)}
            refreshToken={refreshToken}
            referenceTasks={[]}
            onOpenChange={(open) => { if (!open) setSelected(null); }}
            onSaved={() => setRefreshToken((value) => value + 1)}
          />
        </>
      )}
    </div>
  );
}

function CoverageText({ report }: { report: PlanningAnalyticsReport }) {
  const t = useTranslations('tasks');
  const { coverage } = report;
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      <p>{t('analytics.coverage.history', { history: coverage.historyDayCount, elapsed: coverage.elapsedDayCount })}</p>
      <p>{t('analytics.coverage.planned', { count: coverage.plannedDayCount })}</p>
      {coverage.todayInRange ? <p>{t('analytics.coverage.today')}</p> : null}
      {coverage.futureDayCount > 0 ? <p>{t('analytics.coverage.future')}</p> : null}
      {coverage.missingDayCount > 0 ? <p>{t('analytics.coverage.missing', { count: coverage.missingDayCount })}</p> : null}
      {coverage.untrackedDayCount > 0 ? <p>{t('analytics.coverage.untracked', { count: coverage.untrackedDayCount })}</p> : null}
      {coverage.conflictDayCount > 0 ? <p>{t('analytics.coverage.conflict', { count: coverage.conflictDayCount })}</p> : null}
      <p>{t('analytics.coverage.midDay')}</p>
    </div>
  );
}

function TodayCard({ preview }: { preview: NonNullable<PlanningAnalyticsReport['todayPreview']> }) {
  const t = useTranslations('tasks');
  let body = t('analytics.today.missing');
  if (preview.state === 'conflict') body = t('analytics.today.conflict');
  else if (preview.state === 'no_tasks') body = t('analytics.today.noTasks');
  else if (preview.state === 'open') body = t('analytics.today.open', { completed: preview.completedCount ?? 0, planned: preview.plannedCount ?? 0, percent: preview.completionPercentage ?? 0 });
  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>{t('analytics.today.title')}</CardTitle>
        <CardDescription>{body}</CardDescription>
      </CardHeader>
    </Card>
  );
}

function ComparisonCard({ report }: { report: PlanningAnalyticsReport }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const comparison = report.comparison;
  const empty = t('analytics.noCalculation');
  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>{t('analytics.comparison.title')}</CardTitle>
        <CardDescription>
          {report.comparisonPeriod.empty
            ? t('analytics.comparison.unavailable')
            : `${formatAnalyticsDate(report.comparisonPeriod.dateFrom, locale)} – ${formatAnalyticsDate(report.comparisonPeriod.dateTo, locale)}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {comparison.comparisonAvailable ? (
          <>
            <p>{t('analytics.comparison.current', { value: formatPercent(report.summary.completionPercentage, empty) })}</p>
            <p>{t('analytics.comparison.previous', { value: formatPercent(comparison.previousCompletionPercentage, empty) })}</p>
            <p className="font-medium">{t('analytics.comparison.delta', { value: formatDelta(comparison.completionDeltaPercentagePoints ?? 0, locale) })}</p>
          </>
        ) : (
          <p>{t('analytics.comparison.unavailable')}</p>
        )}
        {comparison.note === 'COVERAGE_DIFFERS' ? (
          <p className="text-muted-foreground">
            {t('analytics.comparison.coverage', {
              current: report.coverage.historyDayCount,
              currentSlots: report.coverage.closedSlotCount,
              previous: comparison.previousCoverage.historyDayCount,
              previousSlots: comparison.previousCoverage.closedSlotCount,
            })}
          </p>
        ) : null}
        {comparison.clamped || comparison.note === 'SHORTER_PREVIOUS_MONTH' ? <p className="text-muted-foreground">{t('analytics.comparison.clamped')}</p> : null}
      </CardContent>
    </Card>
  );
}
