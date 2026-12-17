'use client';

import { Link, usePathname } from '@/i18n/routing';
import { useAccess } from '@/features/access';
import { cn } from '@/shared/lib/utils';
import {
  Award,
  BookOpen,
  Briefcase,
  ListChecks,
  Home,
  Repeat2,
  Mountain,
  PanelLeftClose,
  Timer,
  Shield,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { AppLogo } from '@/shared/ui/app-logo';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { NAV_HIDDEN_FEATURES, UI_HIDDEN_FEATURES, type FeatureKey } from '@/shared/config/features';
import { ThemeToggle } from './theme-toggle';

const primaryItems: {
  id: string;
  labelKey: string;
  icon: typeof Home;
  href: '/' | '/goals' | '/projects' | '/tasks' | '/time-tracker' | '/habits' | '/ascent' | '/journal' | '/rewards';
  feature: FeatureKey;
}[] = [
  { id: 'dashboard', labelKey: 'dashboard', icon: Home, href: '/', feature: 'dashboard' },
  { id: 'goals', labelKey: 'goals', icon: Target, href: '/goals', feature: 'goals' },
  { id: 'projects', labelKey: 'projects', icon: Briefcase, href: '/projects', feature: 'projects' },
  { id: 'tasks', labelKey: 'tasks', icon: ListChecks, href: '/tasks', feature: 'tasks' },
  { id: 'timeTracker', labelKey: 'timeTracker', icon: Timer, href: '/time-tracker', feature: 'time_tracker' },
  { id: 'habits', labelKey: 'habits', icon: Repeat2, href: '/habits', feature: 'habits' },
  { id: 'ascent', labelKey: 'ascent', icon: Mountain, href: '/ascent', feature: 'ascent' },
  { id: 'journal', labelKey: 'journal', icon: BookOpen, href: '/journal', feature: 'journal' },
  { id: 'rewards', labelKey: 'rewards', icon: Award, href: '/rewards', feature: 'gamification' },
];

const secondaryItems: {
  id: string;
  labelKey: string;
  icon: typeof Wallet;
  href: '/finance';
  feature: FeatureKey;
}[] = [{ id: 'finance', labelKey: 'finance', icon: Wallet, href: '/finance', feature: 'finance' }];

interface SidebarProps {
  mobileMenuOpen: boolean;
  onMobileMenuClose: () => void;
  desktopCollapsed?: boolean;
  onDesktopCollapse?: () => void;
}

function isNavActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function navItemClass(isActive: boolean) {
  return cn(
    'relative z-10 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
    isActive
      ? 'bg-sidebar-accent text-foreground'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
  );
}

export function Sidebar({
  mobileMenuOpen,
  onMobileMenuClose,
  desktopCollapsed = false,
  onDesktopCollapse,
}: SidebarProps) {
  const pathname = usePathname();
  const t = useTranslations('sidebar');
  const tHeader = useTranslations('header');
  const { getAccessibleFeatures, canAccessFeature } = useAccess();
  const visiblePrimary = useMemo(
    () =>
      primaryItems.filter(
        (item) =>
          !UI_HIDDEN_FEATURES.has(item.feature) &&
          !NAV_HIDDEN_FEATURES.has(item.feature) &&
          getAccessibleFeatures([item.feature]).includes(item.feature)
      ),
    [getAccessibleFeatures]
  );
  const visibleSecondary = useMemo(
    () =>
      secondaryItems.filter(
        (item) =>
          !UI_HIDDEN_FEATURES.has(item.feature) &&
          !NAV_HIDDEN_FEATURES.has(item.feature) &&
          getAccessibleFeatures([item.feature]).includes(item.feature)
      ),
    [getAccessibleFeatures]
  );
  const showAdmin = canAccessFeature('admin_panel');

  return (
    <>
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[min(100vw-1.5rem,18rem)] flex-col overflow-hidden',
          'border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
          'transform transition-transform duration-200 ease-in-out',
          'sm:w-60',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full',
          desktopCollapsed ? 'lg:-translate-x-full' : 'lg:translate-x-0'
        )}
      >
        <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="relative shrink-0 border-b border-sidebar-border flex h-14 items-center px-5">
            <button
              type="button"
              onClick={onMobileMenuClose}
              className="absolute right-3 top-3 rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
              aria-label={tHeader('closeMenu')}
            >
              <X size={18} />
            </button>

            <button
              type="button"
              onClick={onDesktopCollapse}
              className="absolute right-3 top-3 hidden rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground lg:inline-flex"
              aria-label={t('collapseSidebar')}
              title={t('collapseSidebar')}
            >
              <PanelLeftClose size={18} />
            </button>

            <div className="flex items-center gap-3 pr-10 lg:pr-12">
              <AppLogo size={28} />
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold leading-tight tracking-tight">{t('brand')}</h2>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
            <nav className="space-y-0.5">
              {visiblePrimary.map((item) => {
                const Icon = item.icon;
                const isActive = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={onMobileMenuClose}
                    className={navItemClass(isActive)}
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="truncate">{t(item.labelKey)}</span>
                  </Link>
                );
              })}
            </nav>

            {visibleSecondary.length > 0 || showAdmin ? (
              <div className="mt-4 border-t border-sidebar-border pt-4">
                <nav className="space-y-1">
                  {visibleSecondary.map((item) => {
                    const Icon = item.icon;
                    const isActive = isNavActive(pathname, item.href);
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        onClick={onMobileMenuClose}
                        className={navItemClass(isActive)}
                      >
                        <Icon size={18} className="shrink-0" />
                        <span className="truncate">{t(item.labelKey)}</span>
                      </Link>
                    );
                  })}

                  {showAdmin && (
                    <Link
                      href="/admin"
                      onClick={onMobileMenuClose}
                      className={navItemClass(pathname === '/admin')}
                    >
                      <Shield size={18} className="shrink-0" />
                      <span>{tHeader('adminPanel')}</span>
                    </Link>
                  )}
                </nav>
              </div>
            ) : null}
          </div>

          <div className="border-t border-sidebar-border p-2.5">
            <ThemeToggle />
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] lg:hidden"
          onClick={onMobileMenuClose}
          aria-hidden
        />
      )}
    </>
  );
}
