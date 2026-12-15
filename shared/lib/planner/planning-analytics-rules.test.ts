import { describe, expect, it } from 'vitest';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';
import {
  buildPlanningAnalytics,
  granularityForRange,
  parseAnalyticsCommentsQuery,
  resolveAnalyticsPeriod,
  weekdayIndexMonday,
  workloadBucket,
  type AnalyticsReviewInput,
} from '@/shared/lib/planner/planning-analytics-rules';

const TODAY = '2026-12-08';

function review(date: string, overrides: Partial<AnalyticsReviewInput> = {}): AnalyticsReviewInput {
  return {
    id: `review-${date}-${overrides.id ?? 'a'}`,
    date,
    status: 'CLOSED',
    historyAvailable: true,
    plannedCount: 0,
    completedCount: 0,
    incompleteCount: 0,
    transferredCount: 0,
    removedCount: 0,
    completionPercentage: null,
    comment: '',
    reasons: [],
    weekTitle: '07.12–13.12.2026',
    weekColumnId: 'week-1',
    closedAt: `${date}T23:00:00.000Z`,
    ...overrides,
  };
}

function planned(date: string, completed: number, total: number, overrides: Partial<AnalyticsReviewInput> = {}): AnalyticsReviewInput {
  return review(date, {
    plannedCount: total,
    completedCount: completed,
    incompleteCount: total - completed,
    completionPercentage: Math.round((completed / total) * 100),
    ...overrides,
  });
}

function report(reviews: AnalyticsReviewInput[], overrides: Partial<Parameters<typeof buildPlanningAnalytics>[0]> = {}) {
  const period = resolveAnalyticsPeriod({
    today: overrides.today ?? TODAY,
    preset: overrides.preset ?? 'custom',
    dateFrom: overrides.dateFrom ?? '2026-12-01',
    dateTo: overrides.dateTo ?? TODAY,
  });
  return buildPlanningAnalytics({
    preset: period.preset,
    today: overrides.today ?? TODAY,
    timeZone: overrides.timeZone ?? 'Europe/Moscow',
    dateFrom: overrides.dateFrom ?? period.dateFrom,
    dateTo: overrides.dateTo ?? period.dateTo,
    comparisonFrom: overrides.comparisonFrom ?? period.comparisonFrom,
    comparisonTo: overrides.comparisonTo ?? period.comparisonTo,
    comparisonMode: overrides.comparisonMode ?? period.comparisonMode,
    comparisonClamped: overrides.comparisonClamped ?? period.comparisonClamped,
    comparisonEmpty: overrides.comparisonEmpty ?? period.comparisonEmpty,
    reviews,
  });
}

describe('planning analytics periods', () => {
  it('defaults to the last 30 calendar days and the preceding window', () => {
    expect(resolveAnalyticsPeriod({ today: TODAY })).toMatchObject({
      preset: '30d',
      dateFrom: '2026-11-09',
      dateTo: TODAY,
      comparisonFrom: '2026-10-10',
      comparisonTo: '2026-11-08',
      comparisonMode: 'previous_span',
    });
  });

  it('builds 7 and 90 day windows inclusive of today', () => {
    expect(resolveAnalyticsPeriod({ today: TODAY, preset: '7d' })).toMatchObject({
      dateFrom: '2026-12-02',
      dateTo: TODAY,
      comparisonFrom: '2026-11-25',
      comparisonTo: '2026-12-01',
    });
    expect(resolveAnalyticsPeriod({ today: TODAY, preset: '90d' }).dateFrom).toBe('2026-09-10');
  });

  it('compares an incomplete month with the same elapsed days of the previous month', () => {
    expect(resolveAnalyticsPeriod({ today: TODAY, preset: 'month' })).toMatchObject({
      dateFrom: '2026-12-01',
      dateTo: TODAY,
      comparisonFrom: '2026-11-01',
      comparisonTo: '2026-11-07',
      comparisonMode: 'month_to_date',
      comparisonClamped: false,
    });
  });

  it('clamps a long month against a shorter previous month', () => {
    expect(resolveAnalyticsPeriod({ today: '2026-03-31', preset: 'month' })).toMatchObject({
      comparisonFrom: '2026-02-01',
      comparisonTo: '2026-02-28',
      comparisonClamped: true,
    });
  });

  it('keeps February 29 in a leap-year comparison', () => {
    expect(resolveAnalyticsPeriod({ today: '2024-03-31', preset: 'month' })).toMatchObject({
      comparisonFrom: '2024-02-01',
      comparisonTo: '2024-02-29',
      comparisonClamped: true,
    });
  });

  it('rejects an inverted range, an impossible date, a huge range and an unknown preset', () => {
    expect(() => resolveAnalyticsPeriod({ today: TODAY, preset: 'custom', dateFrom: '2026-12-08', dateTo: '2026-12-01' })).toThrow(PlannerHttpError);
    expect(() => resolveAnalyticsPeriod({ today: '2026-02-31', preset: 'custom', dateFrom: '2026-02-01', dateTo: '2026-02-10' })).toThrow('INVALID_DATE');
    expect(() => resolveAnalyticsPeriod({ today: TODAY, preset: 'custom', dateFrom: '2025-01-01', dateTo: '2026-01-02' })).toThrow('RANGE_TOO_LONG');
    expect(() => resolveAnalyticsPeriod({ today: TODAY, preset: 'year' })).toThrow('INVALID_PRESET');
  });
});

