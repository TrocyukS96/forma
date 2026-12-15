import type { DailyReviewReasonCode } from '@/entities/daily-review/model/types';
import { DAILY_REVIEW_REASONS } from '@/entities/daily-review/model/types';
import {
  addCalendarDays,
  calendarDaysBetween,
  isRealIsoDate,
} from '@/shared/lib/planner/calendar-date';
import { completionPercentageOf } from '@/shared/lib/planner/daily-review-rules';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

export const ANALYTICS_MAX_RANGE_DAYS = 366;
export const ANALYTICS_COMMENTS_DEFAULT_LIMIT = 8;
export const ANALYTICS_COMMENTS_MAX_LIMIT = 30;
export const ANALYTICS_SEARCH_MAX = 200;
export const WORKLOAD_MIN_DAYS = 14;
export const WORKLOAD_MIN_GROUP = 3;
export const WEEKDAY_MIN_GROUP = 3;

const REASON_ORDER = DAILY_REVIEW_REASONS;
const REASON_SET = new Set<string>(REASON_ORDER);

export const ANALYTICS_PRESETS = ['7d', '30d', '90d', 'month', 'custom'] as const;
export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];

export type AnalyticsGranularity = 'day' | 'week' | 'month';
export type AnalyticsDayState =
  | 'with_tasks'
  | 'no_tasks'
  | 'missing'
  | 'untracked'
  | 'conflict'
  | 'partial'
  | 'today'
  | 'future'
  | 'outside';
export type AnalyticsSeries = 'confirmed' | 'gap' | 'preliminary';
export type WorkloadBucketId = '1-3' | '4-5' | '6-8' | '9+';
export type ComparisonNote = 'NONE' | 'INSUFFICIENT_DATA' | 'COVERAGE_DIFFERS' | 'SHORTER_PREVIOUS_MONTH';

export interface AnalyticsReviewInput {
  id: string;
  date: string;
  status: 'OPEN' | 'CLOSED';
  historyAvailable: boolean;
  plannedCount: number | null;
  completedCount: number | null;
  incompleteCount: number | null;
  transferredCount: number | null;
  removedCount: number | null;
  completionPercentage: number | null;
  comment: string;
  reasons: string[];
  weekTitle: string;
  weekColumnId: string | null;
  closedAt: string | null;
}

export interface AnalyticsSummary {
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  transferredCount: number;
  removedCount: number;
  completionPercentage: number | null;
  averagePlanned: number | null;
  averageCompleted: number | null;
  transferRate: number | null;
  removedRate: number | null;
  closedDaysCount: number;
  daysWithPlannedTasks: number;
}

export interface AnalyticsCoverage {
  selectedDayCount: number;
  elapsedDayCount: number;
  closedSlotCount: number;
  historyDayCount: number;
  plannedDayCount: number;
  missingDayCount: number;
  untrackedDayCount: number;
  conflictDayCount: number;
  todayInRange: boolean;
  futureDayCount: number;
  /** The stored review does not record whether tracking started after midnight. */
  midDayTracking: 'UNKNOWN';
}

export interface AnalyticsComparison {
  previousCompletionPercentage: number | null;
  completionDeltaPercentagePoints: number | null;
  previousCoverage: Pick<AnalyticsCoverage, 'historyDayCount' | 'closedSlotCount' | 'plannedDayCount'>;
  comparisonAvailable: boolean;
  note: ComparisonNote;
  clamped: boolean;
}

export interface TimelinePoint {
  from: string;
  to: string;
  granularity: AnalyticsGranularity;
  state: AnalyticsDayState;
  plannedCount: number | null;
  completedCount: number | null;
  incompleteCount: number | null;
  completionPercentage: number | null;
  historyDayCount: number;
  slotCount: number;
  preliminary: boolean;
  series: AnalyticsSeries;
}

export interface WeekdayStat {
  weekday: number;
  daysWithPlannedTasks: number;
  closedDaysCount: number;
  plannedCount: number;
  completedCount: number;
  averagePlanned: number | null;
  averageCompleted: number | null;
  completionPercentage: number | null;
  reliable: boolean;
}

export interface WeekdayBreakdown {
  days: WeekdayStat[];
  bestWeekday: number | null;
  worstWeekday: number | null;
}

export interface WorkloadStat {
  bucket: WorkloadBucketId;
  days: number;
  plannedCount: number;
  completedCount: number;
  completionPercentage: number | null;
  averageCompleted: number | null;
  reliable: boolean;
}

export interface WorkloadInsight {
  available: boolean;
  reason: 'NONE' | 'INSUFFICIENT_OBSERVATIONS' | 'NO_DIFFERENCE';
  higher: WorkloadBucketId | null;
  lower: WorkloadBucketId | null;
}

