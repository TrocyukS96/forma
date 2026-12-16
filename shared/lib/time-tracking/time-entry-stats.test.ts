import { describe, expect, it } from 'vitest';
import { zonedDayStart } from '@/shared/lib/planner/calendar-date';
import {
  calculateDailyTimeSummary,
  calculateDurationMs,
  formatElapsed,
  overlapMs,
  type IntervalEntry,
} from '@/shared/lib/time-tracking/time-entry-stats';

function entry(partial: Partial<IntervalEntry> & Pick<IntervalEntry, 'id' | 'startedAt' | 'endedAt'>): IntervalEntry {
  return {
    lifeAreaId: 'work',
    lifeAreaKey: 'WORK',
    lifeAreaColor: '#5188D5',
    ...partial,
  };
}

describe('time entry intervals', () => {
  it('keeps a single-day entry inside that calendar day', () => {
    const startedAt = new Date('2026-05-02T08:00:00.000Z');
    const endedAt = new Date('2026-05-02T09:30:00.000Z');
    const summary = calculateDailyTimeSummary(
      [entry({ id: 'a', startedAt, endedAt })],
      '2026-05-02',
      '2026-05-02',
      'UTC',
      endedAt
    );
    expect(calculateDurationMs(startedAt, endedAt, endedAt)).toBe(90 * 60 * 1000);
    expect(summary.totalMs).toBe(90 * 60 * 1000);
    expect(summary.completedMs).toBe(summary.totalMs);
    expect(summary.activeMs).toBe(0);
  });

  it('splits one continuous entry across midnight without duplicating it', () => {
    const startedAt = new Date('2026-05-02T23:30:00.000Z');
    const endedAt = new Date('2026-05-03T00:30:00.000Z');
    const row = entry({ id: 'night', startedAt, endedAt });
    const first = calculateDailyTimeSummary([row], '2026-05-02', '2026-05-02', 'UTC', endedAt);
    const second = calculateDailyTimeSummary([row], '2026-05-03', '2026-05-03', 'UTC', endedAt);
    expect(calculateDurationMs(startedAt, endedAt, endedAt)).toBe(60 * 60 * 1000);
    expect(first.totalMs).toBe(30 * 60 * 1000);
    expect(second.totalMs).toBe(30 * 60 * 1000);
    expect(first.totalMs + second.totalMs).toBe(60 * 60 * 1000);
  });

  it('counts a multi-day entry only for the selected calendar day', () => {
    const startedAt = new Date('2026-05-01T22:00:00.000Z');
    const endedAt = new Date('2026-05-03T02:00:00.000Z');
    const summary = calculateDailyTimeSummary(
      [entry({ id: 'long', startedAt, endedAt })],
      '2026-05-02',
      '2026-05-02',
      'UTC',
      endedAt
    );
    expect(summary.totalMs).toBe(24 * 60 * 60 * 1000);
    expect(formatElapsed(calculateDurationMs(startedAt, endedAt, endedAt))).toBe('28:00:00');
  });

  it('includes an entry that started before the selected day and an active timer from yesterday', () => {
    const now = new Date('2026-05-03T01:00:00.000Z');
    const finished = entry({
      id: 'before',
      startedAt: new Date('2026-05-02T22:00:00.000Z'),
      endedAt: new Date('2026-05-03T00:15:00.000Z'),
      lifeAreaId: 'rest',
      lifeAreaKey: 'REST',
    });
    const active = entry({
      id: 'active',
      startedAt: new Date('2026-05-02T23:00:00.000Z'),
      endedAt: null,
      lifeAreaId: 'work',
      lifeAreaKey: 'WORK',
    });
    const summary = calculateDailyTimeSummary([finished, active, active], '2026-05-03', '2026-05-03', 'UTC', now);
    expect(summary.completedMs).toBe(15 * 60 * 1000);
    expect(summary.activeMs).toBe(60 * 60 * 1000);
    expect(summary.totalMs).toBe(summary.completedMs + summary.activeMs);
    expect(summary.byLifeArea).toHaveLength(2);
  });

  it('places the same instant on different calendar days for different time zones', () => {
    const startedAt = new Date('2026-12-08T22:30:00.000Z');
    const endedAt = new Date('2026-12-08T23:30:00.000Z');
    const row = entry({ id: 'zone', startedAt, endedAt });
    const utc = calculateDailyTimeSummary([row], '2026-12-08', '2026-12-08', 'UTC', endedAt);
    const auckland = calculateDailyTimeSummary([row], '2026-12-09', '2026-12-09', 'Pacific/Auckland', endedAt);
    const previousAuckland = calculateDailyTimeSummary([row], '2026-12-08', '2026-12-08', 'Pacific/Auckland', endedAt);
    expect(utc.totalMs).toBe(60 * 60 * 1000);
    expect(auckland.totalMs).toBe(60 * 60 * 1000);
    expect(previousAuckland.totalMs).toBe(0);
  });

  it('uses the real DST day length instead of a fixed 24 hours', () => {
    const zone = 'America/New_York';
    const springStart = zonedDayStart('2026-03-08', zone);
    const springNext = zonedDayStart('2026-03-09', zone);
    const fallStart = zonedDayStart('2026-11-01', zone);
    const fallNext = zonedDayStart('2026-11-02', zone);
    const spring = entry({ id: 'spring', startedAt: springStart, endedAt: springNext });
    const fall = entry({ id: 'fall', startedAt: fallStart, endedAt: fallNext });
    expect(calculateDailyTimeSummary([spring], '2026-03-08', '2026-03-08', zone, springNext).totalMs).toBe(
      springNext.getTime() - springStart.getTime()
    );
    expect(springNext.getTime() - springStart.getTime()).toBe(23 * 60 * 60 * 1000);
    expect(calculateDailyTimeSummary([fall], '2026-11-01', '2026-11-01', zone, fallNext).totalMs).toBe(
      fallNext.getTime() - fallStart.getTime()
    );
    expect(fallNext.getTime() - fallStart.getTime()).toBe(25 * 60 * 60 * 1000);
    expect(overlapMs(springStart, springNext, springStart, springNext)).toBe(23 * 60 * 60 * 1000);
  });

  it('does not invent a life area for time that was not tracked', () => {
    const summary = calculateDailyTimeSummary([], '2026-05-02', '2026-05-02', 'UTC', new Date('2026-05-02T12:00:00.000Z'));
    expect(summary.totalMs).toBe(0);
    expect(summary.byLifeArea).toEqual([]);
  });
});
