const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isRealIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function isValidTimeZone(timeZone: string): boolean {
  const value = timeZone.trim();
  if (!value) return false;

  try {
    Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function requireTimeZone(timeZone: string): string {
  const value = timeZone.trim();
  if (!isValidTimeZone(value)) throw new Error('INVALID_TIME_ZONE');
  return value;
}

export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && isValidTimeZone(zone)) return zone;
  } catch {
    // A runtime without locale data cannot resolve a zone.
  }

  return 'UTC';
}

export function addCalendarDays(isoDate: string, days: number): string {
  if (!isRealIsoDate(isoDate) || !Number.isInteger(days)) throw new Error('INVALID_RANGE');

  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const nextYear = utc.getUTCFullYear();
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(utc.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function calendarDaysBetween(fromIso: string, toIso: string): number {
  if (!isRealIsoDate(fromIso) || !isRealIsoDate(toIso)) throw new Error('INVALID_RANGE');

  const [fromYear, fromMonth, fromDay] = fromIso.split('-').map(Number);
  const [toYear, toMonth, toDay] = toIso.split('-').map(Number);
  const diff = Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay);
  return Math.round(diff / 86_400_000);
}

export function mondayOfCalendarWeek(isoDate: string): string {
  if (!isRealIsoDate(isoDate)) throw new Error('INVALID_RANGE');

  const [year, month, day] = isoDate.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const diffToMonday = weekday === 0 ? -6 : 1 - weekday;
  return addCalendarDays(isoDate, diffToMonday);
}

function zonedParts(instant: Date, timeZone: string): { year: string; month: string; day: string } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';

  let year = read('year');
  let month = read('month');
  let day = read('day');
  const hour = Number(read('hour'));

  if (hour === 24) {
    const shifted = addCalendarDays(`${year}-${month}-${day}`, 1);
    [year, month, day] = shifted.split('-');
  }

  return { year, month, day };
}

export function calendarDateOfInstant(instant: Date, timeZone: string): string | null {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime()) || !isValidTimeZone(timeZone)) return null;

  try {
    const parts = zonedParts(instant, timeZone);
    const iso = `${parts.year}-${parts.month}-${parts.day}`;
    return isRealIsoDate(iso) ? iso : null;
  } catch {
    return null;
  }
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(instant: Date, timeZone: string): WallClock {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  let year = Number(read('year'));
  let month = Number(read('month'));
  let day = Number(read('day'));
  let hour = Number(read('hour'));

  if (hour === 24) {
    const shifted = addCalendarDays(`${read('year')}-${read('month')}-${read('day')}`, 1);
    [year, month, day] = shifted.split('-').map(Number);
    hour = 0;
  }

  return {
    year,
    month,
    day,
    hour,
    minute: Number(read('minute')),
    second: Number(read('second')),
  };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const wall = wallClock(instant, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - instant.getTime();
}

export function zonedDayStart(isoDate: string, timeZone: string): Date {
  if (!isRealIsoDate(isoDate)) throw new Error('INVALID_RANGE');
  const zone = requireTimeZone(timeZone);
  const [year, month, day] = isoDate.split('-').map(Number);
  const wallUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  let utc = wallUtc;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const next = wallUtc - zoneOffsetMs(new Date(utc), zone);
    if (next === utc) break;
    utc = next;
  }

  const result = new Date(utc);
  const wall = wallClock(result, zone);
  if (calendarDateOfInstant(result, zone) !== isoDate || wall.hour !== 0 || wall.minute !== 0 || wall.second !== 0) {
    throw new Error('INVALID_RANGE');
  }

  return result;
}

export type ZonedDateTimeResolution =
  | { status: 'ok'; instant: Date }
  | { status: 'invalid' }
  | { status: 'ambiguous'; options: Date[] }
  | { status: 'nonexistent' };

/**
 * Converts a wall-clock date and time in `timeZone` to an absolute instant.
 * A DST gap has no instant. A repeated hour has two, and the caller must choose.
 */
export function resolveZonedDateTime(isoDate: string, time: string, timeZone: string): ZonedDateTimeResolution {
  if (!isRealIsoDate(isoDate)) return { status: 'invalid' };

  let zone: string;
  try {
    zone = requireTimeZone(timeZone);
  } catch {
    return { status: 'invalid' };
  }

  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(time.trim());
  if (!match) return { status: 'invalid' };

  const [year, month, day] = isoDate.split('-').map(Number);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? '0');
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  const matchesWall = (instant: Date) => {
    const wall = wallClock(instant, zone);
    return (
      wall.year === year &&
      wall.month === month &&
      wall.day === day &&
      wall.hour === hour &&
      wall.minute === minute &&
      wall.second === second
    );
  };

  const found = new Map<number, Date>();
  for (let hourOffset = -16; hourOffset <= 16; hourOffset += 1) {
    const probe = new Date(wallUtc - hourOffset * 3_600_000);
    const offset = zoneOffsetMs(probe, zone);
    const instant = new Date(wallUtc - offset);
    if (matchesWall(instant)) found.set(instant.getTime(), instant);
  }

  const options = [...found.values()].sort((left, right) => left.getTime() - right.getTime());
  if (options.length === 1) return { status: 'ok', instant: options[0] };
  if (options.length > 1) return { status: 'ambiguous', options };
  return { status: 'nonexistent' };
}

export function formatZonedInput(instant: Date, timeZone: string): { date: string; time: string } | null {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime()) || !isValidTimeZone(timeZone)) return null;

  try {
    const wall = wallClock(instant, requireTimeZone(timeZone));
    const date = `${wall.year}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
    const time = `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`;
    return isRealIsoDate(date) ? { date, time } : null;
  } catch {
    return null;
  }
}

/** One millisecond before the next calendar midnight in `timeZone`. */
export function zonedDayEnd(isoDate: string, timeZone: string): Date {
  const nextMidnight = zonedDayStart(addCalendarDays(isoDate, 1), timeZone);
  const end = new Date(nextMidnight.getTime() - 1);
  if (calendarDateOfInstant(end, timeZone) !== isoDate) throw new Error('INVALID_RANGE');
  return end;
}