export interface ReasonStat {
  reason: DailyReviewReasonCode;
  days: number;
  share: number | null;
}

export interface ReasonBreakdown {
  reasons: ReasonStat[];
  daysWithReasons: number;
  sharesMayExceed100: boolean;
}

export interface CalendarCell {
  date: string;
  inRange: boolean;
  state: AnalyticsDayState;
  plannedCount: number | null;
  completedCount: number | null;
  completionPercentage: number | null;
  hasComment: boolean;
  reviewId: string | null;
  preliminary: boolean;
}

export interface CalendarMonth {
  month: string;
  weeks: Array<Array<CalendarCell | null>>;
}

export interface TodayPreview {
  date: string;
  state: 'open' | 'no_tasks' | 'missing' | 'conflict';
  plannedCount: number | null;
  completedCount: number | null;
  incompleteCount: number | null;
  completionPercentage: number | null;
  reviewId: string | null;
  hasComment: boolean;
}

export interface PlanningCommentItem {
  reviewId: string;
  date: string;
  completionPercentage: number | null;
  plannedCount: number | null;
  completedCount: number | null;
  comment: string;
  reasons: DailyReviewReasonCode[];
  weekTitle: string;
  weekAvailable: boolean;
  historyAvailable: boolean;
}

export interface PlanningCommentsPage {
  items: PlanningCommentItem[];
  nextCursor: string | null;
}

export interface PlanningAnalyticsReport {
  period: {
    preset: AnalyticsPreset;
    dateFrom: string;
    dateTo: string;
    today: string;
    timeZone: string;
    granularity: AnalyticsGranularity;
  };
  comparisonPeriod: {
    dateFrom: string;
    dateTo: string;
    mode: 'previous_span' | 'month_to_date';
    empty: boolean;
  };
  coverage: AnalyticsCoverage;
  summary: AnalyticsSummary;
  comparison: AnalyticsComparison;
  timeline: TimelinePoint[];
  weekdayBreakdown: WeekdayBreakdown;
  workloadBreakdown: { buckets: WorkloadStat[]; insight: WorkloadInsight };
  reasonBreakdown: ReasonBreakdown;
  calendar: {
    mode: 'months' | 'heatmap';
    months: CalendarMonth[];
    days: CalendarCell[];
    heatmap: Array<Array<CalendarCell | null>>;
  };
  todayPreview: TodayPreview | null;
}

export interface ResolvedAnalyticsPeriod {
  preset: AnalyticsPreset;
  dateFrom: string;
  dateTo: string;
  comparisonFrom: string;
  comparisonTo: string;
  comparisonMode: 'previous_span' | 'month_to_date';
  comparisonClamped: boolean;
  comparisonEmpty: boolean;
}

interface ResolvedDay {
  date: string;
  role: 'past' | 'today' | 'future';
  outcome: 'with_tasks' | 'no_tasks' | 'missing' | 'untracked' | 'conflict';
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  transferredCount: number;
  removedCount: number;
  completionPercentage: number | null;
  hasComment: boolean;
  reviewId: string | null;
  reasons: DailyReviewReasonCode[];
  countsConfirmed: boolean;
}

function assertIso(value: string): string {
  if (!isRealIsoDate(value)) throw new PlannerHttpError('INVALID_DATE', 400);
  return value;
}