describe('planning analytics summary', () => {
  it('returns an empty calculation when the period has no history and does not treat gaps as zero', () => {
    const analytics = report([]);
    expect(analytics.summary.completionPercentage).toBeNull();
    expect(analytics.summary.plannedCount).toBe(0);
    expect(analytics.coverage.missingDayCount).toBe(7);
    expect(analytics.coverage.historyDayCount).toBe(0);
    expect(analytics.timeline.find((point) => point.from === '2026-12-01')?.completionPercentage).toBeNull();
  });

  it('does not call a closed day without tasks a failed plan', () => {
    const analytics = report([review('2026-12-07')]);
    expect(analytics.summary).toMatchObject({
      plannedCount: 0,
      completionPercentage: null,
      closedDaysCount: 1,
      daysWithPlannedTasks: 0,
      averagePlanned: null,
    });
    expect(analytics.calendar.days.find((day) => day.date === '2026-12-07')?.state).toBe('no_tasks');
  });

  it('weights completion by tasks rather than averaging daily percentages', () => {
    const analytics = report([
      planned('2026-12-06', 1, 2),
      planned('2026-12-07', 9, 10),
    ]);
    expect(analytics.summary).toMatchObject({
      plannedCount: 12,
      completedCount: 10,
      incompleteCount: 2,
      completionPercentage: 83,
      averagePlanned: 6,
      averageCompleted: 5,
      daysWithPlannedTasks: 2,
    });
  });

  it('rounds a one-third completion to 33 and averages to one decimal', () => {
    const analytics = report([
      planned('2026-12-05', 1, 3),
      planned('2026-12-06', 1, 3),
      planned('2026-12-07', 0, 1),
    ]);
    expect(analytics.summary.completionPercentage).toBe(29);
    expect(analytics.summary.averagePlanned).toBe(2.3);
  });

  it('sums several days and keeps transfers and removals out of a second incomplete total', () => {
    const analytics = report([
      planned('2026-12-06', 2, 4, { transferredCount: 1, removedCount: 1, incompleteCount: 2 }),
      planned('2026-12-07', 1, 1),
    ]);
    expect(analytics.summary).toMatchObject({
      plannedCount: 5,
      completedCount: 3,
      incompleteCount: 2,
      transferredCount: 1,
      removedCount: 1,
      transferRate: 20,
      removedRate: 20,
      completionPercentage: 60,
    });
  });

  it('excludes the current day, future days and days without history from the final result', () => {
    const analytics = report([
      planned('2026-12-07', 2, 2),
      planned(TODAY, 0, 10, { status: 'OPEN', closedAt: null }),
      planned('2026-12-09', 0, 10),
    ], { dateTo: '2026-12-10' });
    expect(analytics.summary).toMatchObject({ plannedCount: 2, completedCount: 2, completionPercentage: 100 });
    expect(analytics.todayPreview).toMatchObject({ state: 'open', plannedCount: 10, completionPercentage: 0 });
    expect(analytics.calendar.days.find((day) => day.date === '2026-12-06')?.state).toBe('missing');
    expect(analytics.calendar.days.find((day) => day.date === '2026-12-09')?.state).toBe('future');
    expect(analytics.coverage.futureDayCount).toBe(2);
  });

  it('does not connect a fully completed day through a missing day as a lower result', () => {
    const analytics = report([planned('2026-12-07', 2, 2)], { dateFrom: '2026-12-06', dateTo: '2026-12-07' });
    expect(analytics.summary.completionPercentage).toBe(100);
    expect(analytics.timeline.filter((point) => point.series === 'confirmed')).toHaveLength(1);
  });
});

