'use client';

import { SignInButton } from '@/features/auth';
import { archiveLifeArea, fetchAllLifeAreas, fetchLifeAreaGoals, restoreLifeArea } from '@/entities/time-tracking/api/time-tracking-client';
import { timeTrackingErrorText, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { LifeAreaFormDialog } from '@/features/time-tracking/ui/life-area-form-dialog';
import { LifeAreaGoalDialog } from '@/features/time-tracking/ui/life-area-goal-dialog';
import { LifeAreaIcon } from '@/features/time-tracking/ui/life-area-icon';
import { lifeAreaName } from '@/features/time-tracking/ui/time-entry-fields';
import { TimeTrackerShell } from '@/features/time-tracking/ui/time-tracker-shell';
import { browserTimeZone } from '@/shared/lib/planner/calendar-date';
import { formatAnalyticsDuration } from '@/shared/lib/time-tracking/duration-format';
import type { LifeAreaGoalView } from '@/shared/lib/time-tracking/life-area-goal-progress';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { Button } from '@/shared/ui/button';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

export function LifeAreasPage() {
  const t = useTranslations('timeTracker');
  const locale = useLocale();
  const tracking = useTimeTracking();
  const timeZone = useSyncExternalStore(() => () => undefined, () => browserTimeZone(), () => null);
  const [areas, setAreas] = useState<LifeAreaView[]>([]);
  const [goals, setGoals] = useState<LifeAreaGoalView[]>([]);
  const [editor, setEditor] = useState<LifeAreaView | null | 'new'>(null);
  const [goalArea, setGoalArea] = useState<LifeAreaView | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tracking.userId) return;
    let cancelled = false;
    void fetchAllLifeAreas()
      .then((result) => {
        if (!cancelled) setAreas(result.lifeAreas);
      })
      .catch(() => {
        if (!cancelled) setAreas([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tracking.revision, tracking.userId]);

  useEffect(() => {
    if (!tracking.userId || !timeZone) return;
    let cancelled = false;
    void fetchLifeAreaGoals(timeZone)
      .then((result) => {
        if (!cancelled) setGoals(result.goals);
      })
      .catch(() => {
        if (!cancelled) setGoals([]);
      });
    return () => {
      cancelled = true;
    };
  }, [timeZone, tracking.revision, tracking.userId]);

  const refresh = () => {
    setError('');
    void tracking.refresh();
    tracking.signalChange();
  };

  const archive = async (area: LifeAreaView) => {
    setError('');
    try {
      await archiveLifeArea(area.id);
      refresh();
    } catch (caught) {
      setError(timeTrackingErrorText(t, caught));
    }
  };

  const restore = async (area: LifeAreaView) => {
    setError('');
    try {
      await restoreLifeArea(area.id);
      refresh();
    } catch (caught) {
      setError(timeTrackingErrorText(t, caught));
    }
  };

  const active = areas.filter((area) => area.archivedAt == null);
  const archived = areas.filter((area) => area.archivedAt != null);

  return (
    <TimeTrackerShell>
      {!tracking.userId ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
          <div className="mt-4 max-w-xs">
            <SignInButton />
          </div>
        </section>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{t('areasHint')}</p>
            <Button type="button" onClick={() => setEditor('new')}>{t('createArea')}</Button>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <AreaList
            title={t('activeAreas')}
            areas={active}
            goals={goals}
            locale={locale}
            onEdit={setEditor}
            onGoal={setGoalArea}
            onArchive={(area) => void archive(area)}
            onRestore={(area) => void restore(area)}
          />
          {archived.length > 0 ? (
            <AreaList
              title={t('archivedAreas')}
              areas={archived}
              goals={goals}
              locale={locale}
              onEdit={setEditor}
              onGoal={setGoalArea}
              onArchive={(area) => void archive(area)}
              onRestore={(area) => void restore(area)}
            />
          ) : null}
          <LifeAreaFormDialog
            open={editor != null}
            area={editor && editor !== 'new' ? editor : null}
            onOpenChange={(open) => { if (!open) setEditor(null); }}
            onSaved={refresh}
          />
          <LifeAreaGoalDialog
            open={goalArea != null}
            area={goalArea}
            areas={areas}
            goals={goals}
            onOpenChange={(open) => { if (!open) setGoalArea(null); }}
            onSaved={refresh}
          />
        </>
      )}
    </TimeTrackerShell>
  );
}

function goalCaption(goal: LifeAreaGoalView, locale: string, t: (key: string, values?: Record<string, string>) => string): string {
  const min = goal.minSeconds == null ? null : formatAnalyticsDuration(goal.minSeconds * 1000, locale);
  const max = goal.maxSeconds == null ? null : formatAnalyticsDuration(goal.maxSeconds * 1000, locale);
  if (min && max) return t('analytics.goalSummaryRange', { min, max });
  if (min) return t('analytics.goalSummaryMin', { time: min });
  if (max) return t('analytics.goalSummaryMax', { time: max });
  return t('goals.none');
}

function AreaList({
  title,
  areas,
  goals,
  locale,
  onEdit,
  onGoal,
  onArchive,
  onRestore,
}: {
  title: string;
  areas: LifeAreaView[];
  goals: LifeAreaGoalView[];
  locale: string;
  onEdit: (area: LifeAreaView) => void;
  onGoal: (area: LifeAreaView) => void;
  onArchive: (area: LifeAreaView) => void;
  onRestore: (area: LifeAreaView) => void;
}) {
  const t = useTranslations('timeTracker');
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <ul className="space-y-2">
        {areas.map((area) => {
          const protectedArea = area.isSystem && area.key === 'OTHER';
          const goal = goals.find((item) => item.lifeAreaId === area.id) ?? null;
          return (
            <li key={area.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-3">
              <span className="flex size-9 items-center justify-center rounded-full" style={{ backgroundColor: `${area.color}24`, color: area.color }}>
                <LifeAreaIcon name={area.icon} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{lifeAreaName(area, t as (key: string) => string)}</p>
                <p className="text-xs text-muted-foreground">
                  {area.isSystem ? t('systemArea') : t('customArea')}
                  {goal ? ` · ${goalCaption(goal, locale, t)}` : ''}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => onGoal(area)}>{goal ? t('goals.edit') : t('goals.set')}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(area)}>{t('edit')}</Button>
              {area.archivedAt ? (
                <Button type="button" variant="outline" size="sm" onClick={() => onRestore(area)}>{t('restore')}</Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={protectedArea}
                  title={protectedArea ? t('protectedOther') : undefined}
                  onClick={() => onArchive(area)}
                >
                  {t('archive')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