export function eachCalendarDate(from: string, to: string): string[] {
  if (!isRealIsoDate(from) || !isRealIsoDate(to) || from > to) return [];
  const days: string[] = [];
  let cursor = from;
  for (let guard = 0; guard <= ANALYTICS_MAX_RANGE_DAYS && cursor <= to; guard += 1) {
    days.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return days;
}

export function weekdayIndexMonday(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  const sundayBased = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return sundayBased === 0 ? 6 : sundayBased - 1;
}

export function granularityForRange(dayCount: number): AnalyticsGranularity {
  if (dayCount <= 31) return 'day';
  if (dayCount <= 90) return 'week';
  return 'month';
}

export function workloadBucket(plannedCount: number): WorkloadBucketId | null {
  if (plannedCount <= 0) return null;
  if (plannedCount <= 3) return '1-3';
  if (plannedCount <= 5) return '4-5';
  if (plannedCount <= 8) return '6-8';
  return '9+';
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function previousSpan(dateFrom: string, dateTo: string): { comparisonFrom: string; comparisonTo: string } {
  const length = calendarDaysBetween(dateFrom, dateTo) + 1;
  const comparisonTo = addCalendarDays(dateFrom, -1);
  const comparisonFrom = addCalendarDays(comparisonTo, -(length - 1));
  return { comparisonFrom, comparisonTo };
}

function monthStart(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

export function resolveAnalyticsPeriod(input: {
  today: string;
  preset?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): ResolvedAnalyticsPeriod {
  const today = assertIso(input.today);
  const rawPreset = input.preset?.trim() || null;
  if (rawPreset && !ANALYTICS_PRESETS.includes(rawPreset as AnalyticsPreset)) {
    throw new PlannerHttpError('INVALID_PRESET', 400);
  }
  const preset = (rawPreset as AnalyticsPreset | null) ?? (input.dateFrom || input.dateTo ? 'custom' : '30d');

  let dateFrom: string;
  let dateTo: string;
  if (preset === '7d' || preset === '30d' || preset === '90d') {
    const length = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
    dateTo = today;
    dateFrom = addCalendarDays(today, -(length - 1));
  } else if (preset === 'month') {
    dateFrom = monthStart(today);
    dateTo = today;
  } else {
    if (!input.dateFrom || !input.dateTo) throw new PlannerHttpError('INVALID_RANGE', 400);
    dateFrom = assertIso(input.dateFrom);
    dateTo = assertIso(input.dateTo);
  }

  if (dateFrom > dateTo) throw new PlannerHttpError('INVALID_RANGE', 400);
  const length = calendarDaysBetween(dateFrom, dateTo) + 1;
  if (length > ANALYTICS_MAX_RANGE_DAYS) throw new PlannerHttpError('RANGE_TOO_LONG', 400);

  if (preset === 'month') {
    const elapsedClosed = calendarDaysBetween(dateFrom, today);
    const previousMonthEnd = addCalendarDays(dateFrom, -1);
    const previousMonthFrom = monthStart(previousMonthEnd);
    const previousLength = calendarDaysBetween(previousMonthFrom, previousMonthEnd) + 1;
    if (elapsedClosed <= 0) {
      return {
        preset,
        dateFrom,
        dateTo,
        comparisonFrom: previousMonthFrom,
        comparisonTo: addCalendarDays(previousMonthFrom, -1),
        comparisonMode: 'month_to_date',
        comparisonClamped: false,
        comparisonEmpty: true,
      };
    }
    const comparable = Math.min(elapsedClosed, previousLength);
    return {
      preset,
      dateFrom,
      dateTo,
      comparisonFrom: previousMonthFrom,
      comparisonTo: addCalendarDays(previousMonthFrom, comparable - 1),
      comparisonMode: 'month_to_date',
      comparisonClamped: elapsedClosed > previousLength,
      comparisonEmpty: false,
    };
  }

  const comparison = previousSpan(dateFrom, dateTo);
  return {
    preset,
    dateFrom,
    dateTo,
    ...comparison,
    comparisonMode: 'previous_span',
    comparisonClamped: false,
    comparisonEmpty: false,
  };
}

function knownReasons(values: string[]): DailyReviewReasonCode[] {
  const seen = new Set<string>();
  const reasons: DailyReviewReasonCode[] = [];
  for (const value of values) {
    if (!REASON_SET.has(value) || seen.has(value)) continue;
    seen.add(value);
    reasons.push(value as DailyReviewReasonCode);
  }
  return reasons;
}

function countOf(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function resolveDay(date: string, today: string, rows: AnalyticsReviewInput[]): ResolvedDay {
  const role: ResolvedDay['role'] = date < today ? 'past' : date > today ? 'future' : 'today';
  const history = rows.filter((row) => row.historyAvailable);
  const notes = rows.filter((row) => !row.historyAvailable);
  const base = {
    date,
    role,
    plannedCount: 0,
    completedCount: 0,
    incompleteCount: 0,
    transferredCount: 0,
    removedCount: 0,
    completionPercentage: null as number | null,
    hasComment: rows.some((row) => row.comment.trim().length > 0),
    reviewId: null as string | null,
    reasons: [] as DailyReviewReasonCode[],
    countsConfirmed: false,
  };

  if (role === 'future') {
    return { ...base, outcome: 'missing' };
  }

  if (history.length > 1) {
    return { ...base, outcome: 'conflict' };
  }

  if (history.length === 1) {
    const row = history[0];
    const plannedCount = countOf(row.plannedCount);
    const completedCount = Math.min(plannedCount, countOf(row.completedCount));
    const closed = row.status === 'CLOSED' && role === 'past';
    const usable = closed || role === 'today';
    return {
      ...base,
      outcome: !usable ? 'untracked' : plannedCount > 0 ? 'with_tasks' : 'no_tasks',
      plannedCount: usable ? plannedCount : 0,
      completedCount: usable ? completedCount : 0,
      incompleteCount: usable ? Math.max(0, plannedCount - completedCount) : 0,
      transferredCount: usable ? countOf(row.transferredCount) : 0,
      removedCount: usable ? countOf(row.removedCount) : 0,
      completionPercentage: usable ? completionPercentageOf(completedCount, plannedCount) : null,
      hasComment: row.comment.trim().length > 0 || base.hasComment,
      reviewId: row.id,
      reasons: knownReasons(row.reasons),
      countsConfirmed: closed,
    };
  }

  if (notes.length > 0) {
    const row = notes[0];
    return {
      ...base,
      outcome: 'untracked',
      hasComment: row.comment.trim().length > 0 || base.hasComment,
      reviewId: row.id,
      reasons: knownReasons(row.reasons),
    };
  }

  return { ...base, outcome: 'missing' };
}

function emptySummary(): AnalyticsSummary {
  return {
    plannedCount: 0,
    completedCount: 0,
    incompleteCount: 0,
    transferredCount: 0,
    removedCount: 0,
    completionPercentage: null,
    averagePlanned: null,
    averageCompleted: null,
    transferRate: null,
    removedRate: null,
    closedDaysCount: 0,
    daysWithPlannedTasks: 0,
  };
}

function summarize(days: ResolvedDay[]): AnalyticsSummary {
  const confirmed = days.filter((day) => day.countsConfirmed);
  if (confirmed.length === 0) return emptySummary();
  const plannedCount = confirmed.reduce((total, day) => total + day.plannedCount, 0);
  const completedCount = confirmed.reduce((total, day) => total + day.completedCount, 0);
  const withPlan = confirmed.filter((day) => day.plannedCount > 0);
  return {
    plannedCount,
    completedCount,
    incompleteCount: Math.max(0, plannedCount - completedCount),
    transferredCount: confirmed.reduce((total, day) => total + day.transferredCount, 0),
    removedCount: confirmed.reduce((total, day) => total + day.removedCount, 0),
    completionPercentage: completionPercentageOf(completedCount, plannedCount),
    averagePlanned: withPlan.length > 0 ? round1(plannedCount / withPlan.length) : null,
    averageCompleted: withPlan.length > 0 ? round1(completedCount / withPlan.length) : null,
    transferRate: plannedCount > 0 ? completionPercentageOf(confirmed.reduce((total, day) => total + day.transferredCount, 0), plannedCount) : null,
    removedRate: plannedCount > 0 ? completionPercentageOf(confirmed.reduce((total, day) => total + day.removedCount, 0), plannedCount) : null,
    closedDaysCount: confirmed.length,
    daysWithPlannedTasks: withPlan.length,
  };
}

function coverageOf(dates: string[], today: string, resolved: ResolvedDay[]): AnalyticsCoverage {
  const past = resolved.filter((day) => day.role === 'past');
  return {
    selectedDayCount: dates.length,
    elapsedDayCount: dates.filter((date) => date <= today).length,
    closedSlotCount: dates.filter((date) => date < today).length,
    historyDayCount: past.filter((day) => day.countsConfirmed).length,
    plannedDayCount: past.filter((day) => day.outcome === 'with_tasks').length,
    missingDayCount: past.filter((day) => day.outcome === 'missing').length,
    untrackedDayCount: past.filter((day) => day.outcome === 'untracked').length,
    conflictDayCount: past.filter((day) => day.outcome === 'conflict').length,
    todayInRange: dates.includes(today),
    futureDayCount: dates.filter((date) => date > today).length,
    midDayTracking: 'UNKNOWN',
  };
}

function pointState(days: ResolvedDay[]): { state: AnalyticsDayState; series: AnalyticsSeries; preliminary: boolean } {
  if (days.length === 1 && days[0].role === 'today') {
    return { state: 'today', series: days[0].reviewId && days[0].outcome !== 'conflict' && days[0].outcome !== 'missing' ? 'preliminary' : 'gap', preliminary: true };
  }
  if (days.every((day) => day.role === 'future')) return { state: 'future', series: 'gap', preliminary: false };
  const past = days.filter((day) => day.role === 'past');
  const confirmed = past.filter((day) => day.countsConfirmed);
  const hasConflict = past.some((day) => day.outcome === 'conflict');
  const hasGap = past.some((day) => day.outcome === 'missing' || day.outcome === 'untracked');
  const preliminary = days.some((day) => day.role === 'today');
  if (past.length === 0) return { state: 'today', series: 'gap', preliminary };
  if (confirmed.length === 0 && hasConflict && !hasGap) return { state: 'conflict', series: 'gap', preliminary };
  if (confirmed.length === 0 && past.every((day) => day.outcome === 'untracked')) return { state: 'untracked', series: 'gap', preliminary };
  if (confirmed.length === 0) return { state: 'missing', series: 'gap', preliminary };
  if (hasGap || hasConflict) return { state: 'partial', series: confirmed.some((day) => day.plannedCount > 0) ? 'confirmed' : 'gap', preliminary };
  if (confirmed.every((day) => day.plannedCount === 0)) return { state: 'no_tasks', series: 'gap', preliminary };
  return { state: 'with_tasks', series: 'confirmed', preliminary };
}

function timelinePoint(from: string, to: string, granularity: AnalyticsGranularity, days: ResolvedDay[]): TimelinePoint {
  const pastConfirmed = days.filter((day) => day.countsConfirmed);
  const todayOnly = days.length === 1 && days[0].role === 'today' && days[0].reviewId !== null && days[0].outcome !== 'conflict';
  const confirmed = todayOnly ? days : pastConfirmed;
  const plannedCount = confirmed.reduce((total, day) => total + day.plannedCount, 0);
  const completedCount = confirmed.reduce((total, day) => total + day.completedCount, 0);
  const flags = pointState(days);
  const hasConfirmedPlan = confirmed.some((day) => day.plannedCount > 0);
  return {
    from,
    to,
    granularity,
    state: flags.state,
    plannedCount: confirmed.length > 0 ? plannedCount : null,
    completedCount: confirmed.length > 0 ? completedCount : null,
    incompleteCount: confirmed.length > 0 ? Math.max(0, plannedCount - completedCount) : null,
    completionPercentage: hasConfirmedPlan ? completionPercentageOf(completedCount, plannedCount) : null,
    historyDayCount: pastConfirmed.length,
    slotCount: days.filter((day) => day.role === 'past').length,
    preliminary: flags.preliminary,
    series: flags.series === 'confirmed' && !hasConfirmedPlan ? 'gap' : flags.series,
  };
}

function buildTimeline(dates: string[], resolved: Map<string, ResolvedDay>, granularity: AnalyticsGranularity): TimelinePoint[] {
  if (granularity === 'day') {
    return dates.map((date) => timelinePoint(date, date, 'day', [resolved.get(date)!]));
  }
  const groups = new Map<string, string[]>();
  for (const date of dates) {
    const key = granularity === 'week' ? addCalendarDays(date, -weekdayIndexMonday(date)) : monthKey(date);
    const group = groups.get(key);
    if (group) group.push(date);
    else groups.set(key, [date]);
  }
  return [...groups.values()].map((group) =>
    timelinePoint(group[0], group[group.length - 1], granularity, group.map((date) => resolved.get(date)!))
  );
}

function weekdayBreakdown(days: ResolvedDay[]): WeekdayBreakdown {
  const stats: WeekdayStat[] = Array.from({ length: 7 }, (_, weekday) => {
    const group = days.filter((day) => day.countsConfirmed && weekdayIndexMonday(day.date) === weekday);
    const plannedCount = group.reduce((total, day) => total + day.plannedCount, 0);
    const completedCount = group.reduce((total, day) => total + day.completedCount, 0);
    const withPlan = group.filter((day) => day.plannedCount > 0);
    return {
      weekday,
      daysWithPlannedTasks: withPlan.length,
      closedDaysCount: group.length,
      plannedCount,
      completedCount,
      averagePlanned: withPlan.length > 0 ? round1(plannedCount / withPlan.length) : null,
      averageCompleted: withPlan.length > 0 ? round1(completedCount / withPlan.length) : null,
      completionPercentage: completionPercentageOf(completedCount, plannedCount),
      reliable: withPlan.length >= WEEKDAY_MIN_GROUP,
    };
  });
  const reliable = stats.filter((day) => day.reliable && day.completionPercentage !== null);
  let bestWeekday: number | null = null;
  let worstWeekday: number | null = null;
  if (reliable.length >= 2) {
    const percentages = reliable.map((day) => day.completionPercentage ?? 0);
    const highest = Math.max(...percentages);
    const lowest = Math.min(...percentages);
    if (highest !== lowest) {
      const best = reliable.filter((day) => day.completionPercentage === highest);
      const worst = reliable.filter((day) => day.completionPercentage === lowest);
      if (best.length === 1) bestWeekday = best[0].weekday;
      if (worst.length === 1) worstWeekday = worst[0].weekday;
    }
  }
  return { days: stats, bestWeekday, worstWeekday };
}

const BUCKETS: WorkloadBucketId[] = ['1-3', '4-5', '6-8', '9+'];

function workloadBreakdown(days: ResolvedDay[]): { buckets: WorkloadStat[]; insight: WorkloadInsight } {
  const buckets = BUCKETS.map((bucket) => {
    const group = days.filter((day) => day.countsConfirmed && workloadBucket(day.plannedCount) === bucket);
    const plannedCount = group.reduce((total, day) => total + day.plannedCount, 0);
    const completedCount = group.reduce((total, day) => total + day.completedCount, 0);
    return {
      bucket,
      days: group.length,
      plannedCount,
      completedCount,
      completionPercentage: completionPercentageOf(completedCount, plannedCount),
      averageCompleted: group.length > 0 ? round1(completedCount / group.length) : null,
      reliable: group.length >= WORKLOAD_MIN_GROUP,
    };
  });
  const plannedDays = days.filter((day) => day.countsConfirmed && day.plannedCount > 0).length;
  const reliable = buckets.filter((bucket) => bucket.reliable && bucket.completionPercentage !== null);
  let insight: WorkloadInsight = { available: false, reason: 'INSUFFICIENT_OBSERVATIONS', higher: null, lower: null };
  if (plannedDays >= WORKLOAD_MIN_DAYS && reliable.length >= 2) {
    const highest = Math.max(...reliable.map((bucket) => bucket.completionPercentage ?? 0));
    const lowest = Math.min(...reliable.map((bucket) => bucket.completionPercentage ?? 0));
    const higher = reliable.filter((bucket) => bucket.completionPercentage === highest);
    const lower = reliable.filter((bucket) => bucket.completionPercentage === lowest);
    if (highest !== lowest && higher.length === 1 && lower.length === 1) {
      insight = { available: true, reason: 'NONE', higher: higher[0].bucket, lower: lower[0].bucket };
    } else {
      insight = { available: false, reason: 'NO_DIFFERENCE', higher: null, lower: null };
    }
  }
  return { buckets, insight };
}

function reasonBreakdown(days: ResolvedDay[]): ReasonBreakdown {
  const included = days.filter((day) => day.role === 'past' && day.outcome !== 'conflict' && day.outcome !== 'missing' && (day.countsConfirmed || day.outcome === 'untracked'));
  const withReasons = included.filter((day) => day.reasons.length > 0);
  const counts = new Map<DailyReviewReasonCode, number>();
  for (const day of withReasons) {
    for (const reason of day.reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const reasons = REASON_ORDER
    .map((reason) => ({
      reason,
      days: counts.get(reason) ?? 0,
      share: withReasons.length > 0 && (counts.get(reason) ?? 0) > 0
        ? completionPercentageOf(counts.get(reason) ?? 0, withReasons.length)
        : null,
    }))
    .filter((reason) => reason.days > 0)
    .sort((left, right) => right.days - left.days || REASON_ORDER.indexOf(left.reason) - REASON_ORDER.indexOf(right.reason));
  return {
    reasons,
    daysWithReasons: withReasons.length,
    sharesMayExceed100: withReasons.some((day) => day.reasons.length > 1),
  };
}

function cellFromDay(day: ResolvedDay, inRange: boolean): CalendarCell {
  const state: AnalyticsDayState = !inRange
    ? day.role === 'future' ? 'future' : 'outside'
    : day.role === 'today'
      ? 'today'
      : day.role === 'future'
        ? 'future'
        : day.outcome;
  const showCounts = inRange && (day.countsConfirmed || (day.role === 'today' && day.reviewId !== null && day.outcome !== 'conflict'));
  return {
    date: day.date,
    inRange,
    state,
    plannedCount: showCounts ? day.plannedCount : null,
    completedCount: showCounts ? day.completedCount : null,
    completionPercentage: showCounts ? day.completionPercentage : null,
    hasComment: inRange && day.hasComment,
    reviewId: inRange && day.outcome !== 'conflict' ? day.reviewId : null,
    preliminary: day.role === 'today',
  };
}

function outsideCell(date: string, today: string): CalendarCell {
  return {
    date,
    inRange: false,
    state: date > today ? 'future' : 'outside',
    plannedCount: null,
    completedCount: null,
    completionPercentage: null,
    hasComment: false,
    reviewId: null,
    preliminary: date === today,
  };
}

function monthWeeks(month: string, today: string, cells: Map<string, CalendarCell>): CalendarMonth {
  const [year, monthNumber] = month.split('-').map(Number);
  const count = daysInMonth(year, monthNumber);
  const first = `${month}-01`;
  const slots: Array<CalendarCell | null> = Array.from({ length: weekdayIndexMonday(first) }, () => null);
  for (let day = 1; day <= count; day += 1) {
    const iso = `${month}-${String(day).padStart(2, '0')}`;
    slots.push(cells.get(iso) ?? outsideCell(iso, today));
  }
  while (slots.length % 7 !== 0) slots.push(null);
  const weeks: Array<Array<CalendarCell | null>> = [];
  for (let index = 0; index < slots.length; index += 7) weeks.push(slots.slice(index, index + 7));
  return { month, weeks };
}

function heatmapOf(dates: string[], cells: Map<string, CalendarCell>): Array<Array<CalendarCell | null>> {
  if (dates.length === 0) return [];
  const start = addCalendarDays(dates[0], -weekdayIndexMonday(dates[0]));
  const end = addCalendarDays(dates[dates.length - 1], 6 - weekdayIndexMonday(dates[dates.length - 1]));
  const weeks: Array<Array<CalendarCell | null>> = [];
  let cursor = start;
  while (cursor <= end) {
    const week: Array<CalendarCell | null> = [];
    for (let index = 0; index < 7; index += 1) {
      const date = addCalendarDays(cursor, index);
      week.push(date >= dates[0] && date <= dates[dates.length - 1] ? (cells.get(date) ?? null) : null);
    }
    weeks.push(week);
    cursor = addCalendarDays(cursor, 7);
  }
  return weeks;
}

function todayPreviewOf(day: ResolvedDay | undefined): TodayPreview | null {
  if (!day || day.role !== 'today') return null;
  if (day.outcome === 'conflict') {
    return {
      date: day.date,
      state: 'conflict',
      plannedCount: null,
      completedCount: null,
      incompleteCount: null,
      completionPercentage: null,
      reviewId: null,
      hasComment: day.hasComment,
    };
  }
  if (!day.reviewId) {
    return {
      date: day.date,
      state: 'missing',
      plannedCount: null,
      completedCount: null,
      incompleteCount: null,
      completionPercentage: null,
      reviewId: null,
      hasComment: false,
    };
  }
  return {
    date: day.date,
    state: day.plannedCount > 0 ? 'open' : 'no_tasks',
    plannedCount: day.plannedCount,
    completedCount: day.completedCount,
    incompleteCount: day.incompleteCount,
    completionPercentage: day.completionPercentage,
    reviewId: day.reviewId,
    hasComment: day.hasComment,
  };
}

function resolveWindow(from: string, to: string, today: string, byDate: Map<string, AnalyticsReviewInput[]>): ResolvedDay[] {
  if (!isRealIsoDate(from) || !isRealIsoDate(to) || from > to) return [];
  return eachCalendarDate(from, to).map((date) => resolveDay(date, today, byDate.get(date) ?? []));
}

export function buildPlanningAnalytics(input: {
  preset: AnalyticsPreset;
  today: string;
  timeZone: string;
  dateFrom: string;
  dateTo: string;
  comparisonFrom: string;
  comparisonTo: string;
  comparisonMode: 'previous_span' | 'month_to_date';
  comparisonClamped: boolean;
  comparisonEmpty: boolean;
  reviews: AnalyticsReviewInput[];
}): PlanningAnalyticsReport {
  const byDate = new Map<string, AnalyticsReviewInput[]>();
  for (const review of input.reviews) {
    if (!isRealIsoDate(review.date)) continue;
    const group = byDate.get(review.date);
    if (group) group.push(review);
    else byDate.set(review.date, [review]);
  }

  const dates = eachCalendarDate(input.dateFrom, input.dateTo);
  const resolvedList = dates.map((date) => resolveDay(date, input.today, byDate.get(date) ?? []));
  const resolved = new Map(resolvedList.map((day) => [day.date, day]));
  const summary = summarize(resolvedList);
  const coverage = coverageOf(dates, input.today, resolvedList);
  const previousDays = input.comparisonEmpty ? [] : resolveWindow(input.comparisonFrom, input.comparisonTo, input.today, byDate);
  const previousSummary = summarize(previousDays);
  const previousDates = input.comparisonEmpty ? [] : eachCalendarDate(input.comparisonFrom, input.comparisonTo);
  const previousCoverage = coverageOf(previousDates, input.today, previousDays);
  const comparisonAvailable = summary.completionPercentage !== null && previousSummary.completionPercentage !== null;
  const currentRatio = coverage.closedSlotCount > 0 ? coverage.historyDayCount / coverage.closedSlotCount : null;
  const previousRatio = previousCoverage.closedSlotCount > 0 ? previousCoverage.historyDayCount / previousCoverage.closedSlotCount : null;
  let note: ComparisonNote = 'NONE';
  if (!comparisonAvailable) note = 'INSUFFICIENT_DATA';
  else if (input.comparisonClamped) note = 'SHORTER_PREVIOUS_MONTH';
  else if (currentRatio !== null && previousRatio !== null && Math.abs(currentRatio - previousRatio) >= 0.25) note = 'COVERAGE_DIFFERS';

  const granularity = granularityForRange(dates.length);
  const cells = new Map<string, CalendarCell>();
  for (const day of resolvedList) cells.set(day.date, cellFromDay(day, true));
  const months = [...new Set(dates.map(monthKey))].map((month) => monthWeeks(month, input.today, cells));
  const today = resolved.get(input.today);

  return {
    period: {
      preset: input.preset,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      today: input.today,
      timeZone: input.timeZone,
      granularity,
    },
    comparisonPeriod: {
      dateFrom: input.comparisonFrom,
      dateTo: input.comparisonTo,
      mode: input.comparisonMode,
      empty: input.comparisonEmpty,
    },
    coverage,
    summary,
    comparison: {
      previousCompletionPercentage: previousSummary.completionPercentage,
      completionDeltaPercentagePoints: comparisonAvailable
        ? (summary.completionPercentage ?? 0) - (previousSummary.completionPercentage ?? 0)
        : null,
      previousCoverage: {
        historyDayCount: previousCoverage.historyDayCount,
        closedSlotCount: previousCoverage.closedSlotCount,
        plannedDayCount: previousCoverage.plannedDayCount,
      },
      comparisonAvailable,
      note,
      clamped: input.comparisonClamped,
    },
    timeline: buildTimeline(dates, resolved, granularity),
    weekdayBreakdown: weekdayBreakdown(resolvedList),
    workloadBreakdown: workloadBreakdown(resolvedList),
    reasonBreakdown: reasonBreakdown(resolvedList),
    calendar: {
      mode: dates.length <= 62 ? 'months' : 'heatmap',
      months: dates.length <= 62 ? months : [],
      days: dates.map((date) => cells.get(date)!),
      heatmap: heatmapOf(dates, cells),
    },
    todayPreview: coverage.todayInRange ? todayPreviewOf(today) : null,
  };
}

export interface AnalyticsCommentsQuery {
  dateFrom: string;
  dateTo: string;
  search: string;
  reasons: DailyReviewReasonCode[];
  cursor: { date: string; id: string } | null;
  limit: number;
}

export function parseAnalyticsCommentsQuery(input: {
  today: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  search?: string | null;
  reasons?: string | null;
  cursor?: string | null;
  limit?: string | null;
}): AnalyticsCommentsQuery {
  const period = resolveAnalyticsPeriod({
    today: input.today,
    preset: input.dateFrom || input.dateTo ? 'custom' : '30d',
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
  });
  const search = (input.search ?? '').trim();
  if (search.length > ANALYTICS_SEARCH_MAX) throw new PlannerHttpError('INVALID_SEARCH', 400);
  const reasons = (input.reasons ?? '')
    .split(',')
    .map((reason) => reason.trim())
    .filter(Boolean);
  if (reasons.length > REASON_ORDER.length) throw new PlannerHttpError('INVALID_REASONS', 400);
  const uniqueReasons: DailyReviewReasonCode[] = [];
  for (const reason of reasons) {
    if (!REASON_SET.has(reason)) throw new PlannerHttpError('INVALID_REASONS', 400);
    if (!uniqueReasons.includes(reason as DailyReviewReasonCode)) uniqueReasons.push(reason as DailyReviewReasonCode);
  }
  let limit = ANALYTICS_COMMENTS_DEFAULT_LIMIT;
  if (input.limit != null && input.limit !== '') {
    if (!/^\d+$/.test(input.limit)) throw new PlannerHttpError('INVALID_PAGINATION', 400);
    limit = Number(input.limit);
    if (limit < 1 || limit > ANALYTICS_COMMENTS_MAX_LIMIT) throw new PlannerHttpError('INVALID_PAGINATION', 400);
  }
  let cursor: { date: string; id: string } | null = null;
  if (input.cursor != null && input.cursor !== '') {
    const separator = input.cursor.indexOf('_');
    const date = separator === -1 ? '' : input.cursor.slice(0, separator);
    const id = separator === -1 ? '' : input.cursor.slice(separator + 1);
    if (!isRealIsoDate(date) || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) throw new PlannerHttpError('INVALID_CURSOR', 400);
    cursor = { date, id };
  }
  return { dateFrom: period.dateFrom, dateTo: period.dateTo, search, reasons: uniqueReasons, cursor, limit };
}