describe('planning analytics comparison', () => {
  it('reports improvement, decline and no change in percentage points', () => {
    const improved = report([
      planned('2026-12-06', 1, 2),
      planned('2026-12-07', 2, 2),
    ], { dateFrom: '2026-12-07', dateTo: '2026-12-07' });
    expect(improved.comparison).toMatchObject({
      previousCompletionPercentage: 50,
      completionDeltaPercentagePoints: 50,
      comparisonAvailable: true,
    });

    const declined = report([
      planned('2026-12-06', 2, 2),
      planned('2026-12-07', 0, 2),
    ], { dateFrom: '2026-12-07', dateTo: '2026-12-07' });
    expect(declined.comparison.completionDeltaPercentagePoints).toBe(-100);

    const same = report([
      planned('2026-12-06', 1, 2),
      planned('2026-12-07', 1, 2),
    ], { dateFrom: '2026-12-07', dateTo: '2026-12-07' });
    expect(same.comparison.completionDeltaPercentagePoints).toBe(0);
  });

  it('does not invent a trend when either period has no planned tasks', () => {
    const analytics = report([planned('2026-12-07', 2, 2)], { dateFrom: '2026-12-07', dateTo: '2026-12-07' });
    expect(analytics.comparison).toMatchObject({
      comparisonAvailable: false,
      completionDeltaPercentagePoints: null,
      note: 'INSUFFICIENT_DATA',
    });
    const emptyCurrent = report([planned('2026-11-30', 2, 2)], { dateFrom: '2026-12-07', dateTo: '2026-12-07' });
    expect(emptyCurrent.comparison.comparisonAvailable).toBe(false);
  });

  it('explains uneven history coverage and a shorter previous month', () => {
    const uneven = report([
      ...['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'].map((date) => planned(date, 1, 1)),
      planned('2026-12-07', 1, 1),
    ], { dateFrom: '2026-12-01', dateTo: '2026-12-07' });
    expect(uneven.comparison.note).toBe('COVERAGE_DIFFERS');
    expect(uneven.comparison.comparisonAvailable).toBe(true);

    const month = report([
      planned('2026-02-01', 1, 2),
      planned('2026-03-01', 2, 2),
    ], { today: '2026-03-31', preset: 'month', dateFrom: '2026-03-01', dateTo: '2026-03-31' });
    expect(month.comparison).toMatchObject({ note: 'SHORTER_PREVIOUS_MONTH', clamped: true, comparisonAvailable: true });
    expect(month.comparison.completionDeltaPercentagePoints).toBe(50);
  });
});

