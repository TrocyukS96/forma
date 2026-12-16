import { addCalendarDays, zonedDayStart } from '@/shared/lib/planner/calendar-date';

export const LONG_TIMER_MS = 12 * 60 * 60 * 1000;

export interface IntervalEntry {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  lifeAreaId: string | null;
  lifeAreaKey: string | null;
  lifeAreaColor: string | null;
}

export interface LifeAreaTotal {
  lifeAreaId: string | null;
  key: string | null;
  color: string | null;
  ms: number;
}

export interface DailyTimeSummary {
  totalMs: number;
  completedMs: number;
  activeMs: number;
  byLifeArea: LifeAreaTotal[];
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
  let completedMs = 0;
  let activeMs = 0;

  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);

    const end = entry.endedAt ?? now;
    const ms = overlapMs(entry.startedAt, end, range.start, range.end);
    if (ms <= 0) continue;

    if (entry.endedAt) completedMs += ms;
    else activeMs += ms;

    const key = entry.lifeAreaId ?? entry.lifeAreaKey ?? 'none';
    const current = areas.get(key) ?? {
      lifeAreaId: entry.lifeAreaId,
      key: entry.lifeAreaKey,
      color: entry.lifeAreaColor,
      ms: 0,
    };
    current.ms += ms;
    areas.set(key, current);
  }

  return {
    totalMs: completedMs + activeMs,
    completedMs,
    activeMs,
    byLifeArea: [...areas.values()].sort((left, right) => right.ms - left.ms),
  };
}
