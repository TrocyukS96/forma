'use client';

import { useAccess } from '@/features/access';
import { SignInButton, SignOutButton } from '@/features/auth';
import { Link } from '@/i18n/routing';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { GlobalTimeTracker } from '@/features/time-tracking/ui/global-time-tracker';
import { LocaleSwitcher } from '@/widgets/header/ui/locale-switcher';
import { Menu, PanelLeftOpen, UserRound, Globe } from 'lucide-react';
import { useTranslations } from 'next-intl';
interface HeaderProps {
  onMobileMenuOpen?: () => void;
  onDesktopSidebarOpen?: () => void;
  showDesktopSidebarOpen?: boolean;
}

export function Header({
  onMobileMenuOpen,
  onDesktopSidebarOpen,
  showDesktopSidebarOpen = false,
}: HeaderProps) {
  const t = useTranslations('header');
  const tSidebar = useTranslations('sidebar');
  const { profile, canAccessFeature } = useAccess();
  const isGuest = profile.role === 'GUEST';

  return (
    <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b bg-background px-3 py-2 sm:px-7 lg:px-10 xl:px-12">
      <div className="flex min-w-0 items-center justify-start gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onMobileMenuOpen}
          className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-accent lg:hidden"
          aria-label={t('openMenu')}
        >
          <Menu size={20} />
        </button>

        {showDesktopSidebarOpen && (
          <button
            type="button"
            onClick={onDesktopSidebarOpen}
            className="hidden size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-accent lg:flex"
            aria-label={tSidebar('expandSidebar')}
            title={tSidebar('expandSidebar')}
          >
            <PanelLeftOpen size={20} />
          </button>
        )}

        <GlobalTimeTracker />
      </div>

      <div className="flex items-center gap-2">
        <LocaleSwitcher className="hidden sm:flex" triggerClassName="w-28 border-transparent shadow-none hover:bg-accent" />
        <div className="sm:hidden">
          <Popover>
            <PopoverTrigger asChild>
              <button aria-label={t('language')} className="rounded-md p-2 hover:bg-accent"><Globe size={17} /></button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-40 p-2"><LocaleSwitcher showIcon={false} /></PopoverContent>
          </Popover>
        </div>
        {isGuest ? (
          <SignInButton className="w-auto px-3 py-2" />
        ) : (
          <>
            {canAccessFeature('profile') && (
              <Link href="/profile" aria-label={tSidebar('profile')} className="flex items-center gap-2 rounded-md p-2 text-sm font-medium hover:bg-accent">
                <UserRound size={17} />
                <span className="hidden md:inline">{tSidebar('profile')}</span>
              </Link>
            )}
            <SignOutButton className="w-auto px-2 py-2" />
          </>
        )}
      </div>
    </header>
  );
}
