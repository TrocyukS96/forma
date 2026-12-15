'use client';

import type { CalendarCell, TimelinePoint, AnalyticsDayState } from '@/shared/lib/planner/planning-analytics-rules';
import { cn } from '@/shared/lib/utils';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function formatCalendarDate(iso: string, locale: string, withWeekday = false): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    weekday: withWeekday ? 'short' : undefined,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatCount(value: number | null, locale: string): string {
  if (value === null) return '—';
  return new Intl.NumberFormat(locale).format(value);
}

export function efficiencyTone(percentage: number | null): 'low' | 'mid' | 'high' | 'complete' | 'empty' {
  if (percentage === null) return 'empty';
  if (percentage >= 90) return 'complete';
  if (percentage >= 70) return 'high';
  if (percentage >= 40) return 'mid';
  return 'low';
}

const TONE_CLASS = {
  low: 'bg-rose-800/70 text-rose-50 dark:bg-rose-300/75 dark:text-rose-950',
  mid: 'bg-amber-600/85 text-amber-950 dark:bg-amber-300/80 dark:text-amber-950',
  high: 'bg-emerald-800/75 text-emerald-50 dark:bg-emerald-300/75 dark:text-emerald-950',
  complete: 'bg-emerald-700 text-white dark:bg-emerald-300 dark:text-emerald-950',
  empty: 'bg-muted text-muted-foreground',
} as const;

function stateLabel(state: AnalyticsDayState, t: ReturnType<typeof useTranslations<'tasks'>>): string {
  if (state === 'with_tasks' || state === 'partial') return t('analytics.charts.withTasks');
  if (state === 'no_tasks') return t('analytics.charts.noTasks');
  if (state === 'untracked') return t('analytics.charts.untracked');
  if (state === 'conflict') return t('analytics.charts.conflict');
  if (state === 'today') return t('analytics.charts.today');
  if (state === 'future') return t('analytics.charts.future');
  if (state === 'outside') return t('analytics.charts.outside');
  return t('analytics.charts.missing');
}

function PointTooltip({ point, locale }: { point: TimelinePoint; locale: string }) {
  const t = useTranslations('tasks');
  const range = point.from === point.to
    ? formatCalendarDate(point.from, locale, true)
    : `${formatCalendarDate(point.from, locale)} – ${formatCalendarDate(point.to, locale)}`;
  return (
    <div className="space-y-0.5 text-xs">
      <p className="font-medium">{range}</p>
      <p>{t('analytics.charts.planned')}: {formatCount(point.plannedCount, locale)}</p>
      <p>{t('analytics.charts.completed')}: {formatCount(point.completedCount, locale)}</p>
      <p>{t('analytics.charts.incomplete')}: {formatCount(point.incompleteCount, locale)}</p>
      <p>{t('analytics.charts.percentage')}: {point.completionPercentage === null ? t('analytics.noCalculation') : `${point.completionPercentage}%`}</p>
      <p>{t('analytics.charts.coverage', { history: point.historyDayCount, slots: point.slotCount })}</p>
      <p>{stateLabel(point.state, t)}{point.preliminary ? ` · ${t('analytics.charts.preliminary')}` : ''}</p>
    </div>
  );
}

