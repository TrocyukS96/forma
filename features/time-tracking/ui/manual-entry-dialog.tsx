'use client';

import {
  createIdempotencyKey,
  createManualEntry,
  TimeTrackingClientError,
  updateManualEntry,
} from '@/entities/time-tracking/api/time-tracking-client';
import { recentInterval, resolveEntryTime } from '@/features/time-tracking/model/entry-interval';
import { TrackerDate } from './tracker-controls';
import { timeTrackingErrorText } from '@/features/time-tracking/model/time-tracking-provider';
import { TimeEntryFields, type TimeEntryDraft } from '@/features/time-tracking/ui/time-entry-fields';
import {
  browserTimeZone,
  formatZonedInput,
  type ZonedDateTimeResolution,
} from '@/shared/lib/planner/calendar-date';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { formatElapsed } from '@/shared/lib/time-tracking/time-entry-stats';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

type IntervalMode = 'range' | 'duration';
type ClockChoice = 'earlier' | 'later' | null;

interface ManualEntryDialogProps {
  open: boolean;
  entry?: TimeEntryView | null;
  lifeAreas: LifeAreaView[];
  onOpenChange: (open: boolean) => void;
  initialDraft?: TimeEntryDraft & { weekLocalTaskId?: string };
  onSaved: (date: string) => void;
}

function choiceInstant(resolved: ZonedDateTimeResolution, choice: ClockChoice): Date | null {
  if (resolved.status === 'ok') return resolved.instant;
  if (resolved.status === 'ambiguous' && choice) {
    return choice === 'earlier' ? resolved.options[0] : resolved.options[resolved.options.length - 1];
  }
  return null;
}

export function ManualEntryDialog(props: ManualEntryDialogProps) {
  return props.open ? <EntryForm {...props} /> : null;
}

