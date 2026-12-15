'use client';

import { Link, usePathname } from '@/i18n/routing';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';

export function TasksSectionTabs() {
  const pathname = usePathname();
  const t = useTranslations('tasks');
  const analytics = pathname === '/tasks/analytics' || pathname.startsWith('/tasks/analytics/');
  const tabs = [
    { href: '/tasks' as const, label: t('sectionTabs.board'), selected: !analytics },
    { href: '/tasks/analytics' as const, label: t('sectionTabs.analytics'), selected: analytics },
  ];

  return (
    <div role="tablist" aria-label={t('sectionTabs.label')} className="inline-flex max-w-full gap-1 rounded-lg bg-muted p-1">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          role="tab"
          aria-selected={tab.selected}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            tab.selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