export function TrendChart({ points }: { points: TimelinePoint[] }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const [active, setActive] = useState<number | null>(null);
  const drawable = points.some((point) => point.completionPercentage !== null || point.state === 'no_tasks' || point.state === 'missing' || point.state === 'today');
  if (!drawable || points.every((point) => point.series === 'gap' && point.completionPercentage === null && point.state !== 'no_tasks' && point.state !== 'missing' && point.state !== 'today')) {
    return <p className="text-sm text-muted-foreground">{t('analytics.charts.empty')}</p>;
  }

  const width = 640;
  const height = 220;
  const pad = { left: 32, right: 8, top: 12, bottom: 24 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const xAt = (index: number) => pad.left + (points.length <= 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth);
  const yAt = (value: number) => pad.top + innerHeight - (value / 100) * innerHeight;
  const segments: string[] = [];
  let segment = '';
  points.forEach((point, index) => {
    if (point.series === 'confirmed' && point.completionPercentage !== null) {
      segment += `${segment ? 'L' : 'M'}${xAt(index)},${yAt(point.completionPercentage)}`;
    } else if (segment) {
      segments.push(segment);
      segment = '';
    }
  });
  if (segment) segments.push(segment);
  const activePoint = active === null ? null : points[active];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('analytics.charts.trend')} className="h-56 w-full">
        {[0, 50, 100].map((value) => (
          <g key={value}>
            <line x1={pad.left} x2={width - pad.right} y1={yAt(value)} y2={yAt(value)} className="stroke-border" strokeWidth="1" />
            <text x={0} y={yAt(value) + 4} className="fill-muted-foreground text-[11px]">{value}</text>
          </g>
        ))}
        {segments.map((path) => (
          <path key={path} d={path} fill="none" className="stroke-emerald-700 dark:stroke-emerald-300" strokeWidth="2" />
        ))}
        {points.map((point, index) => {
          const confirmed = point.series === 'confirmed' && point.completionPercentage !== null;
          const preliminary = point.series === 'preliminary' && point.completionPercentage !== null;
          const cx = xAt(index);
          const cy = confirmed || preliminary ? yAt(point.completionPercentage ?? 0) : pad.top + innerHeight + 8;
          const missing = point.plannedCount === null;
          return (
            <g key={`${point.from}-${point.to}`} onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}>
              {confirmed ? <circle cx={cx} cy={cy} r="4" className="fill-emerald-700 dark:fill-emerald-300" /> : null}
              {preliminary ? <circle cx={cx} cy={cy} r="4" className="fill-background stroke-primary" strokeWidth="2" /> : null}
              {point.state === 'no_tasks' ? <circle cx={cx} cy={pad.top + innerHeight} r="3" className="fill-muted-foreground/50" /> : null}
              {missing && point.state !== 'future' && point.state !== 'no_tasks' ? (
                <rect x={cx - 3} y={pad.top + innerHeight + 4} width="6" height="6" className="fill-none stroke-muted-foreground" strokeDasharray="2 1" />
              ) : null}
              <circle cx={cx} cy={confirmed || preliminary ? cy : pad.top + innerHeight} r="10" className="fill-transparent" tabIndex={0} role="button" aria-label={formatCalendarDate(point.from, locale)}>
                <title>{`${formatCalendarDate(point.from, locale)} ${point.completionPercentage ?? '—'}`}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      {activePoint ? (
        <div className="mt-2 rounded-md border border-border bg-popover p-2 text-popover-foreground">
          <PointTooltip point={activePoint} locale={locale} />
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">{t('analytics.charts.hint')}</p>
      )}
    </div>
  );
}

export function VolumeChart({ points }: { points: TimelinePoint[] }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const [active, setActive] = useState<number | null>(null);
  if (points.length === 0 || points.every((point) => point.plannedCount === null && point.state !== 'no_tasks')) {
    return <p className="text-sm text-muted-foreground">{t('analytics.charts.empty')}</p>;
  }
  const width = 640;
  const height = 220;
  const pad = { left: 28, right: 8, top: 12, bottom: 24 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const max = Math.max(1, ...points.map((point) => point.plannedCount ?? 0));
  const slot = innerWidth / points.length;
  const yAt = (value: number) => pad.top + innerHeight - (value / max) * innerHeight;
  const activePoint = active === null ? null : points[active];

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-muted-foreground/40" />{t('analytics.charts.planned')}</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-emerald-700 dark:bg-emerald-300" />{t('analytics.charts.completed')}</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm border border-dashed border-muted-foreground" />{t('analytics.charts.missing')}</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('analytics.charts.volume')} className="h-56 w-full">
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerHeight} y2={pad.top + innerHeight} className="stroke-border" />
        {points.map((point, index) => {
          const x = pad.left + index * slot;
          const barWidth = Math.max(2, slot * 0.28);
          const missing = point.plannedCount === null;
          return (
            <g key={`${point.from}-${index}`} onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)}>
              {missing ? (
                <line x1={x + slot / 2} x2={x + slot / 2} y1={pad.top} y2={pad.top + innerHeight} className="stroke-muted-foreground/50" strokeDasharray="3 3" />
              ) : (
                <>
                  <rect x={x + slot / 2 - barWidth - 1} y={yAt(point.plannedCount ?? 0)} width={barWidth} height={Math.max(0, pad.top + innerHeight - yAt(point.plannedCount ?? 0))} className={cn('fill-muted-foreground/40', point.preliminary && 'opacity-60')} />
                  <rect x={x + slot / 2 + 1} y={yAt(point.completedCount ?? 0)} width={barWidth} height={Math.max(0, pad.top + innerHeight - yAt(point.completedCount ?? 0))} className={cn('fill-emerald-700 dark:fill-emerald-300', point.preliminary && 'opacity-60')} />
                </>
              )}
              <rect x={x} y={pad.top} width={slot} height={innerHeight} className="fill-transparent" />
            </g>
          );
        })}
      </svg>
      {activePoint ? (
        <div className="rounded-md border border-border bg-popover p-2 text-popover-foreground">
          <PointTooltip point={activePoint} locale={locale} />
        </div>
      ) : null}
    </div>
  );
}

export function MeterRow({ label, value, max, detail, marker }: { label: string; value: number; max: number; detail: string; marker?: string | null }) {
  const width = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}{marker ? <span className="ml-2 text-xs text-muted-foreground">{marker}</span> : null}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">{detail}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
        <div className="h-full rounded-full bg-primary/80" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function cellMark(cell: CalendarCell): string {
  if (!cell.inRange || cell.state === 'future' || cell.state === 'outside') return '';
  if (cell.state === 'conflict') return '!';
  if (cell.state === 'missing' || cell.state === 'untracked') return '–';
  if (cell.state === 'no_tasks') return '·';
  if (cell.completionPercentage === null) return '·';
  return String(cell.completionPercentage);
}

