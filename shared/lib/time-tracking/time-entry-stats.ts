import {
  addCalendarDays,
  calendarDateOfInstant,
  calendarDaysBetween,
  zonedDayStart,
} from '@/shared/lib/planner/calendar-date';

export const LONG_TIMER_MS = 12 * 60 * 60 * 1000;

export interface IntervalEntry {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  lifeAreaId: string | null;
  lifeAreaKey: string | null;
  lifeAreaColor: string | null;
  lifeAreaTitle?: string;
  lifeAreaTitleOverridden?: boolean;
}

export interface LifeAreaTotal {
  lifeAreaId: string | null;
  key: string | null;
  color: string | null;
  title: string;
  titleOverridden: boolean;
  ms: number;
}

export interface DailyTimeSummary {
  totalMs: number;
  completedMs: number;
  activeMs: number;
  byLifeArea: LifeAreaTotal[];
  /** Distinct entries that intersect the range. A midnight crossing is counted once. */
  entryCount: number;
  /** Every calendar day in the range, including days with no entries. */
  calendarDays: number;
  /** Calendar days that contain a positive tracked intersection. */
  daysWithTime: number;
  /** `totalMs / calendarDays`. This is not the average of days that contain entries. */
  averagePerCalendarDayMs: number;
}

/** Half-open overlap of [start, end) with [rangeStart, rangeEnd). */
export function overlapMs(start: Date, end: Date, rangeStart: Date, rangeEnd: Date): number {
  const from = Math.max(start.getTime(), rangeStart.getTime());
  const to = Math.min(end.getTime(), rangeEnd.getTime());
  return Math.max(0, to - from);
}

export function calculateDurationMs(startedAt: Date, endedAt: Date | null, now: Date): number {
  const end = endedAt ?? now;
  return Math.max(0, end.getTime() - startedAt.getTime());
}

export function durationSecondsFrom(startedAt: Date, endedAt: Date): number {
  return Math.floor(calculateDurationMs(startedAt, endedAt, endedAt) / 1000);
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

export function isLongRunningTimer(startedAt: Date, now: Date): boolean {
  return calculateDurationMs(startedAt, null, now) > LONG_TIMER_MS;
}

export function rangeBounds(dateFrom: string, dateTo: string, timeZone: string): { start: Date; end: Date } {
  return {
    start: zonedDayStart(dateFrom, timeZone),
    end: zonedDayStart(addCalendarDays(dateTo, 1), timeZone),
  };
}

export function calculateDailyTimeSummary(
  entries: IntervalEntry[],
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  now: Date
): DailyTimeSummary {
  const range = rangeBounds(dateFrom, dateTo, timeZone);
  const seen = new Set<string>();
  const areas = new Map<string, LifeAreaTotal>();
  const touchedDays = new Set<string>();
  let completedMs = 0;
  let activeMs = 0;
  let entryCount = 0;

  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);

    const end = entry.endedAt ?? now;
    const ms = overlapMs(entry.startedAt, end, range.start, range.end);
    if (ms <= 0) continue;

    entryCount += 1;
    if (entry.endedAt) completedMs += ms;
    else activeMs += ms;

    const key = entry.lifeAreaId ?? entry.lifeAreaKey ?? 'none';
    const current = areas.get(key) ?? {
      lifeAreaId: entry.lifeAreaId,
      key: entry.lifeAreaKey,
      color: entry.lifeAreaColor,
      title: entry.lifeAreaTitle ?? '',
      titleOverridden: entry.lifeAreaTitleOverridden ?? false,
      ms: 0,
    };
    current.ms += ms;
    if (!current.title && entry.lifeAreaTitle) current.title = entry.lifeAreaTitle;
    if (entry.lifeAreaTitleOverridden) current.titleOverridden = true;
    areas.set(key, current);
    markTouchedDays(entry.startedAt, end, dateFrom, dateTo, timeZone, range, touchedDays);
  }

  const calendarDays = Math.max(1, calendarDaysBetween(dateFrom, dateTo) + 1);
  const totalMs = completedMs + activeMs;

  return {
    totalMs,
    completedMs,
    activeMs,
    byLifeArea: [...areas.values()].sort((left, right) => right.ms - left.ms),
    entryCount,
    calendarDays,
    daysWithTime: touchedDays.size,
    averagePerCalendarDayMs: Math.round(totalMs / calendarDays),
  };
}

function markTouchedDays(
  startedAt: Date,
  endedAt: Date,
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  range: { start: Date; end: Date },
  touched: Set<string>
): void {
  const clippedStart = startedAt.getTime() < range.start.getTime() ? range.start : startedAt;
  const clippedEndMs = Math.min(endedAt.getTime(), range.end.getTime());
  if (clippedEndMs <= clippedStart.getTime()) return;
  const first = calendarDateOfInstant(clippedStart, timeZone) ?? dateFrom;
  const lastInstant = new Date(clippedEndMs - 1);
  const last = calendarDateOfInstant(lastInstant, timeZone) ?? dateTo;
  let cursor = first < dateFrom ? dateFrom : first;
  const endDay = last > dateTo ? dateTo : last;
  while (cursor <= endDay) {
    touched.add(cursor);
    if (cursor === endDay) break;
    cursor = addCalendarDays(cursor, 1);
  }
}

export interface DaySegment<T> {
  entry: T;
  segmentMs: number;
  clippedStart: Date;
  clippedEnd: Date;
  crossesMidnight: boolean;
}

export interface HistoryDayGroup<T> {
  date: string;
  totalMs: number;
  segments: DaySegment<T>[];
}

export function groupEntriesByLocalDay<T extends { id: string; startedAt: string; endedAt: string | null }>(
  entries: readonly T[],
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  now: Date
): HistoryDayGroup<T>[] {
  const groups: HistoryDayGroup<T>[] = [];
  let cursor = dateTo;
  while (cursor >= dateFrom) {
    const start = zonedDayStart(cursor, timeZone);
    const end = zonedDayStart(addCalendarDays(cursor, 1), timeZone);
    const segments: DaySegment<T>[] = [];
    for (const entry of entries) {
      const startedAt = new Date(entry.startedAt);
      const endedAt = entry.endedAt ? new Date(entry.endedAt) : now;
      const segmentMs = overlapMs(startedAt, endedAt, start, end);
      if (segmentMs <= 0) continue;
      const clippedStart = new Date(Math.max(startedAt.getTime(), start.getTime()));
      const clippedEnd = new Date(Math.min(endedAt.getTime(), end.getTime()));
      const startDay = calendarDateOfInstant(startedAt, timeZone);
      const endDay = calendarDateOfInstant(new Date(endedAt.getTime() - 1), timeZone);
      segments.push({
        entry,
        segmentMs,
        clippedStart,
        clippedEnd,
        crossesMidnight: Boolean(startDay && endDay && startDay !== endDay),
      });
    }
    if (segments.length > 0) {
      segments.sort((left, right) => right.entry.startedAt.localeCompare(left.entry.startedAt) || right.entry.id.localeCompare(left.entry.id));
      groups.push({
        date: cursor,
        totalMs: segments.reduce((sum, segment) => sum + segment.segmentMs, 0),
        segments,
      });
    }
    if (cursor === dateFrom) break;
    cursor = addCalendarDays(cursor, -1);
  }
  return groups;
}
