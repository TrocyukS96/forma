import { formatZonedInput, resolveZonedDateTime } from '@/shared/lib/planner/calendar-date';

export function recentInterval(now: Date, zone: string) {
  const end = formatZonedInput(now, zone)!;
  const previous = formatZonedInput(new Date(now.getTime() - 30 * 60_000), zone)!;
  // Keep the default interval on today's local calendar day, even just after midnight.
  const startTime = previous.date === end.date && previous.time < end.time ? previous.time : '00:00';
  return { start: { date: end.date, time: startTime }, end };
}

export function resolveEntryTime(date: string, time: string, zone: string, original?: string | null) {
  // A title-only edit must not round away seconds, or change the offset of a repeated DST hour.
  if (original) {
    const instant = new Date(original);
    const wall = formatZonedInput(instant, zone);
    if (wall?.date === date && wall.time === time) return { status: 'ok' as const, instant };
  }
  return resolveZonedDateTime(date, time, zone);
}