function cellClass(cell: CalendarCell): string {
  if (!cell.inRange && cell.state !== 'future') return 'bg-transparent text-muted-foreground/40';
  if (cell.state === 'future') return 'bg-muted/40 text-muted-foreground';
  if (cell.state === 'missing' || cell.state === 'untracked') return 'border border-dashed border-muted-foreground/50 bg-transparent text-muted-foreground';
  if (cell.state === 'conflict') return 'bg-orange-700/25 text-orange-950 dark:bg-orange-300/30 dark:text-orange-50';
  if (cell.state === 'no_tasks') return TONE_CLASS.empty;
  if (cell.state === 'today' && cell.completionPercentage === null) return 'bg-background text-foreground ring-2 ring-primary';
  return TONE_CLASS[efficiencyTone(cell.completionPercentage)];
}

function CellButton({ cell, onOpen }: { cell: CalendarCell; onOpen: (cell: CalendarCell) => void }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const day = Number(cell.date.slice(8));
  const label = [
    formatCalendarDate(cell.date, locale, true),
    stateLabel(cell.state, t),
    cell.plannedCount === null ? null : t('analytics.charts.planned') + ' ' + cell.plannedCount,
    cell.completedCount === null ? null : t('analytics.charts.completed') + ' ' + cell.completedCount,
    cell.completionPercentage === null ? null : `${cell.completionPercentage}%`,
    cell.hasComment ? t('analytics.calendar.comment') : null,
  ].filter(Boolean).join(', ');
  const interactive = Boolean(cell.reviewId);
  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={() => interactive && onOpen(cell)}
      aria-label={label}
      title={label}
      className={cn(
        'flex aspect-square w-full flex-col items-center justify-center rounded-md text-[10px] leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
        cellClass(cell),
        cell.preliminary && cell.inRange && 'ring-2 ring-primary'
      )}
    >
      <span className="tabular-nums">{day}</span>
      <span className="mt-0.5 tabular-nums">{cellMark(cell)}</span>
    </button>
  );
}

export function AnalyticsCalendar({
  mode,
  months,
  heatmap,
  onOpen,
}: {
  mode: 'months' | 'heatmap';
  months: Array<{ month: string; weeks: Array<Array<CalendarCell | null>> }>;
  heatmap: Array<Array<CalendarCell | null>>;
  onOpen: (cell: CalendarCell) => void;
}) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const grids = mode === 'months'
    ? months.map((month) => ({ title: formatCalendarDate(`${month.month}-01`, locale), weeks: month.weeks }))
    : [{ title: t('analytics.calendar.heatmap'), weeks: heatmap }];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
        <span className={cn('rounded px-1.5 py-0.5', TONE_CLASS.low)}>{t('analytics.calendar.legendLow')}</span>
        <span className={cn('rounded px-1.5 py-0.5', TONE_CLASS.mid)}>{t('analytics.calendar.legendMid')}</span>
        <span className={cn('rounded px-1.5 py-0.5', TONE_CLASS.high)}>{t('analytics.calendar.legendHigh')}</span>
        <span className={cn('rounded px-1.5 py-0.5', TONE_CLASS.complete)}>{t('analytics.calendar.legendComplete')}</span>
        <span className={cn('rounded px-1.5 py-0.5', TONE_CLASS.empty)}>{t('analytics.calendar.legendEmpty')}</span>
        <span className="rounded border border-dashed border-muted-foreground/50 px-1.5 py-0.5">{t('analytics.calendar.legendMissing')}</span>
        <span className="rounded px-1.5 py-0.5 ring-2 ring-primary">{t('analytics.calendar.legendToday')}</span>
      </div>
      <div className={cn('grid gap-4', mode === 'months' && months.length > 1 && 'lg:grid-cols-2')}>
        {grids.map((grid) => (
          <div key={grid.title} className="min-w-0 overflow-x-auto">
            <p className="mb-2 text-sm font-medium capitalize">{grid.title}</p>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
              {WEEKDAY_KEYS.map((key) => <span key={key}>{t(`weekdays.${key}`)}</span>)}
            </div>
            <div className="mt-1 space-y-1">
              {grid.weeks.map((week, weekIndex) => (
                <div key={`${grid.title}-${weekIndex}`} className="grid grid-cols-7 gap-1">
                  {week.map((cell, dayIndex) => (
                    cell ? <CellButton key={cell.date} cell={cell} onOpen={onOpen} /> : <span key={`empty-${weekIndex}-${dayIndex}`} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function formatAnalyticsDate(iso: string, locale: string): string {
  return formatCalendarDate(iso, locale, true);
}
