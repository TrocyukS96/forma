import { addCalendarDays, calendarDaysBetween, isRealIsoDate, mondayOfCalendarWeek } from '@/shared/lib/planner/calendar-date';

/** Inclusive length of the longest history request: 366 calendar days. */
export const MAX_HISTORY_SPAN_DAYS = 365;

export type HistoryPreset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'custom';

export function historyRangeForPreset(
  preset: Exclude<HistoryPreset, 'custom'>,
  today: string
): { dateFrom: string; dateTo: string } {
  if (!isRealIsoDate(today)) throw new Error('INVALID_RANGE');
  if (preset === 'today') return { dateFrom: today, dateTo: today };
  if (preset === 'yesterday') {
    const yesterday = addCalendarDays(today, -1);
    return { dateFrom: yesterday, dateTo: yesterday };
  }
  if (preset === 'thisWeek') return { dateFrom: mondayOfCalendarWeek(today), dateTo: today };
  if (preset === 'lastWeek') {
    const start = addCalendarDays(mondayOfCalendarWeek(today), -7);
    return { dateFrom: start, dateTo: addCalendarDays(start, 6) };
  }
  return { dateFrom: `${today.slice(0, 8)}01`, dateTo: today };
}

export function assertHistorySpan(dateFrom: string, dateTo: string): number {
  const span = calendarDaysBetween(dateFrom, dateTo);
  if (span < 0 || span > MAX_HISTORY_SPAN_DAYS) throw new Error('INVALID_RANGE');
  return span;
}
