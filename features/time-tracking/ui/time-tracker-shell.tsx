'use client';

import { TimeTrackerTabs } from '@/features/time-tracking/ui/time-tracker-tabs';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';

export function TimeTrackerShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const t = useTranslations('timeTracker');

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-4', wide ? 'max-w-5xl' : 'max-w-3xl')}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>
      <TimeTrackerTabs />
      {children}
    </div>
  );
}
