import {
  addCalendarDays,
  browserTimeZone,
  calendarDateOfInstant,
  isRealIsoDate,
  mondayOfCalendarWeek,
  requireTimeZone,
  zonedDayEnd,
  zonedDayStart,
} from '@/shared/lib/planner/calendar-date';

export interface WeekRangeColumn {
  id?: string;
  kind?: string;
  title?: string;
  archivedAt?: string | null;
  isHidden?: boolean;
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface WeekRange {
  dateFrom: Date;
  dateTo: Date;
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatWeekTitle(from: Date, to: Date): string {
  const start = `${pad(from.getDate())}.${pad(from.getMonth() + 1)}`;
  const end = `${pad(to.getDate())}.${pad(to.getMonth() + 1)}.${to.getFullYear()}`;
  if (from.getFullYear() === to.getFullYear()) {
    return `${start}–${end}`;
  }
  return `${start}.${from.getFullYear()}–${end}`;
}

export function formatWeekTitleFromCalendar(fromIso: string, toIso: string): string {
  if (!isRealIsoDate(fromIso) || !isRealIsoDate(toIso)) throw new Error('INVALID_RANGE');
  const [fromYear, fromMonth, fromDay] = fromIso.split('-');
  const [toYear, toMonth, toDay] = toIso.split('-');
  const start = `${fromDay}.${fromMonth}`;
  const end = `${toDay}.${toMonth}.${toYear}`;
  if (fromYear === toYear) return `${start}–${end}`;
  return `${start}.${fromYear}–${end}`;
}

export function formatColumnDate(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export function rangesOverlap(aFrom: Date, aTo: Date, bFrom: Date, bTo: Date): boolean {
  return aFrom.getTime() <= bTo.getTime() && bFrom.getTime() <= aTo.getTime();
}

const WEEK_SEARCH_LIMIT = 520;

export interface WeekRangeClock {
  now?: Date;
  timeZone?: string;
  today?: string;
}

function columnCalendarRange(
  column: WeekRangeColumn,
  timeZone: string
): { from: string; to: string } | null {
  if (column.kind !== 'week' || !column.dateFrom || !column.dateTo) return null;
  const from = calendarDateOfInstant(new Date(column.dateFrom), timeZone);
  const to = calendarDateOfInstant(new Date(column.dateTo), timeZone);
  if (!from || !to) return null;
  return from <= to ? { from, to } : { from: to, to: from };
}

function calendarRangesOverlap(leftFrom: string, leftTo: string, rightFrom: string, rightTo: string): boolean {
  return leftFrom <= rightTo && rightFrom <= leftTo;
}

export function findOverlappingWeek<T extends WeekRangeColumn>(
  columns: T[],
  from: Date,
  to: Date,
  ignoreId?: string,
  timeZone?: string
): T | undefined {
  const zone = timeZone ? requireTimeZone(timeZone) : browserTimeZone();
  const fromKey = calendarDateOfInstant(from, zone);
  const toKey = calendarDateOfInstant(to, zone);
  if (!fromKey || !toKey) return undefined;

  return columns.find((column) => {
    if (ignoreId && column.id === ignoreId) return false;
    const range = columnCalendarRange(column, zone);
    if (!range) return false;
    return calendarRangesOverlap(fromKey, toKey, range.from, range.to);
  });
}

export function computeNextWeekRange(
  columns: WeekRangeColumn[],
  nowOrClock: Date | WeekRangeClock = new Date()
): WeekRange {
  const clock: WeekRangeClock = nowOrClock instanceof Date ? { now: nowOrClock } : nowOrClock;
  const now = clock.now ?? new Date();
  const timeZone = clock.timeZone ? requireTimeZone(clock.timeZone) : browserTimeZone();
  const today =
    clock.today && isRealIsoDate(clock.today) ? clock.today : calendarDateOfInstant(now, timeZone);
  if (!today) throw new Error('INVALID_RANGE');

  let candidate = mondayOfCalendarWeek(today);
  let guard = 0;
  while (guard < WEEK_SEARCH_LIMIT && weekRangeOccupied(columns, candidate, timeZone)) {
    candidate = addCalendarDays(candidate, 7);
    guard += 1;
  }
  if (weekRangeOccupied(columns, candidate, timeZone)) throw new Error('WEEK_RANGE_EXHAUSTED');

  const weekEnd = addCalendarDays(candidate, 6);
  return {
    dateFrom: zonedDayStart(candidate, timeZone),
    dateTo: zonedDayEnd(weekEnd, timeZone),
  };
}

function weekRangeOccupied(columns: WeekRangeColumn[], monday: string, timeZone: string): boolean {
  const sunday = addCalendarDays(monday, 6);
  return columns.some((column) => {
    const range = columnCalendarRange(column, timeZone);
    return range ? calendarRangesOverlap(monday, sunday, range.from, range.to) : false;
  });
}

export function isPastWeekColumn(column: WeekRangeColumn, now = new Date()): boolean {
  if (column.kind !== 'week' || !column.dateTo) return false;
  return new Date(column.dateTo).getTime() < startOfLocalDay(now).getTime();
}

export function toDateInputValue(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateInputToIso(value: string, boundary: 'start' | 'end'): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date =
    boundary === 'end'
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date.toISOString();
}

export function resolveTaskColumnId(
  task: { columnId?: string | null; type?: string | null },
  columns: Array<{ id: string; legacyKey?: string | null }>
): string {
  if (task.columnId && columns.some((column) => column.id === task.columnId)) {
    return task.columnId;
  }
  const legacy = columns.find((column) => column.legacyKey && column.legacyKey === task.type);
  return legacy?.id ?? task.type ?? 'backlog';
}

export function mergeReorderedVisibleColumns(
  sortedIds: string[],
  visibleIds: string[],
  reorderedVisible: string[]
): string[] {
  const visible = new Set(visibleIds);
  const queue = [...reorderedVisible];
  const result: string[] = [];

  for (const id of sortedIds) {
    if (!visible.has(id)) {
      result.push(id);
      continue;
    }
    const next = queue.shift();
    if (next) result.push(next);
  }

  for (const id of queue) {
    if (!result.includes(id)) result.push(id);
  }

  return result;
}
