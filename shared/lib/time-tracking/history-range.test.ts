import { describe, expect, it } from 'vitest';
import { calendarDaysBetween } from '@/shared/lib/planner/calendar-date';
import { calculateDailyTimeSummary, groupEntriesByLocalDay } from '@/shared/lib/time-tracking/time-entry-stats';
import { historyRangeForPreset, MAX_HISTORY_SPAN_DAYS } from '@/shared/lib/time-tracking/history-range';

describe('history ranges', () => {
  it('uses calendar weeks and the elapsed part of the current month', () => {
    expect(historyRangeForPreset('today', '2026-12-16')).toEqual({ dateFrom: '2026-12-16', dateTo: '2026-12-16' });
    expect(historyRangeForPreset('yesterday', '2026-12-16')).toEqual({ dateFrom: '2026-12-15', dateTo: '2026-12-15' });
    expect(historyRangeForPreset('thisWeek', '2026-12-16')).toEqual({ dateFrom: '2026-12-14', dateTo: '2026-12-16' });
    expect(historyRangeForPreset('lastWeek', '2026-12-16')).toEqual({ dateFrom: '2026-12-07', dateTo: '2026-12-13' });
    expect(historyRangeForPreset('thisMonth', '2026-12-16')).toEqual({ dateFrom: '2026-12-01', dateTo: '2026-12-16' });
    expect(MAX_HISTORY_SPAN_DAYS).toBe(365);
    expect(calendarDaysBetween('2024-01-01', '2024-12-31')).toBe(365);
  });

  it('averages across every calendar day and counts a midnight entry once', () => {
    const startedAt = new Date('2026-12-16T23:00:00.000Z');
    const endedAt = new Date('2026-12-17T01:00:00.000Z');
    const summary = calculateDailyTimeSummary(
      [
        {
          id: 'night',
          startedAt,
          endedAt,
          lifeAreaId: 'work',
          lifeAreaKey: 'WORK',
          lifeAreaColor: '#5188D5',
        },
      ],
      '2026-12-16',
      '2026-12-17',
      'UTC',
      endedAt
    );
    expect(summary.totalMs).toBe(2 * 60 * 60 * 1000);
    expect(summary.entryCount).toBe(1);
    expect(summary.calendarDays).toBe(2);
    expect(summary.daysWithTime).toBe(2);
    expect(summary.averagePerCalendarDayMs).toBe(60 * 60 * 1000);

    const groups = groupEntriesByLocalDay(
      [{ id: 'night', startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), title: 'Night' }],
      '2026-12-16',
      '2026-12-17',
      'UTC',
      endedAt
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]?.segments[0]?.entry.id).toBe('night');
    expect(groups[1]?.segments[0]?.entry.id).toBe('night');
    expect((groups[0]?.segments[0]?.segmentMs ?? 0) + (groups[1]?.segments[0]?.segmentMs ?? 0)).toBe(2 * 60 * 60 * 1000);
    expect(groups[0]?.segments[0]?.crossesMidnight).toBe(true);
  });
});
