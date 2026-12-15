import { describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  calendarDateOfInstant,
  mondayOfCalendarWeek,
  zonedDayEnd,
  zonedDayStart,
} from './calendar-date';

describe('calendar dates', () => {
  it('adds calendar days across months, years, and a leap day', () => {
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addCalendarDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addCalendarDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addCalendarDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addCalendarDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addCalendarDays('2026-11-01', 1)).toBe('2026-11-02');
  });

  it('starts a week on Monday, including Sunday and a year boundary', () => {
    expect(mondayOfCalendarWeek('2026-12-07')).toBe('2026-12-07');
    expect(mondayOfCalendarWeek('2026-12-08')).toBe('2026-12-07');
    expect(mondayOfCalendarWeek('2026-12-13')).toBe('2026-12-07');
    expect(mondayOfCalendarWeek('2026-12-14')).toBe('2026-12-14');
    expect(mondayOfCalendarWeek('2027-01-03')).toBe('2026-12-28');
    expect(mondayOfCalendarWeek('2024-02-29')).toBe('2024-02-26');
  });

  it('resolves the same instant to different calendar dates across time zones', () => {
    const instant = new Date('2026-12-14T02:00:00.000Z');
    expect(calendarDateOfInstant(instant, 'America/Los_Angeles')).toBe('2026-12-13');
    expect(calendarDateOfInstant(instant, 'UTC')).toBe('2026-12-14');
    expect(calendarDateOfInstant(instant, 'Pacific/Auckland')).toBe('2026-12-14');
  });

  it('keeps midnight and end of day on the requested calendar date across DST', () => {
    for (const [zone, iso, startUtc] of [
      ['Europe/Berlin', '2026-03-29', '2026-03-28T23:00:00.000Z'],
      ['Europe/Berlin', '2026-10-25', '2026-10-24T22:00:00.000Z'],
      ['Pacific/Kiritimati', '2026-11-23', '2026-11-22T10:00:00.000Z'],
      ['Pacific/Pago_Pago', '2026-11-23', '2026-11-23T11:00:00.000Z'],
      ['America/New_York', '2026-03-08', '2026-03-08T05:00:00.000Z'],
      ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z'],
    ] as const) {
      const start = zonedDayStart(iso, zone);
      const end = zonedDayEnd(iso, zone);
      expect(start.toISOString()).toBe(startUtc);
      expect(calendarDateOfInstant(start, zone)).toBe(iso);
      expect(calendarDateOfInstant(end, zone)).toBe(iso);
      expect(end.getTime()).toBeGreaterThan(start.getTime());
    }
  });

  it('places Sunday midnight immediately before Monday in the user zone', () => {
    const monday = zonedDayStart('2026-12-07', 'America/New_York');
    expect(calendarDateOfInstant(new Date(monday.getTime() - 1), 'America/New_York')).toBe('2026-12-06');
    expect(calendarDateOfInstant(monday, 'America/New_York')).toBe('2026-12-07');
  });
});
