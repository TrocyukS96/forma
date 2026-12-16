import { describe, expect, it } from 'vitest';
import { resolveZonedDateTime } from '@/shared/lib/planner/calendar-date';
import { assertCompletedInterval, parseCompletedInterval, rangesOverlap } from '@/shared/lib/time-tracking/time-interval';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

const now = new Date('2026-12-16T18:00:00.000Z');

describe('completed intervals', () => {
  it('accepts a positive range and ignores a client duration', () => {
    const interval = parseCompletedInterval(
      {
        timeZone: 'UTC',
        startedAt: '2026-12-16T09:00:00.000Z',
        endedAt: '2026-12-16T11:30:00.000Z',
        durationSeconds: 1,
      },
      now
    );
    expect(interval.endedAt.getTime() - interval.startedAt.getTime()).toBe(150 * 60 * 1000);
  });

  it('rejects a zero or negative interval and an end in the future', () => {
    expect(() =>
      assertCompletedInterval(new Date('2026-12-16T09:00:00.000Z'), new Date('2026-12-16T09:00:00.000Z'), now)
    ).toThrowError(new TimeTrackingRuleError('INVALID_INTERVAL'));
    expect(() =>
      assertCompletedInterval(new Date('2026-12-16T10:00:00.000Z'), new Date('2026-12-16T09:00:00.000Z'), now)
    ).toThrowError(new TimeTrackingRuleError('INVALID_INTERVAL'));
    expect(() =>
      parseCompletedInterval(
        { timeZone: 'UTC', startedAt: '2026-12-16T09:00:00.000Z', endedAt: '2026-12-16T19:00:00.000Z' },
        now
      )
    ).toThrowError(new TimeTrackingRuleError('ENDED_IN_FUTURE'));
  });

  it('builds an end from a duration instead of placing the block at an arbitrary hour', () => {
    const interval = parseCompletedInterval(
      {
        timeZone: 'UTC',
        startDate: '2026-12-16',
        startTime: '09:00',
        durationHours: 2,
        durationMinutes: 30,
      },
      now
    );
    expect(interval.startedAt.toISOString()).toBe('2026-12-16T09:00:00.000Z');
    expect(interval.endedAt.toISOString()).toBe('2026-12-16T11:30:00.000Z');
  });

  it('keeps an absolute duration when the same instants are read in another time zone', () => {
    const utc = parseCompletedInterval(
      { timeZone: 'UTC', startedAt: '2026-12-16T06:00:00.000Z', endedAt: '2026-12-16T08:00:00.000Z' },
      now
    );
    const moscow = parseCompletedInterval(
      {
        timeZone: 'Europe/Moscow',
        startDate: '2026-12-16',
        startTime: '09:00',
        endDate: '2026-12-16',
        endTime: '11:00',
      },
      now
    );
    expect(moscow.startedAt.toISOString()).toBe(utc.startedAt.toISOString());
    expect(moscow.endedAt.getTime() - moscow.startedAt.getTime()).toBe(2 * 60 * 60 * 1000);
  });

  it('crosses midnight and distinguishes DST gaps from repeated hours', () => {
    const overnight = parseCompletedInterval(
      {
        timeZone: 'UTC',
        startDate: '2026-12-16',
        startTime: '23:00',
        endDate: '2026-12-17',
        endTime: '01:00',
      },
      new Date('2026-12-17T12:00:00.000Z')
    );
    expect(overnight.endedAt.getTime() - overnight.startedAt.getTime()).toBe(2 * 60 * 60 * 1000);

    expect(resolveZonedDateTime('2026-03-08', '02:30', 'America/New_York').status).toBe('nonexistent');
    const repeated = resolveZonedDateTime('2026-11-01', '01:30', 'America/New_York');
    expect(repeated.status).toBe('ambiguous');
    if (repeated.status === 'ambiguous') {
      expect(repeated.options[1].getTime() - repeated.options[0].getTime()).toBe(60 * 60 * 1000);
    }
    expect(() =>
      parseCompletedInterval(
        {
          timeZone: 'America/New_York',
          startDate: '2026-11-01',
          startTime: '01:30',
          endDate: '2026-11-01',
          endTime: '03:00',
        },
        new Date('2026-11-02T12:00:00.000Z')
      )
    ).toThrowError(new TimeTrackingRuleError('AMBIGUOUS_LOCAL_TIME'));
  });

  it('treats touching endpoints as separate and nested ranges as overlaps', () => {
    const start = new Date('2026-12-16T09:00:00.000Z');
    const noon = new Date('2026-12-16T12:00:00.000Z');
    const later = new Date('2026-12-16T13:00:00.000Z');
    expect(rangesOverlap(start, noon, noon, later)).toBe(false);
    expect(rangesOverlap(start, later, new Date('2026-12-16T10:00:00.000Z'), noon)).toBe(true);
    expect(rangesOverlap(start, noon, start, noon)).toBe(true);
  });
});
