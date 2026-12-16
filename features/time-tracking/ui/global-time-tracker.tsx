'use client';

import { SignInButton } from '@/features/auth';
import { useElapsedTimer, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { TimeEntryFields, type TimeEntryDraft } from '@/features/time-tracking/ui/time-entry-fields';
import { isLifeAreaKey } from '@/shared/lib/time-tracking/life-areas';
import { LONG_TIMER_MS } from '@/shared/lib/time-tracking/time-entry-stats';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { cn } from '@/shared/lib/utils';
import { Square, Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

const emptyDraft: TimeEntryDraft = { title: '', lifeAreaId: '', projectId: '', taskId: '' };

export function GlobalTimeTracker() {
  const t = useTranslations('timeTracker');
  const tracking = useTimeTracking();
  const clock = useElapsedTimer();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TimeEntryDraft>(emptyDraft);
  const entry = tracking.entry;
  const area = tracking.lifeAreas.find((item) => item.key === entry?.lifeAreaKey);
  const areaLabel = area && isLifeAreaKey(area.key) ? t(`lifeAreas.${area.key}`) : entry?.lifeAreaKey;
  const secondary = entry?.projectTitleSnapshot || areaLabel;

  const submit = async () => {
    const title = draft.title.trim();
    if (!title) return;
    const result = await tracking.start({
      title,
      lifeAreaId: draft.lifeAreaId || null,
      projectId: draft.projectId || null,
      taskId: draft.taskId || null,
    });
    if (result === 'started') {
      setDraft(emptyDraft);
      setOpen(false);
    }
  };

  if (!tracking.userId) {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 text-sm text-foreground shadow-sm"
            aria-label={t('timer')}
          >
            <Timer className="size-4" />
            <span className="hidden sm:inline">{t('timer')}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-3">
          <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
          <SignInButton />
        </PopoverContent>
      </Popover>
    );
  }

  if (!entry) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 text-sm text-foreground shadow-sm"
            aria-label={t('timer')}
          >
            <Timer className="size-4" />
            <span className="hidden sm:inline">{t('timer')}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(22rem,calc(100vw-1.5rem))] space-y-3">
          <TimeEntryFields idPrefix="header-timer" value={draft} onChange={setDraft} lifeAreas={tracking.lifeAreas} />
          <Button type="button" className="w-full" disabled={tracking.busy || !draft.title.trim()} onClick={() => void submit()}>
            {t('start')}
          </Button>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div className="flex h-9 min-w-0 max-w-full items-center gap-1 rounded-full border border-border bg-background/80 px-1.5 shadow-sm sm:gap-1.5 sm:px-2">
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="flex min-w-0 items-center gap-1.5 text-left" aria-label={entry.title}>
            <Timer className="size-4 shrink-0" style={{ color: entry.lifeAreaColor ?? undefined }} />
            <span className="hidden min-w-0 truncate text-sm sm:block sm:max-w-40">{entry.title}</span>
            <span className="shrink-0 font-mono text-xs tabular-nums sm:text-sm">{clock.label}</span>
            {secondary ? (
              <span className="hidden max-w-32 truncate text-xs text-muted-foreground lg:inline">{secondary}</span>
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-2">
          <p className="truncate text-sm font-medium">{entry.title}</p>
          <p className="text-xs text-muted-foreground">{[areaLabel, entry.projectTitleSnapshot].filter(Boolean).join(' · ')}</p>
          <p className="font-mono text-lg tabular-nums">{clock.label}</p>
          {clock.elapsedMs > LONG_TIMER_MS ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">{t('longTimer')}</p>
          ) : null}
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        className={cn('shrink-0')}
        aria-label={t('stop')}
        disabled={tracking.busy}
        onClick={() => void tracking.stop()}
      >
        <Square className="size-3.5 fill-current" />
      </Button>
    </div>
  );
}