describe('planning analytics groupings', () => {
  it('groups weekdays by the calendar date and refuses a winner from one observation', () => {
    expect(weekdayIndexMonday('2026-12-07')).toBe(0);
    expect(weekdayIndexMonday('2027-01-01')).toBe(4);
    const single = report([planned('2026-12-07', 2, 2)]);
    expect(single.weekdayBreakdown.days[0]).toMatchObject({ plannedCount: 2, completedCount: 2, completionPercentage: 100, reliable: false });
    expect(single.weekdayBreakdown.bestWeekday).toBeNull();
    expect(single.weekdayBreakdown.worstWeekday).toBeNull();
  });

  it('uses task-weighted weekday percentages and names a weekday only after three planned days', () => {
    const mondays = ['2026-12-07', '2026-12-14', '2026-12-21'].map((date) => planned(date, 2, 2));
    const tuesdays = ['2026-12-08', '2026-12-15', '2026-12-22'].map((date) => planned(date, 0, 2));
    const analytics = report([...mondays, ...tuesdays], { today: '2026-12-28', dateFrom: '2026-12-07', dateTo: '2026-12-28' });
    expect(analytics.weekdayBreakdown.days[0].completionPercentage).toBe(100);
    expect(analytics.weekdayBreakdown.days[1].completionPercentage).toBe(0);
    expect(analytics.weekdayBreakdown.bestWeekday).toBe(0);
    expect(analytics.weekdayBreakdown.worstWeekday).toBe(1);
  });

  it('places workload boundaries in the documented groups and skips empty days', () => {
    expect(workloadBucket(0)).toBeNull();
    expect(workloadBucket(1)).toBe('1-3');
    expect(workloadBucket(3)).toBe('1-3');
    expect(workloadBucket(4)).toBe('4-5');
    expect(workloadBucket(5)).toBe('4-5');
    expect(workloadBucket(6)).toBe('6-8');
    expect(workloadBucket(8)).toBe('6-8');
    expect(workloadBucket(9)).toBe('9+');
    const analytics = report([review('2026-12-06'), planned('2026-12-07', 1, 3)]);
    expect(analytics.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '1-3')).toMatchObject({ days: 1, plannedCount: 3 });
    expect(analytics.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '4-5')?.days).toBe(0);
    expect(analytics.workloadBreakdown.insight.available).toBe(false);
  });

  it('states a workload observation only when both groups and the period are large enough', () => {
    const light = Array.from({ length: 11 }, (_, index) => planned(`2026-11-${String(index + 1).padStart(2, '0')}`, 2, 2));
    const heavy = ['2026-11-20', '2026-11-21', '2026-11-22'].map((date) => planned(date, 4, 8));
    const enough = report([...light, ...heavy], { dateFrom: '2026-11-01', dateTo: '2026-11-30' });
    expect(enough.workloadBreakdown.insight).toEqual({ available: true, reason: 'NONE', higher: '1-3', lower: '6-8' });

    const sparse = report([planned('2026-12-06', 2, 2), planned('2026-12-07', 4, 8)]);
    expect(sparse.workloadBreakdown.insight).toMatchObject({ available: false, reason: 'INSUFFICIENT_OBSERVATIONS' });
  });

  it('aggregates a long range by weeks or months using sums, not daily averages', () => {
    expect(granularityForRange(31)).toBe('day');
    expect(granularityForRange(32)).toBe('week');
    expect(granularityForRange(91)).toBe('month');
    const analytics = report([
      planned('2026-11-02', 1, 2),
      planned('2026-11-03', 9, 10),
    ], { dateFrom: '2026-11-01', dateTo: '2026-12-08' });
    expect(analytics.period.granularity).toBe('week');
    const week = analytics.timeline.find((point) => point.from <= '2026-11-02' && point.to >= '2026-11-03');
    expect(week).toMatchObject({ state: 'partial', completionPercentage: 83, plannedCount: 12, completedCount: 10 });
    expect(week?.series).toBe('confirmed');
  });
});

