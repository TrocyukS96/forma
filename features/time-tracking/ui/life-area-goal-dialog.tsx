'use client';

import {
  createLifeAreaGoal,
  deleteLifeAreaGoal,
  updateLifeAreaGoal,
  type LifeAreaGoalBody,
} from '@/entities/time-tracking/api/time-tracking-client';
import { timeTrackingErrorText } from '@/features/time-tracking/model/time-tracking-provider';
import { lifeAreaName, timeFieldClass } from '@/features/time-tracking/ui/time-entry-fields';
import type { LifeAreaGoalView } from '@/shared/lib/time-tracking/life-area-goal-progress';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

type GoalMode = 'min' | 'max' | 'range';

function splitSeconds(seconds: number | null): { hours: string; minutes: string } {
  if (seconds == null) return { hours: '', minutes: '' };
  const totalMinutes = Math.floor(seconds / 60);
  return { hours: String(Math.floor(totalMinutes / 60)), minutes: String(totalMinutes % 60) };
}

function readSeconds(hours: string, minutes: string): number | null {
  if (!hours.trim() && !minutes.trim()) return null;
  const parsedHours = hours.trim() ? Number(hours) : 0;
  const parsedMinutes = minutes.trim() ? Number(minutes) : 0;
  if (!Number.isInteger(parsedHours) || !Number.isInteger(parsedMinutes)) return Number.NaN;
  if (parsedHours < 0 || parsedHours > 168 || parsedMinutes < 0 || parsedMinutes > 59) return Number.NaN;
  if (parsedHours === 168 && parsedMinutes > 0) return Number.NaN;
  return (parsedHours * 60 + parsedMinutes) * 60;
}

export function LifeAreaGoalDialog({
  open,
  area,
  areas,
  goals,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  area: LifeAreaView | null;
  areas: LifeAreaView[];
  goals: LifeAreaGoalView[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const t = useTranslations('timeTracker');
  const translate = t as (key: string) => string;
  const choices = areas.filter((item) => item.archivedAt == null);
  const [pickedId, setPickedId] = useState('');
  const lifeAreaId = area?.id || pickedId || choices[0]?.id || '';
  const [mode, setMode] = useState<GoalMode>('min');
  const [minHours, setMinHours] = useState('');
  const [minMinutes, setMinMinutes] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [maxMinutes, setMaxMinutes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState(false);
  const existing = goals.find((goal) => goal.lifeAreaId === lifeAreaId) ?? null;
  const selected = areas.find((item) => item.id === lifeAreaId) ?? area;
  const goalSignature = existing
    ? `${existing.id}:${existing.minSeconds ?? ''}:${existing.maxSeconds ?? ''}:${existing.isActive}`
    : lifeAreaId;

  useEffect(() => {
    if (!open) return;
    const nextMode: GoalMode = existing?.minSeconds != null && existing.maxSeconds != null
      ? 'range'
      : existing?.maxSeconds != null
        ? 'max'
        : 'min';
    const min = splitSeconds(existing?.minSeconds ?? null);
    const max = splitSeconds(existing?.maxSeconds ?? null);
    setMode(nextMode);
    setMinHours(min.hours);
    setMinMinutes(min.minutes);
    setMaxHours(max.hours);
    setMaxMinutes(max.minutes);
    setIsActive(existing?.isActive ?? true);
    setError('');
  }, [open, goalSignature, existing]);

  const save = async () => {
    setError('');
    const minSeconds = mode === 'max' ? null : readSeconds(minHours, minMinutes);
    const maxSeconds = mode === 'min' ? null : readSeconds(maxHours, maxMinutes);
    if (Number.isNaN(minSeconds) || Number.isNaN(maxSeconds) || (minSeconds == null && maxSeconds == null)) {
      setError(t('goals.invalid'));
      return;
    }
    if (minSeconds != null && maxSeconds != null && maxSeconds < minSeconds) {
      setError(t('goals.invalid'));
      return;
    }
    if (!lifeAreaId) return;
    const body: LifeAreaGoalBody = { minSeconds, maxSeconds, isActive };
    setPending(true);
    try {
      if (existing) await updateLifeAreaGoal(existing.id, body);
      else await createLifeAreaGoal({ ...body, lifeAreaId });
      onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(timeTrackingErrorText(t, caught));
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setPending(true);
    setError('');
    try {
      await deleteLifeAreaGoal(existing.id);
      setConfirmDelete(false);
      onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(timeTrackingErrorText(t, caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{existing ? t('goals.edit') : t('goals.title')}</DialogTitle>
            <DialogDescription>{t('goals.hint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {area ? (
              <p className="text-sm font-medium">{lifeAreaName(area, translate)}</p>
            ) : (
              <label className="block space-y-1 text-sm">
                <span>{t('lifeArea')}</span>
                <select className={timeFieldClass} value={lifeAreaId} onChange={(event) => setPickedId(event.target.value)}>
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>{lifeAreaName(item, translate)}</option>
                  ))}
                </select>
              </label>
            )}
            {selected?.archivedAt ? <p className="text-xs text-muted-foreground">{t('goals.archivedKept')}</p> : null}
            <div className="flex flex-wrap gap-1">
              {(['min', 'max', 'range'] as const).map((value) => (
                <Button key={value} type="button" size="sm" variant={mode === value ? 'default' : 'outline'} onClick={() => setMode(value)}>
                  {t(value === 'min' ? 'goals.modeMin' : value === 'max' ? 'goals.modeMax' : 'goals.modeRange')}
                </Button>
              ))}
            </div>
            {mode !== 'max' ? (
              <BoundFields label={t('goals.minimum')} hours={minHours} minutes={minMinutes} onHours={setMinHours} onMinutes={setMinMinutes} hoursLabel={t('hours')} minutesLabel={t('minutes')} />
            ) : null}
            {mode !== 'min' ? (
              <BoundFields label={t('goals.maximum')} hours={maxHours} minutes={maxMinutes} onHours={setMaxHours} onMinutes={setMaxMinutes} hoursLabel={t('hours')} minutesLabel={t('minutes')} />
            ) : null}
            <Label className="flex items-center gap-2 text-sm font-normal">
              <Checkbox checked={isActive} onCheckedChange={(value) => setIsActive(value === true)} />
              {t('goals.active')}
            </Label>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            {existing ? (
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)} disabled={pending}>{t('goals.remove')}</Button>
            ) : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('cancel')}</Button>
              <Button type="button" onClick={() => void save()} disabled={pending}>{t('save')}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('goals.removeTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('goals.removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <Button type="button" variant="destructive" onClick={() => void remove()} disabled={pending}>{t('goals.remove')}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function BoundFields({
  label,
  hours,
  minutes,
  onHours,
  onMinutes,
  hoursLabel,
  minutesLabel,
}: {
  label: string;
  hours: string;
  minutes: string;
  onHours: (value: string) => void;
  onMinutes: (value: string) => void;
  hoursLabel: string;
  minutesLabel: string;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs text-muted-foreground">
          <span>{hoursLabel}</span>
          <input className={timeFieldClass} inputMode="numeric" value={hours} onChange={(event) => onHours(event.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          <span>{minutesLabel}</span>
          <input className={timeFieldClass} inputMode="numeric" value={minutes} onChange={(event) => onMinutes(event.target.value)} />
        </label>
      </div>
    </fieldset>
  );
}
