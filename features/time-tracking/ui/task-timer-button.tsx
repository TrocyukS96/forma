'use client';

import { useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { isLifeAreaKey } from '@/shared/lib/time-tracking/life-areas';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { cn } from '@/shared/lib/utils';
import { Play, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type PointerEvent } from 'react';

interface TaskTimerButtonProps {
  title: string;
  taskId?: string;
  weekLocalTaskId?: string;
  projectId?: string | null;
}

function keepDragStill(event: PointerEvent) {
  event.stopPropagation();
}

export function TaskTimerButton({ title, taskId, weekLocalTaskId, projectId }: TaskTimerButtonProps) {
  const t = useTranslations('timeTracker');
  const tracking = useTimeTracking();
  const [open, setOpen] = useState(false);
  const [lifeAreaId, setLifeAreaId] = useState('');
  const active =
    tracking.entry != null &&
    ((taskId != null && tracking.entry.taskId === taskId) ||
      (weekLocalTaskId != null && tracking.entry.weekLocalTaskId === weekLocalTaskId));

  if (!tracking.userId) return null;

  if (active) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-primary"
        aria-label={t('running')}
        onPointerDown={keepDragStill}
        onClick={(event) => {
          event.stopPropagation();
          void tracking.stop();
        }}
      >
        <Square className="size-3 fill-current" />
        <span className="max-w-24 truncate">{t('running')}</span>
      </Button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t('startFromTask')}
          onPointerDown={keepDragStill}
          onClick={(event) => event.stopPropagation()}
        >
          <Play className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-64 space-y-3"
        onPointerDown={keepDragStill}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="truncate text-sm font-medium">{title}</p>
        <div className="flex flex-wrap gap-1.5">
          {tracking.lifeAreas.map((area) => {
            const selected = (lifeAreaId || tracking.lifeAreas.find((item) => item.key === 'OTHER')?.id) === area.id;
            const label = isLifeAreaKey(area.key) ? t(`lifeAreas.${area.key}`) : area.title;
            return (
              <button
                key={area.id}
                type="button"
                className={cn(
                  'rounded-full border px-2 py-1 text-xs',
                  selected ? 'border-transparent text-white' : 'border-border'
                )}
                style={selected ? { backgroundColor: area.color } : undefined}
                onClick={() => setLifeAreaId(area.id)}
              >
                {label}
              </button>
            );
          })}
        </div>
        <Button
          type="button"
          size="sm"
          className="w-full"
          disabled={tracking.busy}
          onClick={() => {
            void tracking.start({
              title,
              taskId,
              weekLocalTaskId,
              projectId: weekLocalTaskId ? null : projectId,
              lifeAreaId: lifeAreaId || null,
            });
            setOpen(false);
          }}
        >
          {t('start')}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
