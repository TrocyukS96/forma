'use client';

import { Link, usePathname } from '@/i18n/routing';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';

export function TimeTrackerTabs() {
  const pathname = usePathname();
  const t = useTranslations('timeTracker');
  const history = pathname === '/time-tracker/history' || pathname.startsWith('/time-tracker/history/');
  const analytics = pathname === '/time-tracker/analytics' || pathname.startsWith('/time-tracker/analytics/');
  const areas = pathname === '/time-tracker/life-areas' || pathname.startsWith('/time-tracker/life-areas/');
  const tabs = [
    { href: '/time-tracker' as const, label: t('tabs.timer'), selected: !history && !analytics && !areas },
    { href: '/time-tracker/history' as const, label: t('tabs.history'), selected: history },
    { href: '/time-tracker/analytics' as const, label: t('tabs.analytics'), selected: analytics },
    { href: '/time-tracker/life-areas' as const, label: t('tabs.lifeAreas'), selected: areas },
  ];

  return (
    <div role="tablist" aria-label={t('tabs.label')} className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          role="tab"
          aria-selected={tab.selected}
          className={cn(
            'shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            tab.selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
