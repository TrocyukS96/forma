import { AccessProvider } from '@/features/access';
import { AuthSessionProvider } from '@/features/auth';
import { DisplayModeProvider } from '@/features/display-modes';
import { JournalApiProvider } from '@/features/journal/model/journal-api-provider';
import { HabitApiProvider } from '@/features/habit/model/habit-api-provider';
import { EnergyApiProvider } from '@/features/energy/model/energy-api-provider';
import { ActivityApiProvider } from '@/features/activity';
import { PlannerApiProvider } from '@/features/planner/model/planner-api-provider';
import { FinanceApiProvider } from '@/features/finance/model/finance-api-provider';
import { ItemTypeProvider } from '@/features/item-types';
import { ReflectionQuestionProvider } from '@/features/reflection-questions';
import { routing } from '@/i18n/routing';
import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ModalProvider } from '@/shared/providers/ModalProvider';
import ToastProvider from '@/shared/providers/ToastProvider';
import { getSessionProfile } from '@/shared/lib/auth/get-session-profile';
import { getFeatureFlags } from '@/shared/lib/features/feature-service';
import { getDisplayModeSettings } from '@/shared/lib/display-modes/display-mode-service';
import { getItemTypes } from '@/shared/lib/item-types/item-type-service';
import { getReflectionQuestions } from '@/shared/lib/reflection-questions/reflection-question-service';
import { getPlanner, type PlannerData } from '@/shared/lib/planner/planner-service';
import { ThemeSync } from '@/shared/providers/theme-sync';
import { TimeTrackingProvider } from '@/features/time-tracking/model/time-tracking-provider';
import { LayoutShell } from '@/widgets/layout-shell';
import '../globals.css';

const manrope = Manrope({
  variable: '--font-manrope',
  subsets: ['latin', 'cyrillic'],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://mindhaven.com'),
  title: 'Lesok',
  description: 'Выращивай свои цели',
  icons: {
    icon: [{ url: '/lesok-mark.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    title: 'Lesok',
    description: 'Выращивай свои цели',
    url: 'https://mindhaven.com',
    siteName: 'Lesok',
    images: ['/og.jpg'],
  },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();
  const [profile, globalFeatureFlags, displayModeSettings, itemTypes, reflectionQuestions] =
    await Promise.all([
    getSessionProfile(),
    getFeatureFlags(),
    getDisplayModeSettings(),
    getItemTypes(),
    getReflectionQuestions(),
  ]);

  let initialPlanner: PlannerData | null = null;
  if ('id' in profile && profile.id) {
    try {
      initialPlanner = await getPlanner(profile.id);
    } catch {
      initialPlanner = null;
    }
  }

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
(function () {
  try {
    const theme = localStorage.getItem('theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const resolvedTheme = theme ?? (prefersDark ? 'dark' : 'light');

    if (resolvedTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    document.documentElement.setAttribute('data-theme', resolvedTheme);
    localStorage.setItem('theme', resolvedTheme);
  } catch (e) {}
})();
            `,
          }}
        />
      </head>
      <body className={`${manrope.variable} ${manrope.className}`}>
        <NextIntlClientProvider messages={messages}>
          <ThemeSync />
          <AuthSessionProvider>
            <AccessProvider profile={profile} globalFeatureFlags={globalFeatureFlags}>
              <TimeTrackingProvider>
              <JournalApiProvider>
                <HabitApiProvider>
                  <FinanceApiProvider>
                  <EnergyApiProvider>
                  <ActivityApiProvider>
                  <PlannerApiProvider initialPlanner={initialPlanner}>
                  <DisplayModeProvider settings={displayModeSettings}>
                    <ItemTypeProvider catalog={itemTypes}>
                      <ReflectionQuestionProvider catalog={reflectionQuestions}>
                        <LayoutShell>{children}</LayoutShell>
                        <ModalProvider />
                        <ToastProvider />
                      </ReflectionQuestionProvider>
                    </ItemTypeProvider>
                  </DisplayModeProvider>
                  </PlannerApiProvider>
                  </ActivityApiProvider>
                  </EnergyApiProvider>
                  </FinanceApiProvider>
                </HabitApiProvider>
              </JournalApiProvider>
              </TimeTrackingProvider>
            </AccessProvider>
          </AuthSessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
