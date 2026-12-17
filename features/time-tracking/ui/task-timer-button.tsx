'use client';

import { useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { lifeAreaName } from '@/features/time-tracking/ui/time-entry-fields';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { ManualEntryDialog } from './manual-entry-dialog';
import { TrackerSelect } from './tracker-controls';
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
  const [manualOpen, setManualOpen] = useState(false);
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

  const areaId = lifeAreaId || tracking.lifeAreas.find((item) => item.key === 'OTHER')?.id || '';

  return (
    <>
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
          <TrackerSelect label={t('lifeArea')} value={areaId} onChange={setLifeAreaId}
            options={tracking.lifeAreas.map((area) => ({
              value: area.id, label: lifeAreaName(area, t), color: area.color,
            }))} />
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
          <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => {
            setOpen(false);
            setManualOpen(true);
          }}>
            {t('addTime')}
          </Button>
        </PopoverContent>
      </Popover>
      <ManualEntryDialog
        open={manualOpen}
        initialDraft={{ title, taskId: taskId ?? '', weekLocalTaskId, projectId: projectId ?? '', lifeAreaId: areaId }}
        lifeAreas={tracking.lifeAreas}
        onOpenChange={setManualOpen}
        onSaved={tracking.signalChange}
      />
    </>
  );
}
