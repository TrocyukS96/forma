import { describe, expect, it } from 'vitest';
import { zonedDayStart } from '@/shared/lib/planner/calendar-date';
import {
  analyticsIsBalanced,
  applyProvisionalExtra,
  calculateTimeAnalytics,
  provisionalExtraMs,
  type AnalyticsSourceEntry,
} from '@/shared/lib/time-tracking/analytics';
import { comparisonRange, resolveAnalyticsPeriod } from '@/shared/lib/time-tracking/analytics-period';

const HOUR = 60 * 60 * 1000;

function entry(partial: Partial<AnalyticsSourceEntry> & Pick<AnalyticsSourceEntry, 'id' | 'startedAt' | 'endedAt'>): AnalyticsSourceEntry {
  return {
    lifeAreaId: 'work',
    lifeAreaKey: 'WORK',
    lifeAreaColor: '#5188D5',
    lifeAreaIcon: 'briefcase',
    lifeAreaTitle: '',
    lifeAreaTitleOverridden: false,
    lifeAreaArchived: false,
    projectId: null,
    projectTitle: '',
    projectFolderTitle: null,
    taskId: null,
    weekLocalTaskId: null,
    taskTitle: '',
    ...partial,
  };
}

function report(
  entries: AnalyticsSourceEntry[],
  dateFrom: string,
  dateTo: string,
  options?: {
    previous?: AnalyticsSourceEntry[];
    timeZone?: string;
    now?: Date;
    granularity?: 'day' | 'week' | 'month';
    preset?: 'today' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'last7' | 'custom';
  }
) {
  const preset = options?.preset ?? 'custom';
  return calculateTimeAnalytics({
    entries,
    previousEntries: options?.previous ?? [],
    dateFrom,
    dateTo,
    comparison: comparisonRange(preset, dateFrom, dateTo),
    timeZone: options?.timeZone ?? 'UTC',
    now: options?.now ?? new Date('2026-06-01T00:00:00.000Z'),
    granularity: options?.granularity ?? 'day',
  });
}