describe('planning analytics reasons and calendar', () => {
  it('counts each reason once per day and allows the shares to exceed 100 percent', () => {
    const analytics = report([
      planned('2026-12-06', 0, 2, { reasons: ['OVERPLANNING', 'LOW_ENERGY'], comment: 'heavy' }),
      planned('2026-12-07', 1, 2, { reasons: ['OVERPLANNING'] }),
      review('2026-12-05'),
    ]);
    expect(analytics.reasonBreakdown.daysWithReasons).toBe(2);
    expect(analytics.reasonBreakdown.sharesMayExceed100).toBe(true);
    expect(analytics.reasonBreakdown.reasons.map((reason) => [reason.reason, reason.days, reason.share])).toEqual([
      ['OVERPLANNING', 2, 100],
      ['LOW_ENERGY', 1, 50],
    ]);
  });

  it('keeps a repeated reason on one day as a single mention', () => {
    const analytics = report([planned('2026-12-07', 0, 1, { reasons: ['OTHER', 'OTHER'] })]);
    expect(analytics.reasonBreakdown.reasons).toEqual([{ reason: 'OTHER', days: 1, share: 100 }]);
  });

  it('marks closed, empty, missing, current, future and conflict days without summing duplicates', () => {
    const analytics = report([
      planned('2026-12-06', 1, 1),
      review('2026-12-05'),
      planned(TODAY, 1, 4, { status: 'OPEN', closedAt: null, comment: 'still going' }),
      planned('2026-12-04', 1, 1, { id: 'old' }),
      planned('2026-12-04', 0, 10, { id: 'new', weekColumnId: null }),
    ], { dateFrom: '2026-12-03', dateTo: '2026-12-09' });
    const cell = (date: string) => analytics.calendar.days.find((day) => day.date === date);
    expect(cell('2026-12-06')).toMatchObject({ state: 'with_tasks', completionPercentage: 100 });
    expect(cell('2026-12-05')).toMatchObject({ state: 'no_tasks', completionPercentage: null });
    expect(cell('2026-12-03')?.state).toBe('missing');
    expect(cell(TODAY)).toMatchObject({ state: 'today', preliminary: true, hasComment: true });
    expect(cell('2026-12-09')?.state).toBe('future');
    expect(cell('2026-12-04')).toMatchObject({ state: 'conflict', reviewId: null, completionPercentage: null });
    expect(analytics.summary).toMatchObject({ plannedCount: 1, completedCount: 1, completionPercentage: 100 });
    expect(analytics.coverage.conflictDayCount).toBe(1);
  });

  it('crosses a month, a year and a leap day without dropping the calendar date', () => {
    const year = report([], { today: '2027-01-04', dateFrom: '2026-12-28', dateTo: '2027-01-03' });
    expect(year.calendar.months.map((month) => month.month)).toEqual(['2026-12', '2027-01']);
    expect(year.calendar.days.some((day) => day.date === '2027-01-01')).toBe(true);
    const leap = report([planned('2024-02-29', 1, 1)], { today: '2024-03-01', dateFrom: '2024-02-01', dateTo: '2024-02-29' });
    expect(leap.calendar.days).toHaveLength(29);
    expect(leap.calendar.days.at(-1)?.date).toBe('2024-02-29');
    expect(leap.summary.completionPercentage).toBe(100);
    const tokyo = report([planned('2026-12-08', 4, 4, { status: 'OPEN', closedAt: null })], { today: '2026-12-08', timeZone: 'Asia/Tokyo' });
    expect(tokyo.summary.plannedCount).toBe(0);
    expect(tokyo.todayPreview?.plannedCount).toBe(4);
  });

  it('leaves an untracked note out of the productivity totals', () => {
    const analytics = report([
      review('2026-12-07', { historyAvailable: false, plannedCount: null, comment: 'forgot', reasons: ['OTHER'] }),
    ]);
    expect(analytics.summary.completionPercentage).toBeNull();
    expect(analytics.coverage.untrackedDayCount).toBe(1);
    expect(analytics.reasonBreakdown.daysWithReasons).toBe(1);
    expect(analytics.calendar.days.find((day) => day.date === '2026-12-07')).toMatchObject({ state: 'untracked', reviewId: 'review-2026-12-07-a' });
  });
});

describe('planning analytics comment query', () => {
  it('parses search, reasons, sort cursor and page size', () => {
    expect(parseAnalyticsCommentsQuery({
      today: TODAY,
      dateFrom: '2026-12-01',
      dateTo: '2026-12-07',
      search: '  резерв  ',
      reasons: 'OVERPLANNING,LOW_ENERGY,OVERPLANNING',
      cursor: '2026-12-07_cmreview01',
      limit: '8',
    })).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-07',
      search: 'резерв',
      reasons: ['OVERPLANNING', 'LOW_ENERGY'],
      cursor: { date: '2026-12-07', id: 'cmreview01' },
      limit: 8,
    });
  });

  it('rejects an invalid search, reason, cursor and page', () => {
    expect(() => parseAnalyticsCommentsQuery({ today: TODAY, dateFrom: '2026-12-01', dateTo: '2026-12-02', search: 'x'.repeat(201) })).toThrow('INVALID_SEARCH');
    expect(() => parseAnalyticsCommentsQuery({ today: TODAY, dateFrom: '2026-12-01', dateTo: '2026-12-02', reasons: 'NOPE' })).toThrow('INVALID_REASONS');
    expect(() => parseAnalyticsCommentsQuery({ today: TODAY, dateFrom: '2026-12-01', dateTo: '2026-12-02', cursor: 'bad' })).toThrow('INVALID_CURSOR');
    expect(() => parseAnalyticsCommentsQuery({ today: TODAY, dateFrom: '2026-12-01', dateTo: '2026-12-02', limit: '0' })).toThrow('INVALID_PAGINATION');
    expect(() => parseAnalyticsCommentsQuery({ today: TODAY, dateFrom: '2026-12-01', dateTo: '2026-12-02', limit: '31' })).toThrow('INVALID_PAGINATION');
  });
});
