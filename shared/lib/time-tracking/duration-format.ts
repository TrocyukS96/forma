export function formatCalendarLabel(iso: string, locale: string, withYear = false): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' as const } : {}),
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function areaSwatch(color: string | null): string {
  return color && /^#[\da-fA-F]{6}$/.test(color) ? color : '#9299A4';
}

/** Display rounding only. Callers keep the original millisecond totals. */
export function formatAnalyticsDuration(ms: number, locale: string): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalMinutes = Math.floor(safe / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const russian = locale.toLowerCase().startsWith('ru');

  if (hours === 0) return russian ? `${minutes} мин.` : `${minutes} min`;
  if (minutes === 0) return russian ? `${hours} ч` : `${hours} h`;
  return russian ? `${hours} ч ${minutes} мин.` : `${hours} h ${minutes} min`;
}

export function formatSignedDuration(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms === 0) return formatAnalyticsDuration(0, locale);
  const sign = ms > 0 ? '+' : '−';
  return `${sign}${formatAnalyticsDuration(Math.abs(ms), locale)}`;
}

export function formatShare(percent: number | null, locale: string): string {
  if (percent == null || !Number.isFinite(percent)) return '—';
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(percent)}%`;
}

export function formatSignedPercent(percent: number | null, locale: string): string | null {
  if (percent == null || !Number.isFinite(percent)) return null;
  const sign = percent > 0 ? '+' : '';
  return `${sign}${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(percent)}%`;
}

export function changePercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  const value = ((current - previous) / previous) * 100;
  return Number.isFinite(value) ? value : null;
}