describe('time analytics totals', () => {
  it('counts a completed entry and keeps every grouping equal to the total', () => {
    const result = report(
      [entry({ id: 'a', startedAt: new Date('2026-05-04T08:00:00.000Z'), endedAt: new Date('2026-05-04T10:30:00.000Z') })],
      '2026-05-04',
      '2026-05-10'
    );
    expect(result.totals.totalMs).toBe(2.5 * HOUR);
    expect(result.totals.completedMs).toBe(2.5 * HOUR);
    expect(result.totals.activeMs).toBe(0);
    expect(result.totals.entryCount).toBe(1);
    expect(result.totals.daysWithTime).toBe(1);
    expect(result.totals.calendarDays).toBe(7);
    expect(result.totals.totalMs / result.totals.calendarDays).toBeCloseTo((2.5 * HOUR) / 7);
    expect(analyticsIsBalanced(result)).toBe(true);
  });

  it('splits several life areas and keeps shares against tracked time only', () => {
    const result = report(
      [
        entry({ id: 'work', startedAt: new Date('2026-05-04T08:00:00.000Z'), endedAt: new Date('2026-05-04T18:00:00.000Z'), lifeAreaId: 'work' }),
        entry({ id: 'learn', startedAt: new Date('2026-05-05T08:00:00.000Z'), endedAt: new Date('2026-05-05T12:00:00.000Z'), lifeAreaId: 'learn', lifeAreaKey: 'LEARNING' }),
        entry({ id: 'sport', startedAt: new Date('2026-05-06T08:00:00.000Z'), endedAt: new Date('2026-05-06T10:00:00.000Z'), lifeAreaId: 'sport', lifeAreaKey: 'SPORT' }),
        entry({ id: 'family', startedAt: new Date('2026-05-07T08:00:00.000Z'), endedAt: new Date('2026-05-07T11:00:00.000Z'), lifeAreaId: 'family', lifeAreaKey: 'FAMILY' }),
        entry({ id: 'rest', startedAt: new Date('2026-05-08T08:00:00.000Z'), endedAt: new Date('2026-05-08T09:00:00.000Z'), lifeAreaId: 'rest', lifeAreaKey: 'REST' }),
      ],
      '2026-05-04',
      '2026-05-10'
    );
    expect(result.totals.totalMs).toBe(20 * HOUR);
    expect(result.areas.map((area) => [area.lifeAreaId, area.share])).toEqual([
      ['work', 50],
      ['learn', 20],
      ['family', 15],
      ['sport', 10],
      ['rest', 5],
    ]);
    expect(result.totals.daysWithTime).toBe(5);
    expect(analyticsIsBalanced(result)).toBe(true);
  });

  it('keeps same-named projects apart and groups missing projects and tasks', () => {
    const result = report(
      [
        entry({
          id: 'p1',
          projectId: 'pacific',
          projectTitle: 'Shared',
          projectFolderTitle: 'Client',
          taskId: 'task-1',
          taskTitle: 'Screen',
          startedAt: new Date('2026-05-04T08:00:00.000Z'),
          endedAt: new Date('2026-05-04T10:00:00.000Z'),
        }),
        entry({
          id: 'p2',
          projectId: 'other',
          projectTitle: 'Shared',
          taskId: null,
          taskTitle: '',
          startedAt: new Date('2026-05-04T10:00:00.000Z'),
          endedAt: new Date('2026-05-04T11:00:00.000Z'),
        }),
        entry({
          id: 'loose',
          projectId: null,
          projectTitle: '',
          startedAt: new Date('2026-05-04T11:00:00.000Z'),
          endedAt: new Date('2026-05-04T12:00:00.000Z'),
        }),
        entry({
          id: 'deleted-project',
          projectId: null,
          projectTitle: 'Gone',
          taskId: null,
          taskTitle: 'Old task',
          startedAt: new Date('2026-05-04T12:00:00.000Z'),
          endedAt: new Date('2026-05-04T13:00:00.000Z'),
        }),
      ],
      '2026-05-04',
      '2026-05-04'
    );
    const byKey = Object.fromEntries(result.projects.map((project) => [project.key, project]));
    expect(result.projects.map((project) => project.key)).toEqual(['id:pacific', 'id:other', 'none', 'snapshot:Gone']);
    expect(byKey['id:pacific']?.folderTitle).toBe('Client');
    expect(byKey['id:pacific']?.tasks[0]?.key).toBe('task:task-1');
    expect(byKey['id:other']?.tasks[0]?.key).toBe('none');
    expect(byKey.none?.tasks[0]?.key).toBe('none');
    expect(byKey['snapshot:Gone']?.tasks[0]?.title).toBe('Old task');
    expect(analyticsIsBalanced(result)).toBe(true);
  });

  it('keeps an archived life area in the historical breakdown', () => {
    const result = report(
      [
        entry({
          id: 'old',
          lifeAreaArchived: true,
          lifeAreaTitle: 'Former',
          lifeAreaTitleOverridden: true,
          startedAt: new Date('2026-05-04T08:00:00.000Z'),
          endedAt: new Date('2026-05-04T09:00:00.000Z'),
        }),
      ],
      '2026-05-04',
      '2026-05-04'
    );
    expect(result.areas[0]).toMatchObject({ archived: true, title: 'Former', ms: HOUR });
  });

  it('splits a midnight crossing across calendar days and a week boundary', () => {
    const night = entry({
      id: 'night',
      startedAt: new Date('2026-05-03T23:00:00.000Z'),
      endedAt: new Date('2026-05-04T01:00:00.000Z'),
    });
    const result = report([night], '2026-04-27', '2026-05-10', { granularity: 'week' });
    expect(result.totals.totalMs).toBe(2 * HOUR);
    expect(result.buckets.map((bucket) => [bucket.key, bucket.totalMs])).toEqual([
      ['2026-04-27', HOUR],
      ['2026-05-04', HOUR],
    ]);
    const days = report([night], '2026-05-03', '2026-05-04');
    expect(days.buckets.map((bucket) => bucket.totalMs)).toEqual([HOUR, HOUR]);
    expect(analyticsIsBalanced(result)).toBe(true);
    expect(analyticsIsBalanced(days)).toBe(true);
  });

  it('splits a month boundary and ignores time outside the selected range', () => {
    const crossing = entry({
      id: 'month',
      startedAt: new Date('2026-01-31T22:00:00.000Z'),
      endedAt: new Date('2026-02-01T03:00:00.000Z'),
    });
    const months = report([crossing], '2026-01-01', '2026-02-28', { granularity: 'month' });
    expect(months.buckets.map((bucket) => [bucket.key, bucket.totalMs])).toEqual([
      ['2026-01', 2 * HOUR],
      ['2026-02', 3 * HOUR],
    ]);
    const clipped = report([crossing], '2026-02-01', '2026-02-01');
    expect(clipped.totals.totalMs).toBe(3 * HOUR);
    expect(analyticsIsBalanced(months)).toBe(true);
  });

  it('uses the real length of a DST day instead of 24 hours', () => {
    const zone = 'America/New_York';
    const springStart = zonedDayStart('2026-03-08', zone);
    const springEnd = zonedDayStart('2026-03-09', zone);
    const fallStart = zonedDayStart('2026-11-01', zone);
    const fallEnd = zonedDayStart('2026-11-02', zone);
    expect(springEnd.getTime() - springStart.getTime()).toBe(23 * HOUR);
    expect(fallEnd.getTime() - fallStart.getTime()).toBe(25 * HOUR);

    const spring = report(
      [entry({ id: 'spring', startedAt: springStart, endedAt: springEnd })],
      '2026-03-08',
      '2026-03-08',
      { timeZone: zone, now: springEnd }
    );
    const fall = report(
      [entry({ id: 'fall', startedAt: fallStart, endedAt: fallEnd })],
      '2026-11-01',
      '2026-11-01',
      { timeZone: zone, now: fallEnd }
    );
    expect(spring.totals.totalMs).toBe(23 * HOUR);
    expect(fall.totals.totalMs).toBe(25 * HOUR);
    expect(spring.buckets).toHaveLength(1);
    expect(fall.buckets[0]?.totalMs).toBe(25 * HOUR);
  });

  it('counts a running timer only up to now and marks the result provisional', () => {
    const now = new Date('2026-05-04T10:30:00.000Z');
    const result = report(
      [
        entry({
          id: 'live',
          startedAt: new Date('2026-05-04T10:00:00.000Z'),
          endedAt: null,
          projectId: 'pacific',
          projectTitle: 'Pacific',
          taskId: 'task-1',
          taskTitle: 'Build',
        }),
      ],
      '2026-05-04',
      '2026-05-04',
      { now }
    );
    expect(result.totals.activeMs).toBe(0.5 * HOUR);
    expect(result.totals.completedMs).toBe(0);
    expect(result.activeTimer).toMatchObject({ entryId: 'live', overlapMs: 0.5 * HOUR, projectKey: 'id:pacific', taskKey: 'task:task-1' });
    expect(analyticsIsBalanced(result)).toBe(true);
  });

  it('does not count time after now or a duplicate id', () => {
    const now = new Date('2026-05-04T09:00:00.000Z');
    const row = entry({
      id: 'future',
      startedAt: new Date('2026-05-04T08:00:00.000Z'),
      endedAt: new Date('2026-05-04T12:00:00.000Z'),
    });
    const result = report([row, row], '2026-05-04', '2026-05-04', { now });
    expect(result.totals.totalMs).toBe(HOUR);
    expect(result.totals.entryCount).toBe(1);
  });

  it('returns a balanced empty period that still lists the calendar days', () => {
    const result = report([], '2026-05-04', '2026-05-10');
    expect(result.totals.totalMs).toBe(0);
    expect(result.totals.entryCount).toBe(0);
    expect(result.totals.daysWithTime).toBe(0);
    expect(result.buckets).toHaveLength(7);
    expect(result.buckets.every((bucket) => bucket.totalMs === 0)).toBe(true);
    expect(result.comparison.previousEmpty).toBe(true);
    expect(result.comparison.total.percent).toBeNull();
    expect(analyticsIsBalanced(result)).toBe(true);
  });

  it('keeps the same total when the chart is grouped by week or month', () => {
    const rows = [
      entry({ id: 'a', startedAt: new Date('2026-01-02T08:00:00.000Z'), endedAt: new Date('2026-01-02T10:00:00.000Z') }),
      entry({ id: 'b', startedAt: new Date('2026-02-02T08:00:00.000Z'), endedAt: new Date('2026-02-02T09:00:00.000Z') }),
    ];
    const day = report(rows, '2026-01-01', '2026-03-31', { granularity: 'day' });
    const week = report(rows, '2026-01-01', '2026-03-31', { granularity: 'week' });
    const month = report(rows, '2026-01-01', '2026-03-31', { granularity: 'month' });
    expect(day.totals.totalMs).toBe(week.totals.totalMs);
    expect(week.totals.totalMs).toBe(month.totals.totalMs);
    expect(month.buckets.map((bucket) => bucket.key)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(analyticsIsBalanced(day)).toBe(true);
    expect(analyticsIsBalanced(week)).toBe(true);
    expect(analyticsIsBalanced(month)).toBe(true);
  });

  it('leaves the percent undefined when the previous period has no time', () => {
    const result = report(
      [entry({ id: 'a', startedAt: new Date('2026-05-04T08:00:00.000Z'), endedAt: new Date('2026-05-04T09:00:00.000Z') })],
      '2026-05-04',
      '2026-05-04',
      { preset: 'today' }
    );
    expect(result.comparison.previousEmpty).toBe(true);
    expect(result.comparison.total.percent).toBeNull();
    expect(result.comparison.total.delta).toBe(HOUR);
    expect(Number.isFinite(result.comparison.total.percent ?? 0)).toBe(true);
  });

  it('compares an equal previous range when that range has time', () => {
    const current = entry({ id: 'now', startedAt: new Date('2026-05-04T08:00:00.000Z'), endedAt: new Date('2026-05-04T10:00:00.000Z') });
    const earlier = entry({ id: 'then', startedAt: new Date('2026-05-03T08:00:00.000Z'), endedAt: new Date('2026-05-03T09:00:00.000Z') });
    const result = report([current], '2026-05-04', '2026-05-04', { previous: [earlier], preset: 'today' });
    expect(result.comparisonPeriod).toMatchObject({ dateFrom: '2026-05-03', dateTo: '2026-05-03', lengthsDiffer: false });
    expect(result.comparison.total).toMatchObject({ current: 2 * HOUR, previous: HOUR, delta: HOUR, percent: 100 });
    expect(result.comparison.previousEmpty).toBe(false);
  });

  it('extends a running timer locally without leaving the selected period', () => {
    const serverNow = new Date('2026-05-04T10:00:00.000Z');
    const base = report(
      [entry({ id: 'live', startedAt: new Date('2026-05-04T09:00:00.000Z'), endedAt: null })],
      '2026-05-04',
      '2026-05-04',
      { now: serverNow }
    );
    const extra = provisionalExtraMs({
      active: base.activeTimer,
      currentEntryId: 'live',
      serverNowMs: serverNow.getTime(),
      clientNowMs: serverNow.getTime() + 15 * 60 * 1000,
      periodStartMs: Date.parse(base.period.start),
      periodEndMs: Date.parse(base.period.end),
    });
    expect(extra).toBe(15 * 60 * 1000);
    const live = applyProvisionalExtra(base, extra);
    expect(live.totals.totalMs).toBe(75 * 60 * 1000);
    expect(analyticsIsBalanced(live)).toBe(true);
    expect(provisionalExtraMs({
      active: base.activeTimer,
      currentEntryId: 'other',
      serverNowMs: serverNow.getTime(),
      clientNowMs: serverNow.getTime() + 60_000,
      periodStartMs: Date.parse(base.period.start),
      periodEndMs: Date.parse(base.period.end),
    })).toBe(0);
  });

  it('does not produce a negative duration when the interval is reversed', () => {
    const result = report(
      [entry({ id: 'bad', startedAt: new Date('2026-05-04T10:00:00.000Z'), endedAt: new Date('2026-05-04T09:00:00.000Z') })],
      '2026-05-04',
      '2026-05-04'
    );
    expect(result.totals.totalMs).toBe(0);
    expect(analyticsIsBalanced(result)).toBe(true);
  });
});

describe('analytics period comparison', () => {
  it('aligns an unfinished week with the same weekdays of the previous week', () => {
    const period = resolveAnalyticsPeriod('thisWeek', '2026-05-06');
    expect(period).toEqual({ dateFrom: '2026-05-04', dateTo: '2026-05-06' });
    expect(comparisonRange('thisWeek', period.dateFrom, period.dateTo)).toMatchObject({
      dateFrom: '2026-04-27',
      dateTo: '2026-04-29',
      calendarDays: 3,
      lengthsDiffer: false,
    });
  });

  it('compares a finished week with the previous finished week', () => {
    const period = resolveAnalyticsPeriod('lastWeek', '2026-05-11');
    expect(period).toEqual({ dateFrom: '2026-05-04', dateTo: '2026-05-10' });
    expect(comparisonRange('lastWeek', period.dateFrom, period.dateTo).dateFrom).toBe('2026-04-27');
  });

  it('clips an unfinished month to the previous month and shows a shorter February', () => {
    const open = resolveAnalyticsPeriod('thisMonth', '2026-03-15');
    expect(comparisonRange('thisMonth', open.dateFrom, open.dateTo)).toMatchObject({
      dateFrom: '2026-02-01',
      dateTo: '2026-02-15',
      lengthsDiffer: false,
    });
    const almost = resolveAnalyticsPeriod('thisMonth', '2026-03-30');
    const clipped = comparisonRange('thisMonth', almost.dateFrom, almost.dateTo);
    expect(clipped.dateTo).toBe('2026-02-28');
    expect(clipped.lengthsDiffer).toBe(true);
    expect(clipped.calendarDays).toBe(28);
    expect(clipped.currentCalendarDays).toBe(30);
  });

  it('compares whole months of different lengths', () => {
    const march = resolveAnalyticsPeriod('thisMonth', '2026-03-31');
    expect(comparisonRange('thisMonth', march.dateFrom, march.dateTo)).toMatchObject({
      dateFrom: '2026-02-01',
      dateTo: '2026-02-28',
      lengthsDiffer: true,
    });
    const last = resolveAnalyticsPeriod('lastMonth', '2026-04-10');
    expect(last).toEqual({ dateFrom: '2026-03-01', dateTo: '2026-03-31' });
    expect(comparisonRange('lastMonth', last.dateFrom, last.dateTo)).toMatchObject({
      dateFrom: '2026-02-01',
      dateTo: '2026-02-28',
      lengthsDiffer: true,
    });
  });

  it('uses the immediately preceding range for rolling and custom periods', () => {
    expect(resolveAnalyticsPeriod('today', '2026-05-06')).toEqual({ dateFrom: '2026-05-06', dateTo: '2026-05-06' });
    expect(comparisonRange('today', '2026-05-06', '2026-05-06').dateFrom).toBe('2026-05-05');
    expect(resolveAnalyticsPeriod('last7', '2026-05-10')).toEqual({ dateFrom: '2026-05-04', dateTo: '2026-05-10' });
    expect(comparisonRange('last7', '2026-05-04', '2026-05-10')).toMatchObject({
      dateFrom: '2026-04-27',
      dateTo: '2026-05-03',
      lengthsDiffer: false,
    });
    expect(comparisonRange('custom', '2026-05-10', '2026-05-12')).toMatchObject({
      dateFrom: '2026-05-07',
      dateTo: '2026-05-09',
      calendarDays: 3,
    });
  });

  it('rejects a custom range longer than 366 calendar days', () => {
    expect(() => resolveAnalyticsPeriod('custom', '2026-05-06', { dateFrom: '2025-01-01', dateTo: '2026-01-02' })).toThrow('INVALID_RANGE');
    expect(resolveAnalyticsPeriod('custom', '2026-05-06', { dateFrom: '2025-01-01', dateTo: '2026-01-01' })).toEqual({
      dateFrom: '2025-01-01',
      dateTo: '2026-01-01',
    });
  });
});
