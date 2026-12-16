'use client';

import { SignInButton } from '@/features/auth';
import { archiveLifeArea, fetchAllLifeAreas, restoreLifeArea } from '@/entities/time-tracking/api/time-tracking-client';
import { timeTrackingErrorText, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { LifeAreaFormDialog } from '@/features/time-tracking/ui/life-area-form-dialog';
import { LifeAreaIcon } from '@/features/time-tracking/ui/life-area-icon';
import { lifeAreaName } from '@/features/time-tracking/ui/time-entry-fields';
import { TimeTrackerShell } from '@/features/time-tracking/ui/time-tracker-shell';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { Button } from '@/shared/ui/button';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

export function LifeAreasPage() {
  const t = useTranslations('timeTracker');
  const tracking = useTimeTracking();
  const [areas, setAreas] = useState<LifeAreaView[]>([]);
  const [editor, setEditor] = useState<LifeAreaView | null | 'new'>(null);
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
            onEdit={setEditor}
            onArchive={(area) => void archive(area)}
            onRestore={(area) => void restore(area)}
          />
          {archived.length > 0 ? (
            <AreaList
              title={t('archivedAreas')}
              areas={archived}
              onEdit={setEditor}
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
        </>
      )}
    </TimeTrackerShell>
  );
}

function AreaList({
  title,
  areas,
  onEdit,
  onArchive,
  onRestore,
}: {
  title: string;
  areas: LifeAreaView[];
  onEdit: (area: LifeAreaView) => void;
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
          return (
            <li key={area.id} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-3">
              <span className="flex size-9 items-center justify-center rounded-full" style={{ backgroundColor: `${area.color}24`, color: area.color }}>
                <LifeAreaIcon name={area.icon} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{lifeAreaName(area, t as (key: string) => string)}</p>
                <p className="text-xs text-muted-foreground">{area.isSystem ? t('systemArea') : t('customArea')}</p>
              </div>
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
