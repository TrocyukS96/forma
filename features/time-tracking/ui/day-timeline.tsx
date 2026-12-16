'use client';

import { zonedDayStart, addCalendarDays } from '@/shared/lib/planner/calendar-date';
import { formatElapsed } from '@/shared/lib/time-tracking/time-entry-stats';
import { cn } from '@/shared/lib/utils';

export interface TimelineBlock {
  id: string;
  title: string;
  color: string;
  clippedStart: Date;
  clippedEnd: Date;
  segmentMs: number;
  areaLabel: string;
  provisional: boolean;
}

export function DayTimeline({
  date,
  timeZone,
  locale,
  blocks,
  selectedId,
  onSelect,
  labels,
}: {
  date: string;
  timeZone: string;
  locale: string;
  blocks: TimelineBlock[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  labels: { empty: string; provisional: string };
}) {
  const dayStart = zonedDayStart(date, timeZone);
  const dayEnd = zonedDayStart(addCalendarDays(date, 1), timeZone);
  const span = Math.max(1, dayEnd.getTime() - dayStart.getTime());
  const selected = blocks.find((block) => block.id === selectedId) ?? null;
  const clock = (instant: Date) =>
    new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(instant);

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <div className="min-w-[40rem]">
          <div className="relative h-10 rounded-md bg-muted">
            {blocks.map((block) => {
              const left = ((block.clippedStart.getTime() - dayStart.getTime()) / span) * 100;
              const width = (block.segmentMs / span) * 100;
              return (
                <button
                  key={block.id}
                  type="button"
                  className={cn(
                    'absolute top-1 h-8 rounded-sm',
                    selectedId === block.id ? 'ring-2 ring-foreground ring-offset-1 ring-offset-background' : ''
                  )}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    backgroundColor: block.color,
                  }}
                  aria-label={block.title}
                  aria-pressed={selectedId === block.id}
                  onClick={() => onSelect(block.id)}
                />
              );
            })}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>
        </div>
      </div>
      {selected ? (
        <p className="text-sm">
          <span className="font-medium">{selected.title}</span>
          <span className="text-muted-foreground">
            {` · ${clock(selected.clippedStart)} – ${clock(selected.clippedEnd)} · ${formatElapsed(selected.segmentMs)} · ${selected.areaLabel}`}
            {selected.provisional ? ` · ${labels.provisional}` : ''}
          </span>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">{blocks.length > 0 ? labels.empty : null}</p>
      )}
    </div>
  );
}
