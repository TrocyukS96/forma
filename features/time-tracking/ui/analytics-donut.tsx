'use client';

import { areaSwatch, formatAnalyticsDuration, formatShare } from '@/shared/lib/time-tracking/duration-format';
import type { AnalyticsArea } from '@/shared/lib/time-tracking/analytics';
import { useState } from 'react';

const SIZE = 168;
const STROKE = 22;
const HOVER = 28;
const RADIUS = (SIZE - STROKE) / 2;
const GAP = 1.4;

function point(cx: number, cy: number, radius: number, clockwiseFromTop: number) {
  const radians = ((clockwiseFromTop - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
}

function arc(cx: number, cy: number, radius: number, start: number, sweep: number): string {
  if (sweep >= 359.99) {
    const startPoint = point(cx, cy, radius, start);
    const midPoint = point(cx, cy, radius, start + 180);
    return `M ${startPoint.x} ${startPoint.y} A ${radius} ${radius} 0 1 1 ${midPoint.x} ${midPoint.y} A ${radius} ${radius} 0 1 1 ${startPoint.x} ${startPoint.y}`;
  }
  const startPoint = point(cx, cy, radius, start);
  const endPoint = point(cx, cy, radius, start + sweep);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${startPoint.x} ${startPoint.y} A ${radius} ${radius} 0 ${largeArc} 1 ${endPoint.x} ${endPoint.y}`;
}

export function AnalyticsDonut({
  areas,
  totalLabel,
  locale,
  nameFor,
  describedBy,
  onSelect,
}: {
  areas: AnalyticsArea[];
  totalLabel: string;
  locale: string;
  nameFor: (area: AnalyticsArea) => string;
  describedBy: string;
  onSelect: (area: AnalyticsArea) => void;
}) {
  const [active, setActive] = useState<number | null>(null);
  const visible = areas.filter((area) => area.ms > 0);
  const segments = visible.reduce<Array<AnalyticsArea & { start: number; sweep: number; name: string }>>((items, area) => {
    const share = area.share ?? 0;
    const start = items.reduce((sum, segment) => sum + segment.sweep, 0);
    return [...items, { ...area, start, sweep: (share / 100) * 360, name: nameFor(area) }];
  }, []);
  const current = active == null ? null : segments[active];

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-describedby={describedBy}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="var(--border)" strokeWidth={STROKE} />
          {segments.map((segment, index) => {
            const gapped = segments.length > 1 && segment.sweep > GAP * 3
              ? { start: segment.start + GAP, sweep: segment.sweep - GAP * 2 }
              : segment;
            const path = arc(SIZE / 2, SIZE / 2, RADIUS, gapped.start, gapped.sweep);
            const color = areaSwatch(segment.color);
            return (
              <path
                key={segment.lifeAreaId ?? 'none'}
                d={path}
                fill="none"
                stroke={color}
                strokeWidth={index === active ? HOVER : STROKE}
                tabIndex={0}
                role="button"
                aria-label={`${segment.name}, ${formatAnalyticsDuration(segment.ms, locale)}, ${formatShare(segment.share, locale)}`}
                className="cursor-pointer outline-none focus-visible:stroke-[30]"
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                onClick={() => onSelect(segment)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect(segment);
                  }
                }}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-8 text-center">
          <span className="text-sm font-semibold leading-tight tabular-nums">{totalLabel}</span>
        </div>
      </div>
      <p className="min-h-10 text-center text-xs text-muted-foreground" aria-live="polite">
        {current
          ? `${current.name} · ${formatAnalyticsDuration(current.ms, locale)} · ${formatShare(current.share, locale)}`
          : ''}
      </p>
    </div>
  );
}
