import {
  addCalendarDays,
  calendarDaysBetween,
  isRealIsoDate,
  mondayOfCalendarWeek,
} from '@/shared/lib/planner/calendar-date';
import { assertHistorySpan } from '@/shared/lib/time-tracking/history-range';

export const ANALYTICS_PRESETS = [
  'today',
  'yesterday',
  'thisWeek',
  'lastWeek',
  'thisMonth',
  'lastMonth',
  'last7',
  'last30',
  'last90',
  'custom',
] as const;

export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];
export type AnalyticsGranularity = 'day' | 'week' | 'month';

export interface AnalyticsDateRange {
  dateFrom: string;
  dateTo: string;
}

export interface ComparisonRange extends AnalyticsDateRange {
  calendarDays: number;
  currentCalendarDays: number;
  lengthsDiffer: boolean;
}

export function isAnalyticsPreset(value: string): value is AnalyticsPreset {
  return (ANALYTICS_PRESETS as readonly string[]).includes(value);
}

export function isAnalyticsGranularity(value: string): value is AnalyticsGranularity {
  return value === 'day' || value === 'week' || value === 'month';
}

/** Last calendar day of the month that contains `isoDate`. */
export function lastCalendarDayOfMonth(isoDate: string): string {
  if (!isRealIsoDate(isoDate)) throw new Error('INVALID_RANGE');
  const [year, month] = isoDate.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${isoDate.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

export function resolveAnalyticsPeriod(
  preset: AnalyticsPreset,
  today: string,
  custom?: AnalyticsDateRange
): AnalyticsDateRange {
  if (!isRealIsoDate(today)) throw new Error('INVALID_RANGE');

  if (preset === 'custom') {
    if (!custom || !isRealIsoDate(custom.dateFrom) || !isRealIsoDate(custom.dateTo)) throw new Error('INVALID_RANGE');
    assertHistorySpan(custom.dateFrom, custom.dateTo);
    return { dateFrom: custom.dateFrom, dateTo: custom.dateTo };
  }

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
  if (preset === 'thisMonth') return { dateFrom: `${today.slice(0, 8)}01`, dateTo: today };
  if (preset === 'lastMonth') {
    const previousLast = addCalendarDays(`${today.slice(0, 8)}01`, -1);
    return { dateFrom: `${previousLast.slice(0, 8)}01`, dateTo: previousLast };
  }
  if (preset === 'last7') return { dateFrom: addCalendarDays(today, -6), dateTo: today };
  if (preset === 'last30') return { dateFrom: addCalendarDays(today, -29), dateTo: today };
  if (preset === 'last90') return { dateFrom: addCalendarDays(today, -89), dateTo: today };
  throw new Error('INVALID_RANGE');
}

export function defaultGranularity(dateFrom: string, dateTo: string): AnalyticsGranularity {
  const days = calendarDaysBetween(dateFrom, dateTo) + 1;
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

/**
 * Comparable previous period.
 * An open week is aligned to the same weekdays of the previous week.
 * An open month uses the same elapsed dates of the previous month and never
 * crosses that month's last day. A finished month compares with the whole
 * previous month. Every other preset uses the immediately preceding range of
 * the same calendar length.
 */
export function comparisonRange(preset: AnalyticsPreset, dateFrom: string, dateTo: string): ComparisonRange {
  const currentCalendarDays = calendarDaysBetween(dateFrom, dateTo) + 1;

  if (preset === 'thisWeek' || preset === 'lastWeek') {
    return {
      dateFrom: addCalendarDays(dateFrom, -7),
      dateTo: addCalendarDays(dateTo, -7),
      calendarDays: currentCalendarDays,
      currentCalendarDays,
      lengthsDiffer: false,
    };
  }

  if (preset === 'thisMonth' || preset === 'lastMonth') {
    const monthStart = `${dateFrom.slice(0, 8)}01`;
    const previousLast = addCalendarDays(monthStart, -1);
    const previousStart = `${previousLast.slice(0, 8)}01`;
    const finished = preset === 'lastMonth' || dateTo === lastCalendarDayOfMonth(dateFrom);
    if (finished) {
      const calendarDays = calendarDaysBetween(previousStart, previousLast) + 1;
      return {
        dateFrom: previousStart,
        dateTo: previousLast,
        calendarDays,
        currentCalendarDays,
        lengthsDiffer: calendarDays !== currentCalendarDays,
      };
    }

    const elapsed = calendarDaysBetween(dateFrom, dateTo);
    const maxOffset = calendarDaysBetween(previousStart, previousLast);
    const offset = Math.min(elapsed, maxOffset);
    const dateToPrevious = addCalendarDays(previousStart, offset);
    const calendarDays = offset + 1;
    return {
      dateFrom: previousStart,
      dateTo: dateToPrevious,
      calendarDays,
      currentCalendarDays,
      lengthsDiffer: calendarDays !== currentCalendarDays,
    };
  }

  const dateToPrevious = addCalendarDays(dateFrom, -1);
  const dateFromPrevious = addCalendarDays(dateToPrevious, -(currentCalendarDays - 1));
  return {
    dateFrom: dateFromPrevious,
    dateTo: dateToPrevious,
    calendarDays: currentCalendarDays,
    currentCalendarDays,
    lengthsDiffer: false,
  };
}
