'use client';

import type {
  DailyReviewDaySummary,
  DailyReviewDetail,
  DailyReviewReasonCode,
  DailyReviewTaskView,
  WeekDailyReviewSummary,
} from '@/entities/daily-review/model/types';
import { DAILY_REVIEW_REASONS } from '@/entities/daily-review/model/types';
import {
  getDailyReviewByIdRequest,
  getDailyReviewRequest,
  updateDailyReviewByIdRequest,
  updateDailyReviewNotesRequest,
} from '@/entities/daily-review/api/daily-review-client';
import { Link } from '@/i18n/routing';
import { browserTimeZone } from '@/shared/lib/planner/calendar-date';
import { completionTone, type CompletionTone } from '@/shared/lib/planner/daily-review-rules';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Textarea } from '@/shared/ui/textarea';
import { cn } from '@/shared/lib/utils';
import { Check, Circle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { toast } from 'react-toastify';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const BAR: Record<CompletionTone, string> = {
  empty: 'bg-muted-foreground/30',
  low: 'bg-rose-800/65 dark:bg-rose-300/70',
  mid: 'bg-amber-700/80 dark:bg-amber-300/75',
  high: 'bg-emerald-800/75 dark:bg-emerald-300/75',
  complete: 'bg-emerald-700 dark:bg-emerald-300',
};

const TEXT: Record<CompletionTone, string> = {
  empty: 'text-muted-foreground',
  low: 'text-rose-900 dark:text-rose-200',
  mid: 'text-amber-900 dark:text-amber-200',
  high: 'text-emerald-900 dark:text-emerald-200',
  complete: 'text-emerald-900 dark:text-emerald-200',
};

export interface DailyReviewReferenceTask {
  id: string;
  title: string;
  sourceType: 'GLOBAL' | 'LOCAL';
  projectName?: string | null;
  completed: boolean;
}

function stopDrag(event: PointerEvent) {
  event.stopPropagation();
}

function formatCalendarDate(iso: string, locale: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  const formatted = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  return formatted.charAt(0).toLocaleUpperCase(locale) + formatted.slice(1);
}

function formatClock(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

function weekdayKey(iso: string): (typeof WEEKDAY_KEYS)[number] {
  const [year, month, day] = iso.split('-').map(Number);
  return WEEKDAY_KEYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? 'mon';
}

function PercentBar({ value }: { value: number | null }) {
  const tone = completionTone(value);
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
    >
      <div className={cn('h-full rounded-full', BAR[tone])} style={{ width: `${value ?? 0}%` }} />
    </div>
  );
}

export function DayProgress({ day }: { day: DailyReviewDaySummary }) {
  const t = useTranslations('tasks');
  if (day.phase === 'past' && !day.historicalDataAvailable) {
    return <p className="text-xs text-muted-foreground">{t('dailyReview.historyUnavailable')}</p>;
  }
  if (day.completionPercentage === null) {
    return <p className="text-xs text-muted-foreground">{t('dailyReview.noTasks')}</p>;
  }
  return (
    <div className="space-y-1">
      <PercentBar value={day.completionPercentage} />
      <p className={cn('text-xs tabular-nums', TEXT[completionTone(day.completionPercentage)])}>
        {day.completionPercentage}%
        <span className="ml-2 text-muted-foreground">
          {t('dailyReview.completedOf', {
            completed: day.completedCount ?? 0,
            planned: day.plannedCount ?? 0,
          })}
        </span>
      </p>
    </div>
  );
}

export function DayReviewButton({ day, onOpen }: { day: DailyReviewDaySummary; onOpen: () => void }) {
  const t = useTranslations('tasks');
  const tone = completionTone(day.completionPercentage);
  let detail = t('dailyReview.noTasks');
  if (day.phase === 'past' && !day.historicalDataAvailable) detail = t('dailyReview.historyUnavailable');
  else if (day.phase === 'future' && (day.plannedCount ?? 0) > 0) {
    detail = t('dailyReview.plannedTasks', { count: day.plannedCount ?? 0 });
  } else if (day.phase === 'current' && (day.plannedCount ?? 0) > 0) detail = t('dailyReview.dayContinues');
  else if (day.phase === 'past' && day.historicalDataAvailable && (day.plannedCount ?? 0) > 0) {
    detail = t('dailyReview.completedOf', {
      completed: day.completedCount ?? 0,
      planned: day.plannedCount ?? 0,
    });
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerDown={stopDrag}
      className="w-full rounded-lg border border-border/70 bg-background/70 px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center justify-between gap-2 text-xs font-medium">
        <span>{t('dailyReview.open')}</span>
        {(day.completionPercentage !== null && (day.historicalDataAvailable || day.phase !== 'past')) ? (
          <span className={cn('tabular-nums', TEXT[tone])}>{day.completionPercentage}%</span>
        ) : null}
      </span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
      {day.hasComment ? <span className="mt-0.5 block text-xs text-muted-foreground">{t('dailyReview.commentAdded')}</span> : null}
    </button>
  );
}

function TaskLine({ task, locale }: { task: DailyReviewTaskView; locale: string }) {
  const t = useTranslations('tasks');
  const done = task.status === 'COMPLETED';
  let outcome = t('dailyReview.notCompleted');
  if (done && task.completedEarly) outcome = t('dailyReview.completedEarly');
  else if (task.status === 'TRANSFERRED') {
    outcome = task.transferredToDate
      ? t('dailyReview.transferredTo', { date: formatCalendarDate(task.transferredToDate, locale) })
      : t('dailyReview.transferredLabel');
  } else if (task.status === 'REMOVED') outcome = t('dailyReview.removed');
  else if (done && task.completedAt) outcome = formatClock(task.completedAt, locale);

  return (
    <li className="flex min-w-0 gap-2 py-1.5">
      {done ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
      <div className="min-w-0">
        <p className="break-words text-sm">{task.title}</p>
        <p className="break-words text-xs text-muted-foreground">
          {outcome}
          {task.projectName ? (
            <>
              {' · '}
              {task.projectId && task.sourceExists ? (
                <Link href={`/projects/${task.projectId}`} className="underline-offset-2 hover:underline">
                  {task.projectName}
                </Link>
              ) : (
                task.projectName
              )}
            </>
          ) : null}
          {' · '}
          {task.sourceType === 'LOCAL' ? t('dailyReview.localTask') : t('dailyReview.globalTask')}
          {!task.sourceExists && !task.preliminary ? ` · ${t('dailyReview.deletedTask')}` : ''}
        </p>
      </div>
    </li>
  );
}

export function WeekDailySummary({
  days,
  week,
  onOpenDay,
}: {
  days: DailyReviewDaySummary[];
  week: WeekDailyReviewSummary;
  onOpenDay: (date: string) => void;
}) {
  const t = useTranslations('tasks');
  const current = days.find((day) => day.phase === 'current');
  return (
    <details open className="rounded-xl border border-border/70 bg-card/60 p-3">
      <summary className="cursor-pointer text-sm font-semibold">{t('weekSummary.title')}</summary>
      <div className="mt-3 space-y-3">
        {week.plannedCount > 0 ? (
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">{t('weekSummary.planned')}</dt><dd className="tabular-nums">{week.plannedCount}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t('weekSummary.completed')}</dt><dd className="tabular-nums">{week.completedCount}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t('weekSummary.incomplete')}</dt><dd className="tabular-nums">{week.incompleteCount}</dd></div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('weekSummary.efficiency')}</dt>
              <dd className={cn('tabular-nums', TEXT[completionTone(week.completionPercentage)])}>
                {week.completionPercentage === null ? '—' : `${week.completionPercentage}%`}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">{t('weekSummary.noClosedDays')}</p>
        )}
        {week.preliminary ? <p className="text-xs text-muted-foreground">{t('weekSummary.preliminary')}</p> : null}
        <p className="text-xs text-muted-foreground">
          {t('weekSummary.historicalDays', { count: week.historicalDayCount })}
          {week.unavailableDayCount > 0 ? ` · ${t('weekSummary.unavailableDays', { count: week.unavailableDayCount })}` : ''}
        </p>
        {current && current.historicalDataAvailable && (current.plannedCount ?? 0) > 0 ? (
          <p className="text-sm">
            {t('weekSummary.todayLine', { completed: current.completedCount ?? 0, planned: current.plannedCount ?? 0 })}
          </p>
        ) : null}
        <ul className="space-y-1">
          {days.map((day) => (
            <li key={day.date}>
              <button
                type="button"
                onClick={() => onOpenDay(day.date)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{t(`weekdays.${weekdayKey(day.date)}`)}</span>
                <span className="truncate text-xs text-muted-foreground">{dayLine(day, t)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function dayLine(day: DailyReviewDaySummary, t: ReturnType<typeof useTranslations<'tasks'>>): string {
  if (day.phase === 'future') return t('weekSummary.future');
  if (day.phase === 'current') return t('weekSummary.current');
  if (!day.historicalDataAvailable) return t('dailyReview.historyUnavailable');
  if ((day.plannedCount ?? 0) === 0) return t('dailyReview.noTasks');
  const comment = day.hasComment ? t('weekSummary.commentYes') : t('weekSummary.commentNo');
  return `${day.completionPercentage ?? 0}% — ${comment}`;
}

export function DailyReviewDialog({
  columnId = '',
  reviewId = null,
  date,
  open,
  refreshToken,
  referenceTasks,
  onOpenChange,
  onSaved,
}: {
  columnId?: string;
  reviewId?: string | null;
  date: string | null;
  open: boolean;
  refreshToken: number;
  referenceTasks: DailyReviewReferenceTask[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const t = useTranslations('tasks');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const [detail, setDetail] = useState<DailyReviewDetail | null>(null);
  const [comment, setComment] = useState('');
  const [reasons, setReasons] = useState<DailyReviewReasonCode[]>([]);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [showReasons, setShowReasons] = useState(false);

  useEffect(() => {
    if (!open || (!date && !reviewId)) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    setError(null);
    const request = reviewId
      ? getDailyReviewByIdRequest(reviewId, browserTimeZone())
      : getDailyReviewRequest(columnId, date as string, browserTimeZone());
    request
      .then((next) => {
        if (cancelled) return;
        setDetail(next);
        if (!dirtyRef.current) {
          setComment(next.comment);
          setReasons(next.reasons);
          setShowReasons(next.reasons.length > 0 || (next.completionPercentage ?? 100) < 100);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, date, columnId, reviewId, refreshToken]);

  const requestClose = (next: boolean) => {
    if (!next && dirty) {
      setConfirmClose(true);
      return;
    }
    onOpenChange(next);
  };

  const save = async () => {
    if ((!date && !reviewId) || !detail?.canEditNotes || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = reviewId
        ? await updateDailyReviewByIdRequest(reviewId, { comment, reasons })
        : await updateDailyReviewNotesRequest(columnId, date as string, { comment, reasons });
      setDetail(saved);
      setComment(saved.comment);
      setReasons(saved.reasons);
      setDirty(false);
      toast.success(t('dailyReview.saved'));
      onSaved();
    } catch {
      setError(t('dailyReview.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const completed = detail?.tasks.filter((task) => task.status === 'COMPLETED') ?? [];
  const incomplete = detail?.tasks.filter((task) => task.status !== 'COMPLETED') ?? [];
  const tone = completionTone(detail?.completionPercentage ?? null);

  return (
    <>
      <Dialog open={open} onOpenChange={requestClose}>
        <DialogContent className="max-h-[85vh] overflow-x-hidden overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('dailyReview.title')}</DialogTitle>
            <DialogDescription>{(detail?.date ?? date) ? formatCalendarDate((detail?.date ?? date) as string, locale) : ''}</DialogDescription>
            {detail && !detail.weekAvailable && detail.weekTitle ? (
              <p className="text-xs text-muted-foreground">{t('analytics.notes.deletedWeek')} · {detail.weekTitle}</p>
            ) : null}
          </DialogHeader>
          {loading ? <p className="text-sm text-muted-foreground">{t('dailyReview.loading')}</p> : null}
          {loadError ? <p className="text-sm text-destructive">{t('dailyReview.loadError')}</p> : null}
          {detail && !loading ? (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {detail.phase === 'current'
                  ? t('dailyReview.dayContinues')
                  : detail.phase === 'past' && !detail.historicalDataAvailable
                    ? t('dailyReview.historyUnavailable')
                    : detail.phase === 'past'
                      ? t('dailyReview.dayClosed')
                      : t('dailyReview.futurePlan')}
              </p>
              {detail.historicalDataAvailable || detail.phase !== 'past' ? (
                <div className="flex items-center gap-4">
                  <p className={cn('text-4xl font-semibold tabular-nums', TEXT[tone])}>
                    {detail.completionPercentage === null ? '—' : `${detail.completionPercentage}%`}
                  </p>
                  <dl className="space-y-0.5 text-sm">
                    <div className="flex justify-between gap-4"><dt>{t('dailyReview.plannedLabel')}</dt><dd className="tabular-nums">{detail.plannedCount ?? 0}</dd></div>
                    <div className="flex justify-between gap-4"><dt>{t('dailyReview.completedLabel')}</dt><dd className="tabular-nums">{detail.completedCount ?? 0}</dd></div>
                    <div className="flex justify-between gap-4"><dt>{t('dailyReview.incompleteLabel')}</dt><dd className="tabular-nums">{detail.incompleteCount ?? 0}</dd></div>
                    {(detail.transferredCount ?? 0) > 0 ? (
                      <div className="flex justify-between gap-4"><dt>{t('dailyReview.transferredLabel')}</dt><dd className="tabular-nums">{detail.transferredCount}</dd></div>
                    ) : null}
                    {(detail.removedCount ?? 0) > 0 ? (
                      <div className="flex justify-between gap-4"><dt>{t('dailyReview.removedLabel')}</dt><dd className="tabular-nums">{detail.removedCount}</dd></div>
                    ) : null}
                  </dl>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm">{t('dailyReview.referenceHint')}</p>
                  <ul>
                    {referenceTasks.map((task) => (
                      <li key={task.id} className="break-words py-1 text-sm">
                        {task.title}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {task.completed ? t('dailyReview.completedLabel') : t('dailyReview.notCompleted')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {detail.plannedCount === 0 && (detail.historicalDataAvailable || detail.phase !== 'past') ? (
                <p className="text-sm text-muted-foreground">{t('dailyReview.noTasks')}</p>
              ) : null}
              {completed.length > 0 ? (
                <section>
                  <h3 className="text-sm font-medium">{t('dailyReview.completedTasks')}</h3>
                  <ul>{completed.map((task) => <TaskLine key={task.id} task={task} locale={locale} />)}</ul>
                </section>
              ) : null}
              {incomplete.length > 0 ? (
                <section>
                  <h3 className="text-sm font-medium">{t('dailyReview.incompleteTasks')}</h3>
                  <ul>{incomplete.map((task) => <TaskLine key={task.id} task={task} locale={locale} />)}</ul>
                </section>
              ) : null}
              {detail.canEditNotes ? (
                <>
                  {showReasons ? (
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium">{t('dailyReview.reasonsTitle')}</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {DAILY_REVIEW_REASONS.map((reason) => {
                          const selected = reasons.includes(reason);
                          return (
                            <button
                              key={reason}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => {
                                setDirty(true);
                                setReasons((current) =>
                                  current.includes(reason) ? current.filter((item) => item !== reason) : [...current, reason]
                                );
                              }}
                              className={cn(
                                'rounded-full border px-2.5 py-1 text-xs',
                                selected ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'
                              )}
                            >
                              {t(`dailyReview.reasons.${reason}`)}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowReasons(true)}>
                      {t('dailyReview.showReasons')}
                    </Button>
                  )}
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium">{t('dailyReview.commentLabel')}</span>
                    <Textarea
                      value={comment}
                      onChange={(event) => {
                        setComment(event.target.value);
                        setDirty(true);
                      }}
                      placeholder={t('dailyReview.commentPlaceholder')}
                      maxLength={5000}
                      rows={5}
                      className="min-h-28 whitespace-pre-wrap break-words"
                    />
                  </label>
                  <p className="text-xs text-muted-foreground">{t('dailyReview.saveHint')}</p>
                  {error ? <p className="text-sm text-destructive">{error}</p> : null}
                </>
              ) : null}
            </div>
          ) : null}
          {detail?.canEditNotes ? (
            <DialogFooter>
              <Button type="button" onClick={() => void save()} disabled={saving || loading}>
                {saving ? t('dailyReview.saving') : t('dailyReview.save')}
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('dailyReview.discardTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('dailyReview.discardDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDirty(false);
                setConfirmClose(false);
                onOpenChange(false);
              }}
            >
              {t('dailyReview.discardConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
