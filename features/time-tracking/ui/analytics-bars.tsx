'use client';

import type { AnalyticsArea, AnalyticsBucket } from '@/shared/lib/time-tracking/analytics';
import type { AnalyticsGranularity } from '@/shared/lib/time-tracking/analytics-period';
import { areaSwatch, formatAnalyticsDuration, formatCalendarLabel } from '@/shared/lib/time-tracking/duration-format';
import { cn } from '@/shared/lib/utils';
import { useState } from 'react';

function groupKey(lifeAreaId: string | null): string {
  return lifeAreaId ?? 'none';
}

export function AnalyticsBars({
  buckets,
  areas,
  hidden,
  locale,
  granularity,
  nameFor,
  onToggle,
  legendLabel,
  hideLabel,
  showLabel,
}: {
  buckets: AnalyticsBucket[];
  areas: AnalyticsArea[];
  hidden: ReadonlySet<string>;
  locale: string;
  granularity: AnalyticsGranularity;
  nameFor: (area: Pick<AnalyticsArea, 'lifeAreaId' | 'key' | 'title' | 'titleOverridden'>) => string;
  onToggle: (key: string) => void;
  legendLabel: string;
  hideLabel: (name: string) => string;
  showLabel: (name: string) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const legend = areas.filter((area) => area.ms > 0);
  const meta = new Map(legend.map((area) => [groupKey(area.lifeAreaId), area]));
  const visibleTotal = (bucket: AnalyticsBucket) =>
    bucket.areas.reduce((sum, area) => (hidden.has(groupKey(area.lifeAreaId)) ? sum : sum + area.ms), 0);
  const max = Math.max(1, ...buckets.map(visibleTotal));
  const width = Math.max(280, buckets.length * (buckets.length > 20 ? 16 : 28));
  const height = 168;
  const padBottom = 28;
  const innerHeight = height - padBottom - 8;
  const slot = width / Math.max(buckets.length, 1);
  const barWidth = Math.max(4, slot - 6);
  const labelStep = buckets.length <= 8 ? 1 : Math.ceil(buckets.length / 6);
  const selected = active == null ? null : buckets[active];

  return (
    <div className="min-w-0 space-y-3">
      <div className="overflow-x-auto">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={legendLabel}
          className="max-w-none"
        >
          {[0.5, 1].map((mark) => (
            <line
              key={mark}
              x1={0}
              x2={width}
              y1={8 + innerHeight * (1 - mark)}
              y2={8 + innerHeight * (1 - mark)}
              stroke="var(--border)"
              strokeDasharray="3 4"
            />
          ))}
          {buckets.map((bucket, index) => {
            const x = index * slot + (slot - barWidth) / 2;
            let cursor = 8 + innerHeight;
            const segments = bucket.areas.filter((area) => area.ms > 0 && !hidden.has(groupKey(area.lifeAreaId)));
            const total = segments.reduce((sum, area) => sum + area.ms, 0);
            const label = bucket.dateFrom === bucket.dateTo
              ? formatCalendarLabel(bucket.dateFrom, locale, granularity === 'month')
              : `${formatCalendarLabel(bucket.dateFrom, locale)}–${formatCalendarLabel(bucket.dateTo, locale)}`;
            return (
              <g
                key={bucket.key}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setActive(index)}
              >
                <rect x={index * slot} y={0} width={slot} height={height - padBottom} fill="transparent" />
                {total <= 0 ? (
                  <rect x={x} y={8 + innerHeight - 2} width={barWidth} height={2} rx={1} fill="var(--border)" />
                ) : (
                  segments.map((segment) => {
                    const barHeight = (segment.ms / max) * innerHeight;
                    cursor -= barHeight;
                    const area = meta.get(groupKey(segment.lifeAreaId));
                    const name = area ? nameFor(area) : groupKey(segment.lifeAreaId);
                    return (
                      <rect
                        key={`${bucket.key}-${groupKey(segment.lifeAreaId)}`}
                        x={x}
                        y={cursor}
                        width={barWidth}
                        height={Math.max(barHeight, 1)}
                        fill={areaSwatch(segment.color)}
                      >
                        <title>{`${label}: ${name} ${formatAnalyticsDuration(segment.ms, locale)}`}</title>
                      </rect>
                    );
                  })
                )}
                {index % labelStep === 0 ? (
                  <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" fill="currentColor" className="text-muted-foreground" fontSize="10">
                    {granularity === 'month' ? formatCalendarLabel(bucket.dateFrom, locale) : formatCalendarLabel(bucket.dateFrom, locale).replace(/\s+\d{4}$/, '')}
                  </text>
                ) : null}
                <title>
                  {`${label}: ${formatAnalyticsDuration(bucket.totalMs, locale)}`}
                </title>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="min-h-16 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs" aria-live="polite">
        {selected ? (
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {selected.dateFrom === selected.dateTo
                ? formatCalendarLabel(selected.dateFrom, locale, true)
                : `${formatCalendarLabel(selected.dateFrom, locale, true)} — ${formatCalendarLabel(selected.dateTo, locale, true)}`}
              {' · '}
              {formatAnalyticsDuration(selected.totalMs, locale)}
            </p>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
              {selected.areas.filter((area) => area.ms > 0).map((area) => {
                const known = meta.get(groupKey(area.lifeAreaId));
                const name = known ? nameFor(known) : groupKey(area.lifeAreaId);
                return (
                  <li key={groupKey(area.lifeAreaId)} className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-full" style={{ backgroundColor: areaSwatch(area.color) }} aria-hidden />
                    {name}: {formatAnalyticsDuration(area.ms, locale)}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="text-muted-foreground">{legendLabel}</p>
        )}
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label={legendLabel}>
        {legend.map((area) => {
          const key = groupKey(area.lifeAreaId);
          const hiddenArea = hidden.has(key);
          const name = nameFor(area);
          return (
            <li key={key}>
              <button
                type="button"
                aria-pressed={!hiddenArea}
                onClick={() => onToggle(key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs',
                  hiddenArea ? 'border-dashed text-muted-foreground' : 'border-border text-foreground'
                )}
              >
                <span className="size-2 rounded-full" style={{ backgroundColor: areaSwatch(area.color) }} aria-hidden />
                {name}
                <span className="sr-only">{hiddenArea ? showLabel(name) : hideLabel(name)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
