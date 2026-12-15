import { describe, expect, it } from 'vitest';
import { calendarDateOfInstant, zonedDayEnd, zonedDayStart } from './calendar-date';
import {
  computeNextWeekRange,
  dateInputToIso,
  findOverlappingWeek,
  formatWeekTitle,
  formatWeekTitleFromCalendar,
  isPastWeekColumn,
  mergeReorderedVisibleColumns,
  rangesOverlap,
  type WeekRange,
  type WeekRangeColumn,
} from './week-column-range';

const ZONE = 'UTC';
const TUESDAY = { now: new Date('2026-12-08T12:00:00.000Z'), timeZone: ZONE, today: '2026-12-08' };

function week(
  id: string,
  from: string,
  to: string,
  extra: Partial<WeekRangeColumn> = {},
  timeZone = ZONE
): WeekRangeColumn {
  return {
    id,
    kind: 'week',
    dateFrom: zonedDayStart(from, timeZone).toISOString(),
    dateTo: zonedDayEnd(to, timeZone).toISOString(),
    ...extra,
  };
}

function expectWeek(range: WeekRange, from: string, to: string, timeZone = ZONE) {
  expect(calendarDateOfInstant(range.dateFrom, timeZone)).toBe(from);
  expect(calendarDateOfInstant(range.dateTo, timeZone)).toBe(to);
}