function EntryForm({ entry, initialDraft, lifeAreas, onOpenChange, onSaved }: ManualEntryDialogProps) {
  const t = useTranslations('timeTracker');
  const locale = useLocale();
  const [timeZone] = useState(browserTimeZone);
  const [interval] = useState(() => {
    if (!entry?.endedAt) return recentInterval(new Date(), timeZone);
    return {
      start: formatZonedInput(new Date(entry.startedAt), timeZone)!,
      end: formatZonedInput(new Date(entry.endedAt), timeZone)!,
    };
  });
  const [draft, setDraft] = useState<TimeEntryDraft>(() => ({
    title: entry?.title ?? initialDraft?.title ?? '',
    lifeAreaId: entry?.lifeAreaId ?? initialDraft?.lifeAreaId ?? '',
    projectId: entry?.projectId ?? initialDraft?.projectId ?? '',
    taskId: entry?.taskId ?? initialDraft?.taskId ?? '',
  }));
  const { title, projectId, taskId } = draft;
  const lifeAreaId = draft.lifeAreaId || lifeAreas.find((area) => area.key === 'OTHER')?.id ||
    lifeAreas.find((area) => !area.archivedAt)?.id || '';
  const [description, setDescription] = useState(entry?.description ?? '');
  const [weekLocalTaskId, setWeekLocalTaskId] = useState(entry?.weekLocalTaskId ?? initialDraft?.weekLocalTaskId ?? '');
  const [mode, setMode] = useState<IntervalMode>('range');
  const [startDate, setStartDate] = useState(interval.start.date);
  const [startTime, setStartTime] = useState(interval.start.time);
  const [endDate, setEndDate] = useState(interval.end.date);
  const [endTime, setEndTime] = useState(interval.end.time);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('30');
  const [startChoice, setStartChoice] = useState<ClockChoice>(null);
  const [endChoice, setEndChoice] = useState<ClockChoice>(null);
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState<TimeEntryView[]>([]);
  const [saving, setSaving] = useState(false);

  const startResolved = startDate && startTime ? resolveEntryTime(startDate, startTime, timeZone, entry?.startedAt) : null;
  const endResolved = mode === 'range' && endDate && endTime ? resolveEntryTime(endDate, endTime, timeZone, entry?.endedAt) : null;
  const startedAt = startResolved ? choiceInstant(startResolved, startChoice) : null;

  const endedAt = useMemo(() => {
    if (!startedAt) return null;
    if (mode === 'duration') {
      const parsedHours = Number(hours);
      const parsedMinutes = Number(minutes);
      if (!Number.isInteger(parsedHours) || !Number.isInteger(parsedMinutes)) return null;
      if (parsedHours < 0 || parsedHours > 168 || parsedMinutes < 0 || parsedMinutes > 59) return null;
      if (parsedHours === 0 && parsedMinutes === 0) return null;
      return new Date(startedAt.getTime() + (parsedHours * 60 + parsedMinutes) * 60_000);
    }
    return endResolved ? choiceInstant(endResolved, endChoice) : null;
  }, [endChoice, endResolved, hours, minutes, mode, startedAt]);

  const durationMs = startedAt && endedAt ? endedAt.getTime() - startedAt.getTime() : 0;
  const endLabel = endedAt ? formatZonedInput(endedAt, timeZone) : null;
  const selectableAreas = lifeAreas.filter((area) => area.archivedAt == null || area.id === lifeAreaId);
  const clock = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(new Date(iso));

  const offsetLabel = (instant: Date) =>
    new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'shortOffset', hour: '2-digit', minute: '2-digit' }).format(instant);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setConflicts([]);
    if ((startResolved?.status === 'ambiguous' && !startChoice) || (endResolved?.status === 'ambiguous' && !endChoice)) {
      setError(t('errors.AMBIGUOUS_LOCAL_TIME'));
      return;
    }
    if (startResolved?.status === 'nonexistent' || endResolved?.status === 'nonexistent') {
      setError(t('errors.NONEXISTENT_LOCAL_TIME'));
      return;
    }
    if (!title.trim() || !lifeAreaId || !startedAt || !endedAt || durationMs <= 0) {
      setError(t('errors.INVALID_INTERVAL'));
      return;
    }
    if (endedAt.getTime() > Date.now() + 5_000) {
      setError(t('errors.ENDED_IN_FUTURE'));
      return;
    }
    setSaving(true);
    const body = {
      title: title.trim(),
      description: description.trim(),
      lifeAreaId,
      projectId: projectId || null,
      taskId: taskId || null,
      weekLocalTaskId: taskId ? null : weekLocalTaskId || null,
      timeZone,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      idempotencyKey: createIdempotencyKey(),
    };
    try {
      if (entry) await updateManualEntry(entry.id, body);
      else await createManualEntry(body);
      onSaved(startDate);
      onOpenChange(false);
    } catch (caught) {
      if (caught instanceof TimeTrackingClientError && caught.code === 'INTERVAL_OVERLAP') {
        setConflicts(caught.conflicts);
        setError(t('errors.INTERVAL_OVERLAP'));
      } else {
        setError(timeTrackingErrorText(t, caught));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-6 py-5 text-left">
          <DialogTitle>{entry ? t('editTime') : t('addTime')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          <TimeEntryFields
            idPrefix="manual"
            value={{ ...draft, lifeAreaId }}
            entry={entry}
            localTaskTitle={weekLocalTaskId ? entry?.taskTitleSnapshot || initialDraft?.title : undefined}
            lifeAreas={selectableAreas}
            onChange={(next) => {
              setDraft(next);
              if (next.taskId || next.projectId) setWeekLocalTaskId('');
            }}
          />
          {!taskId && !weekLocalTaskId && !entry?.taskId && entry?.taskTitleSnapshot ? (
            <p className="text-xs text-muted-foreground">{t('missingTask', { title: entry.taskTitleSnapshot })}</p>
          ) : null}

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {(['range', 'duration'] as const).map((option) => (
              <Button key={option} type="button" size="sm" aria-pressed={mode === option} variant="ghost" className={mode === option ? 'bg-background shadow-sm' : 'text-muted-foreground'} onClick={() => {
                if (option === mode) return;
                if (option === 'duration' && durationMs > 0) {
                  const total = Math.max(1, Math.round(durationMs / 60_000));
                  setHours(String(Math.floor(total / 60)));
                  setMinutes(String(total % 60));
                } else if (option === 'range' && endLabel) {
                  setEndDate(endLabel.date);
                  setEndTime(endLabel.time);
                  setEndChoice(null);
                }
                setMode(option);
              }}>
                {option === 'range' ? t('modeRange') : t('modeDuration')}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3">
            <div className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              {t('startDate')}
              <TrackerDate label={t('startDate')} value={startDate} onChange={(next) => {
                if (startDate === endDate) {
                  setEndDate(next);
                  setEndChoice(null);
                }
                setStartDate(next);
                setStartChoice(null);
              }} />
            </div>
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              {t('startTime')}
              <Input type="time" className="text-foreground shadow-none" value={startTime} required onChange={(event) => { setStartTime(event.target.value); setStartChoice(null); }} />
            </label>
            {mode === 'range' ? (
              <>
                <div className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  {t('endDate')}
                  <TrackerDate label={t('endDate')} value={endDate} onChange={(next) => {
                    setEndDate(next);
                    setEndChoice(null);
                  }} />
                </div>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  {t('endTime')}
                  <Input type="time" className="text-foreground shadow-none" value={endTime} required onChange={(event) => { setEndTime(event.target.value); setEndChoice(null); }} />
                </label>
              </>
            ) : (
              <>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  {t('hours')}
                  <Input type="number" min={0} max={168} value={hours} onChange={(event) => setHours(event.target.value)} />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  {t('minutes')}
                  <Input type="number" min={0} max={59} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
                </label>
              </>
            )}
          </div>
          {startResolved?.status === 'ambiguous' ? (
            <ChoiceRow label={t('ambiguousStart')} options={startResolved.options} value={startChoice} onChange={setStartChoice} format={offsetLabel} />
          ) : null}
          {endResolved?.status === 'ambiguous' ? (
            <ChoiceRow label={t('ambiguousEnd')} options={endResolved.options} value={endChoice} onChange={setEndChoice} format={offsetLabel} />
          ) : null}
          {startResolved?.status === 'nonexistent' || endResolved?.status === 'nonexistent' ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">{t('errors.NONEXISTENT_LOCAL_TIME')}</p>
          ) : null}
          {durationMs > 0 && endLabel ? (
            <p className="text-sm">
              {t('computedDuration', { time: formatElapsed(durationMs) })}
              {mode === 'duration' && ` · ${t('computedEnd', { date: endLabel.date, time: endLabel.time })}`}
            </p>
          ) : null}
          <details open={Boolean(entry?.description)}>
            <summary className="cursor-pointer text-sm text-muted-foreground">{t('description')}</summary>
            <Textarea className="mt-2" aria-label={t('description')} value={description} maxLength={4000} rows={2} onChange={(event) => setDescription(event.target.value)} />
          </details>
          {conflicts.length > 0 ? (
            <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
              <p>{t('overlapHint')}</p>
              <ul className="space-y-1">
                {conflicts.map((conflict) => (
                  <li key={conflict.id}>
                    {conflict.title}
                    {' · '}
                    {clock(conflict.startedAt)}
                    {' – '}
                    {conflict.endedAt ? clock(conflict.endedAt) : t('activeEntry')}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" loading={saving} disabled={!title.trim() || !lifeAreaId}>
            {t('save')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ChoiceRow({
  label,
  options,
  value,
  onChange,
  format,
}: {
  label: string;
  options: Date[];
  value: ClockChoice;
  onChange: (value: ClockChoice) => void;
  format: (instant: Date) => string;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={value === 'earlier' ? 'default' : 'outline'} onClick={() => onChange('earlier')}>
          {format(options[0])}
        </Button>
        <Button type="button" size="sm" variant={value === 'later' ? 'default' : 'outline'} onClick={() => onChange('later')}>
          {format(options[options.length - 1])}
        </Button>
      </div>
    </div>
  );
}
