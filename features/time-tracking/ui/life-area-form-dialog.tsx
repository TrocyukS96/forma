'use client';

import { createLifeArea, updateLifeArea } from '@/entities/time-tracking/api/time-tracking-client';
import { timeTrackingErrorText } from '@/features/time-tracking/model/time-tracking-provider';
import { LifeAreaIcon } from '@/features/time-tracking/ui/life-area-icon';
import { lifeAreaName } from '@/features/time-tracking/ui/time-entry-fields';
import {
  LIFE_AREA_COLOR_PALETTE,
  LIFE_AREA_ICONS,
  LIFE_AREA_TITLE_MAX,
  type LifeAreaView,
} from '@/shared/lib/time-tracking/life-areas';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

export function LifeAreaFormDialog({
  open,
  area,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  area?: LifeAreaView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const t = useTranslations('timeTracker');
  const [title, setTitle] = useState('');
  const [color, setColor] = useState<string>(LIFE_AREA_COLOR_PALETTE[0]);
  const [customColor, setCustomColor] = useState('');
  const [icon, setIcon] = useState<string>(LIFE_AREA_ICONS[0]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextColor = area?.color ?? LIFE_AREA_COLOR_PALETTE[0];
    setColor(nextColor);
    setCustomColor(nextColor);
    setIcon(area?.icon || LIFE_AREA_ICONS[0]);
    setTitle(area ? lifeAreaName(area, t as (key: string) => string) : '');
    setError('');
    setSaving(false);
  }, [area, open, t]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (area) {
        const display = lifeAreaName(area, t as (key: string) => string);
        const body: { title?: string; color: string; icon: string } = { color, icon };
        if (area.titleOverridden || title.trim() !== display) body.title = title;
        await updateLifeArea(area.id, body);
      } else {
        await createLifeArea({ title, color, icon });
      }
      onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(timeTrackingErrorText(t, caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100vh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b px-6 py-5 text-left">
          <DialogTitle>{area ? t('editArea') : t('createArea')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="flex items-center gap-3 rounded-xl border px-3 py-2">
            <span className="flex size-10 items-center justify-center rounded-full" style={{ backgroundColor: `${color}24` }}>
              <LifeAreaIcon name={icon} className="size-4" />
            </span>
            <p className="truncate text-sm font-medium">{title.trim() || t('areaName')}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="life-area-title">{t('areaName')}</Label>
            <Input id="life-area-title" value={title} maxLength={LIFE_AREA_TITLE_MAX} required onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>{t('areaIcon')}</Label>
            <div className="grid grid-cols-6 gap-2">
              {LIFE_AREA_ICONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-label={t(`lifeAreaIcons.${item}`)}
                  aria-pressed={icon === item}
                  onClick={() => setIcon(item)}
                  className={cn(
                    'flex h-10 items-center justify-center rounded-lg border',
                    icon === item ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-accent'
                  )}
                >
                  <LifeAreaIcon name={item} className="size-4" />
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t('areaColor')}</Label>
            <div className="flex flex-wrap gap-2">
              {LIFE_AREA_COLOR_PALETTE.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={swatch}
                  onClick={() => {
                    setColor(swatch);
                    setCustomColor(swatch);
                  }}
                  className={cn('size-7 rounded-full border', color.toLowerCase() === swatch.toLowerCase() ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : '')}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
            <Input
              value={customColor}
              spellCheck={false}
              placeholder="#5188D5"
              aria-label={t('customColor')}
              onChange={(event) => {
                const next = event.target.value;
                setCustomColor(next);
                if (/^#[0-9a-fA-F]{6}$/.test(next)) setColor(next.toLowerCase());
              }}
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" loading={saving}>
            {area ? t('save') : t('createArea')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