describe('week column ranges', () => {
  it('formats a Monday–Sunday title', () => {
    expect(formatWeekTitle(new Date(2026, 10, 23), new Date(2026, 10, 29))).toBe('23.11–29.11.2026');
    expect(formatWeekTitleFromCalendar('2026-12-07', '2026-12-13')).toBe('07.12–13.12.2026');
    expect(formatWeekTitleFromCalendar('2026-12-28', '2027-01-03')).toBe('28.12.2026–03.01.2027');
  });

  it('creates the current week when no week columns exist', () => {
    expectWeek(computeNextWeekRange([], TUESDAY), '2026-12-07', '2026-12-13');
  });

  it('creates the current week when only an older week exists', () => {
    expectWeek(
      computeNextWeekRange([week('past', '2026-11-30', '2026-12-06')], TUESDAY),
      '2026-12-07',
      '2026-12-13'
    );
  });

  it('creates the following week when the current week exists', () => {
    const current = week('current', '2026-12-07', '2026-12-13');
    const next = computeNextWeekRange([current], TUESDAY);
    expectWeek(next, '2026-12-14', '2026-12-20');
    expect(findOverlappingWeek([current], next.dateFrom, next.dateTo, undefined, ZONE)).toBeUndefined();
  });

  it('creates the first missing week after the current and next weeks', () => {
    expectWeek(
      computeNextWeekRange(
        [week('next', '2026-12-14', '2026-12-20'), week('current', '2026-12-07', '2026-12-13')],
        TUESDAY
      ),
      '2026-12-21',
      '2026-12-27'
    );
  });

  it('creates the current week when only a future week exists', () => {
    expectWeek(
      computeNextWeekRange([week('future', '2026-12-14', '2026-12-20')], TUESDAY),
      '2026-12-07',
      '2026-12-13'
    );
  });

  it('fills a gap instead of continuing after the latest week', () => {
    expectWeek(
      computeNextWeekRange(
        [week('later', '2026-12-21', '2026-12-27'), week('current', '2026-12-07', '2026-12-13')],
        TUESDAY
      ),
      '2026-12-14',
      '2026-12-20'
    );
  });

  it('ignores older weeks when the current week is missing', () => {
    const columns = [
      week('january', '2026-01-05', '2026-01-11'),
      week('february', '2026-02-02', '2026-02-08'),
      week('march', '2026-03-02', '2026-03-08'),
      week('april', '2026-04-06', '2026-04-12'),
      week('may', '2026-05-04', '2026-05-10'),
      week('june', '2026-06-01', '2026-06-07'),
      week('july', '2026-07-06', '2026-07-12'),
      week('august', '2026-08-03', '2026-08-09'),
      week('september', '2026-09-07', '2026-09-13'),
      week('october', '2026-10-05', '2026-10-11'),
      week('november', '2026-11-30', '2026-12-06'),
    ];
    expectWeek(computeNextWeekRange(columns, TUESDAY), '2026-12-07', '2026-12-13');
  });

  it('ignores ordinary columns, including a title that looks like a date range', () => {
    expectWeek(
      computeNextWeekRange(
        [
          { id: 'backlog', kind: 'default', title: 'Бэклог' },
          { id: 'doing', kind: 'default', title: 'В работе' },
          { id: 'done', kind: 'default', title: 'Завершено' },
          {
            id: 'custom',
            kind: 'custom',
            title: '07.12–13.12.2026',
            dateFrom: zonedDayStart('2026-12-07', ZONE).toISOString(),
            dateTo: zonedDayEnd('2026-12-13', ZONE).toISOString(),
          },
        ],
        TUESDAY
      ),
      '2026-12-07',
      '2026-12-13'
    );
  });

  it('treats archived and hidden weeks as existing and ignores a deleted week', () => {
    const archived = week('archived', '2026-12-07', '2026-12-13', {
      archivedAt: '2026-12-08T00:00:00.000Z',
    });
    const hidden = week('hidden', '2026-12-07', '2026-12-13', { isHidden: true });
    expectWeek(computeNextWeekRange([archived], TUESDAY), '2026-12-14', '2026-12-20');
    expectWeek(computeNextWeekRange([hidden], TUESDAY), '2026-12-14', '2026-12-20');
    expectWeek(computeNextWeekRange([], TUESDAY), '2026-12-07', '2026-12-13');
    expect(findOverlappingWeek([archived], archived.dateFrom ? new Date(archived.dateFrom) : new Date(), archived.dateTo ? new Date(archived.dateTo) : new Date(), undefined, ZONE)?.id).toBe(
      'archived'
    );
  });

  it('does not depend on the order of existing weeks', () => {
    const columns = [
      week('gap', '2026-12-21', '2026-12-27'),
      week('current', '2026-12-07', '2026-12-13'),
      week('past', '2026-11-02', '2026-11-08'),
    ];
    const forward = computeNextWeekRange(columns, TUESDAY);
    const backward = computeNextWeekRange([...columns].reverse(), TUESDAY);
    expect(forward.dateFrom.toISOString()).toBe(backward.dateFrom.toISOString());
    expect(forward.dateTo.toISOString()).toBe(backward.dateTo.toISOString());
    expectWeek(forward, '2026-12-14', '2026-12-20');
  });

  it('starts on the current Monday for Monday, Sunday, and the midnight boundary', () => {
    expectWeek(
      computeNextWeekRange([], { timeZone: 'America/New_York', today: '2026-12-07' }),
      '2026-12-07',
      '2026-12-13',
      'America/New_York'
    );
    expectWeek(
      computeNextWeekRange([], { timeZone: 'America/New_York', today: '2026-12-13' }),
      '2026-12-07',
      '2026-12-13',
      'America/New_York'
    );

    const beforeMonday = new Date(zonedDayStart('2026-12-07', 'America/New_York').getTime() - 1);
    const monday = zonedDayStart('2026-12-07', 'America/New_York');
    expectWeek(
      computeNextWeekRange([], { now: beforeMonday, timeZone: 'America/New_York' }),
      '2026-11-30',
      '2026-12-06',
      'America/New_York'
    );
    expectWeek(
      computeNextWeekRange([], { now: monday, timeZone: 'America/New_York' }),
      '2026-12-07',
      '2026-12-13',
      'America/New_York'
    );
  });

  it('crosses month, year, and leap-day boundaries without skipping a calendar day', () => {
    expectWeek(
      computeNextWeekRange([], { timeZone: ZONE, today: '2026-11-30' }),
      '2026-11-30',
      '2026-12-06'
    );
    expectWeek(
      computeNextWeekRange([week('year', '2026-12-28', '2027-01-03')], { timeZone: ZONE, today: '2026-12-31' }),
      '2027-01-04',
      '2027-01-10'
    );
    expectWeek(
      computeNextWeekRange([], { timeZone: ZONE, today: '2024-02-29' }),
      '2024-02-26',
      '2024-03-03'
    );
  });

  it('uses the user calendar date when it differs from another time zone', () => {
    const instant = new Date('2026-12-14T02:00:00.000Z');
    expectWeek(
      computeNextWeekRange([], { now: instant, timeZone: 'America/Los_Angeles' }),
      '2026-12-07',
      '2026-12-13',
      'America/Los_Angeles'
    );
    expectWeek(
      computeNextWeekRange([], { now: instant, timeZone: 'Pacific/Auckland' }),
      '2026-12-14',
      '2026-12-20',
      'Pacific/Auckland'
    );
  });

  it('keeps the same week across daylight-saving transitions', () => {
    expectWeek(
      computeNextWeekRange([], { now: new Date('2026-03-08T07:00:00.000Z'), timeZone: 'America/New_York' }),
      '2026-03-02',
      '2026-03-08',
      'America/New_York'
    );
    expectWeek(
      computeNextWeekRange([], { now: new Date('2026-11-01T06:30:00.000Z'), timeZone: 'America/New_York' }),
      '2026-10-26',
      '2026-11-01',
      'America/New_York'
    );
  });

  it('detects overlapping ranges, including archived weeks', () => {
    const from = zonedDayStart('2026-12-07', ZONE);
    const to = zonedDayEnd('2026-12-13', ZONE);
    const columns = [week('archived', '2026-12-07', '2026-12-13', { archivedAt: '2026-12-01T00:00:00.000Z' })];
    expect(rangesOverlap(from, to, from, to)).toBe(true);
    expect(findOverlappingWeek(columns, from, to, undefined, ZONE)?.id).toBe('archived');
    expect(findOverlappingWeek(columns, from, to, 'archived', ZONE)).toBeUndefined();
  });

  it('treats a week that ended before today as past', () => {
    expect(
      isPastWeekColumn(
        { kind: 'week', dateTo: new Date(2026, 10, 15, 23, 59, 59, 999).toISOString() },
        new Date(2026, 10, 21)
      )
    ).toBe(true);
    expect(
      isPastWeekColumn(
        { kind: 'week', dateTo: new Date(2026, 10, 22, 23, 59, 59, 999).toISOString() },
        new Date(2026, 10, 21)
      )
    ).toBe(false);
  });

  it('keeps hidden columns in place while reordering visible ones', () => {
    expect(mergeReorderedVisibleColumns(
      ['backlog', 'hidden', 'a', 'b'],
      ['backlog', 'a', 'b'],
      ['backlog', 'b', 'a']
    )).toEqual(['backlog', 'hidden', 'b', 'a']);
  });

  it('parses a local date input without shifting the calendar day', () => {
    const iso = dateInputToIso('2026-11-23', 'start');
    expect(iso).toBeTruthy();
    const date = new Date(iso as string);
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(10);
    expect(date.getDate()).toBe(23);
    expect(date.getHours()).toBe(0);
  });
});
