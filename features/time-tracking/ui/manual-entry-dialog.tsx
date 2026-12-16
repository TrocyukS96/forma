'use client';

import {
  createIdempotencyKey,
  createManualEntry,
  TimeTrackingClientError,
  updateManualEntry,
} from '@/entities/time-tracking/api/time-tracking-client';
import { useServerPlannerOptions } from '@/features/time-tracking/model/use-server-planner-options';
import { timeTrackingErrorText } from '@/features/time-tracking/model/time-tracking-provider';
import { lifeAreaName, timeFieldClass } from '@/features/time-tracking/ui/time-entry-fields';
import {
  browserTimeZone,
  formatZonedInput,
  resolveZonedDateTime,
  type ZonedDateTimeResolution,
} from '@/shared/lib/planner/calendar-date';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { formatElapsed } from '@/shared/lib/time-tracking/time-entry-stats';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { cn } from '@/shared/lib/utils';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

type IntervalMode = 'range' | 'duration';
type ClockChoice = 'earlier' | 'later' | null;

interface ManualEntryDialogProps {
  open: boolean;
  entry?: TimeEntryView | null;
  lifeAreas: LifeAreaView[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

function choiceInstant(resolved: ZonedDateTimeResolution, choice: ClockChoice): Date | null {
  if (resolved.status === 'ok') return resolved.instant;
  if (resolved.status === 'ambiguous' && choice) {
    return choice === 'earlier' ? resolved.options[0] : resolved.options[resolved.options.length - 1];
  }
  return null;
}

export function ManualEntryDialog({ open, entry, lifeAreas, onOpenChange, onSaved }: ManualEntryDialogProps) {
  const t = useTranslations('timeTracker');
  const locale = useLocale();
  const planner = useServerPlannerOptions(open);
  const timeZone = useSyncExternalStore(() => () => undefined, () => browserTimeZone(), () => 'UTC');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [lifeAreaId, setLifeAreaId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [weekLocalTaskId, setWeekLocalTaskId] = useState('');
  const [mode, setMode] = useState<IntervalMode>('range');
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endDate, setEndDate] = useState('');
  const [endTime, setEndTime] = useState('10:00');
  const [hours, setHours] = useState('1');
  const [minutes, setMinutes] = useState('0');
  const [startChoice, setStartChoice] = useState<ClockChoice>(null);
  const [endChoice, setEndChoice] = useState<ClockChoice>(null);
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState<TimeEntryView[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const zone = browserTimeZone();
    const start = entry ? formatZonedInput(new Date(entry.startedAt), zone) : null;
    const end = entry?.endedAt ? formatZonedInput(new Date(entry.endedAt), zone) : null;
    setTitle(entry?.title ?? '');
    setDescription(entry?.description ?? '');
    setLifeAreaId(entry?.lifeAreaId ?? '');
    setProjectId(entry?.projectId ?? '');
    setTaskId(entry?.taskId ?? '');
    setWeekLocalTaskId(entry?.weekLocalTaskId ?? '');
    setMode('range');
    setStartDate(start?.date ?? '');
    setStartTime(start?.time ?? '09:00');
    setEndDate(end?.date ?? start?.date ?? '');
    setEndTime(end?.time ?? '10:00');
    setHours('1');
    setMinutes('0');
    setStartChoice(null);
    setEndChoice(null);
    setError('');
    setConflicts([]);
    setSaving(false);
  }, [entry, open]);

  useEffect(() => {
    if (!open || entry || lifeAreaId) return;
    const first = lifeAreas.find((area) => area.archivedAt == null);
    if (first) setLifeAreaId(first.id);
  }, [entry, lifeAreaId, lifeAreas, open]);

  const startResolved = startDate && startTime ? resolveZonedDateTime(startDate, startTime, timeZone) : null;
  const endResolved = mode === 'range' && endDate && endTime ? resolveZonedDateTime(endDate, endTime, timeZone) : null;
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
  const visibleTasks = projectId ? planner.tasks.filter((task) => task.projectId === projectId) : planner.tasks;
  const looseProjects = planner.projects.filter((project) => !project.folderId);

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
    if (!title.trim() || !lifeAreaId || !startedAt || !endedAt || durationMs <= 0) {
      setError(t('errors.INVALID_INTERVAL'));
      return;
    }
    if (startResolved?.status === 'ambiguous' && !startChoice) {
      setError(t('errors.AMBIGUOUS_LOCAL_TIME'));
      return;
    }
    if (startResolved?.status === 'nonexistent' || endResolved?.status === 'nonexistent') {
      setError(t('errors.NONEXISTENT_LOCAL_TIME'));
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
      onSaved();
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
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100vh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b px-6 py-5 text-left">
          <DialogTitle>{entry ? t('editTime') : t('addTime')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4 overflow-y-auto px-6 py-5">
          <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
            {t('activity')}
            <Input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} required />
          </label>
          <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
            {t('description')}
            <Textarea value={description} maxLength={4000} rows={2} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t('lifeArea')}</p>
            <div className="flex flex-wrap gap-1.5">
              {selectableAreas.map((area) => {
                const selected = lifeAreaId === area.id;
                return (
                  <button
                    key={area.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setLifeAreaId(area.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs',
                      selected ? 'border-transparent text-white' : 'border-border'
                    )}
                    style={selected ? { backgroundColor: area.color } : undefined}
                  >
                    <span className="size-2 rounded-full" style={{ backgroundColor: area.color }} />
                    {lifeAreaName(area, t as (key: string) => string)}
                    {area.archivedAt ? ` · ${t('archived')}` : ''}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('project')}
              <select className={timeFieldClass} value={projectId} onChange={(event) => {
                const next = event.target.value;
                const task = planner.tasks.find((item) => item.id === taskId);
                setProjectId(next);
                if (task && task.projectId !== next) setTaskId('');
                if (next) setWeekLocalTaskId('');
              }}>
                <option value="">{t('noProject')}</option>
                {entry?.projectId && !planner.projects.some((project) => project.id === entry.projectId) ? (
                  <option value={entry.projectId}>{entry.projectTitleSnapshot || entry.projectId}</option>
                ) : null}
                {looseProjects.map((project) => (
                  <option key={project.id} value={project.id}>{project.title}</option>
                ))}
                {planner.folders.map((folder) => {
                  const grouped = planner.projects.filter((project) => project.folderId === folder.id);
                  if (grouped.length === 0) return null;
                  return (
                    <optgroup key={folder.id} label={folder.title}>
                      {grouped.map((project) => (
                        <option key={project.id} value={project.id}>{project.title}</option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </label>
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('task')}
              <select className={timeFieldClass} value={taskId} onChange={(event) => {
                const next = event.target.value;
                const task = planner.tasks.find((item) => item.id === next);
                setTaskId(next);
                if (task?.projectId) setProjectId(task.projectId);
                if (next) setWeekLocalTaskId('');
                if (!title.trim() && task) setTitle(task.title);
              }}>
                <option value="">{t('noTask')}</option>
                {entry?.taskId && !planner.tasks.some((task) => task.id === entry.taskId) ? (
                  <option value={entry.taskId}>{entry.taskTitleSnapshot || entry.taskId}</option>
                ) : null}
                {visibleTasks.map((task) => (
                  <option key={task.id} value={task.id}>{task.title}</option>
                ))}
              </select>
            </label>
          </div>
          {!taskId && entry?.taskTitleSnapshot && entry.weekLocalTaskId ? (
            <p className="text-xs text-muted-foreground">{t('keptTask', { title: entry.taskTitleSnapshot })}</p>
          ) : null}
          {!taskId && !entry?.taskId && entry?.taskTitleSnapshot ? (
            <p className="text-xs text-muted-foreground">{t('missingTask', { title: entry.taskTitleSnapshot })}</p>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            {(['range', 'duration'] as const).map((option) => (
              <Button key={option} type="button" variant={mode === option ? 'default' : 'outline'} onClick={() => setMode(option)}>
                {option === 'range' ? t('modeRange') : t('modeDuration')}
              </Button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('startDate')}
              <Input type="date" value={startDate} required onChange={(event) => { setStartDate(event.target.value); setStartChoice(null); }} />
            </label>
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('startTime')}
              <Input type="time" value={startTime} required onChange={(event) => { setStartTime(event.target.value); setStartChoice(null); }} />
            </label>
            {mode === 'range' ? (
              <>
                <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
                  {t('endDate')}
                  <Input type="date" value={endDate} required onChange={(event) => { setEndDate(event.target.value); setEndChoice(null); }} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
                  {t('endTime')}
                  <Input type="time" value={endTime} required onChange={(event) => { setEndTime(event.target.value); setEndChoice(null); }} />
                </label>
              </>
            ) : (
              <>
                <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
                  {t('hours')}
                  <Input type="number" min={0} max={168} value={hours} onChange={(event) => setHours(event.target.value)} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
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
              {' · '}
              {t('computedEnd', { date: endLabel.date, time: endLabel.time })}
            </p>
          ) : null}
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
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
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
