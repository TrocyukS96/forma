import {
  addCalendarDays,
  calendarDateOfInstant,
  isRealIsoDate,
  isValidTimeZone,
} from '@/shared/lib/planner/calendar-date';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

export const DAILY_REVIEW_COMMENT_MAX = 5000;

export const DAILY_REVIEW_REASONS = [
  'OVERPLANNING',
  'UNPLANNED_EVENTS',
  'UNDERESTIMATED_COMPLEXITY',
  'LOW_ENERGY',
  'DISTRACTIONS',
  'PRIORITY_CHANGED',
  'EXTERNAL_DEPENDENCY',
  'OTHER',
] as const;

export type DailyReviewReasonCode = (typeof DAILY_REVIEW_REASONS)[number];

const REASON_SET = new Set<string>(DAILY_REVIEW_REASONS);

export type DayPhase = 'future' | 'current' | 'past';

export type ReviewTaskSource = 'GLOBAL' | 'LOCAL';

export type ReviewTaskStatus = 'PLANNED' | 'COMPLETED' | 'INCOMPLETE' | 'TRANSFERRED' | 'REMOVED';

export type CompletionTone = 'empty' | 'low' | 'mid' | 'high' | 'complete';

export interface ReviewTaskState {
  sourceType: ReviewTaskSource;
  sourceTaskId: string;
  titleSnapshot: string;
  projectIdSnapshot: string | null;
  projectNameSnapshot: string | null;
  prioritySnapshot: string | null;
  status: ReviewTaskStatus;
  plannedAt: string;
  completedAt: string | null;
  transferredAt: string | null;
  transferredToDate: string | null;
  removedAt: string | null;
}

export interface ReviewTaskSnapshot {
  sourceType: ReviewTaskSource;
  sourceTaskId: string;
  titleSnapshot: string;
  projectIdSnapshot?: string | null;
  projectNameSnapshot?: string | null;
  prioritySnapshot?: string | null;
}

export interface ReviewStats {
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  transferredCount: number;
  removedCount: number;
  completionPercentage: number | null;
}

export type PlanEvent =
  | { type: 'enter'; task: ReviewTaskSnapshot; completed: boolean; now: string }
  | {
      type: 'leave';
      sourceType: ReviewTaskSource;
      sourceTaskId: string;
      destinationDate: string | null;
      now: string;
    }
  | { type: 'complete'; sourceType: ReviewTaskSource; sourceTaskId: string; now: string }
  | { type: 'reopen'; sourceType: ReviewTaskSource; sourceTaskId: string }
  | { type: 'rename'; sourceType: ReviewTaskSource; sourceTaskId: string; title: string }
  | { type: 'remove'; sourceType: ReviewTaskSource; sourceTaskId: string; now: string }
  | { type: 'detach'; sourceType: ReviewTaskSource; sourceTaskId: string; now: string };

export function calendarDayPhase(date: string, today: string): DayPhase {
  if (!isRealIsoDate(date) || !isRealIsoDate(today)) {
    throw new PlannerHttpError('INVALID_DATE', 400);
  }
  if (date < today) return 'past';
  if (date > today) return 'future';
  return 'current';
}

export function shouldFinalizeReview(reviewDate: string, today: string): boolean {
  return calendarDayPhase(reviewDate, today) === 'past';
}

/** Plan changes count as history only for the day that has started and is not over. */
export function shouldRecordPlanChange(date: string | null, today: string): boolean {
  return date === today;
}

export function weekCalendarDayKeys(
  dateFrom: string | Date | null | undefined,
  dateTo: string | Date | null | undefined,
  timeZone: string
): string[] {
  if (!dateFrom || !dateTo || !isValidTimeZone(timeZone)) return [];
  const from = calendarDateOfInstant(new Date(dateFrom), timeZone);
  const to = calendarDateOfInstant(new Date(dateTo), timeZone);
  if (!from || !to) return [];
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  const keys: string[] = [];
  let cursor = start;
  for (let guard = 0; guard < 31 && cursor <= end; guard += 1) {
    keys.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return keys;
}

export function calendarDateToDb(isoDate: string): Date {
  if (!isRealIsoDate(isoDate)) throw new PlannerHttpError('INVALID_DATE', 400);
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function dbDateToCalendar(value: Date): string {
  const iso = value.toISOString().slice(0, 10);
  if (!isRealIsoDate(iso)) throw new PlannerHttpError('INVALID_DATE', 400);
  return iso;
}

export function completionPercentageOf(completedCount: number, plannedCount: number): number | null {
  if (plannedCount <= 0) return null;
  const ratio = (Math.max(0, completedCount) / plannedCount) * 100;
  return Math.min(100, Math.max(0, Math.round(ratio)));
}

export function dailyReviewStats(tasks: Array<Pick<ReviewTaskState, 'status'>>): ReviewStats {
  const plannedCount = tasks.length;
  const completedCount = Math.min(
    plannedCount,
    tasks.filter((task) => task.status === 'COMPLETED').length
  );
  const transferredCount = tasks.filter((task) => task.status === 'TRANSFERRED').length;
  const removedCount = tasks.filter((task) => task.status === 'REMOVED').length;
  return {
    plannedCount,
    completedCount,
    incompleteCount: Math.max(0, plannedCount - completedCount),
    transferredCount,
    removedCount,
    completionPercentage: completionPercentageOf(completedCount, plannedCount),
  };
}

export function completionTone(percentage: number | null): CompletionTone {
  if (percentage === null) return 'empty';
  if (percentage >= 100) return 'complete';
  if (percentage >= 70) return 'high';
  if (percentage >= 40) return 'mid';
  return 'low';
}

export function isCompletedEarly(
  completedAt: string | null | undefined,
  reviewDate: string,
  timeZone: string
): boolean {
  if (!completedAt || !isRealIsoDate(reviewDate) || !isValidTimeZone(timeZone)) return false;
  const completedOn = calendarDateOfInstant(new Date(completedAt), timeZone);
  return Boolean(completedOn && completedOn < reviewDate);
}

export function normalizeDailyReviewComment(value: unknown): string {
  if (typeof value !== 'string') throw new PlannerHttpError('INVALID_COMMENT', 400);
  if (value.length > DAILY_REVIEW_COMMENT_MAX) throw new PlannerHttpError('COMMENT_TOO_LONG', 400);
  return value;
}

export function normalizeDailyReviewReasons(value: unknown): DailyReviewReasonCode[] {
  if (!Array.isArray(value)) throw new PlannerHttpError('INVALID_REASONS', 400);
  const seen = new Set<string>();
  const reasons: DailyReviewReasonCode[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !REASON_SET.has(item)) {
      throw new PlannerHttpError('INVALID_REASONS', 400);
    }
    if (seen.has(item)) continue;
    seen.add(item);
    reasons.push(item as DailyReviewReasonCode);
  }
  return reasons;
}

function sameTask(task: ReviewTaskState, sourceType: ReviewTaskSource, sourceTaskId: string): boolean {
  return task.sourceType === sourceType && task.sourceTaskId === sourceTaskId;
}

function snapshotOf(task: ReviewTaskSnapshot, now: string, completed: boolean): ReviewTaskState {
  return {
    sourceType: task.sourceType,
    sourceTaskId: task.sourceTaskId,
    titleSnapshot: task.titleSnapshot,
    projectIdSnapshot: task.projectIdSnapshot ?? null,
    projectNameSnapshot: task.projectNameSnapshot ?? null,
    prioritySnapshot: task.prioritySnapshot ?? null,
    status: completed ? 'COMPLETED' : 'PLANNED',
    plannedAt: now,
    completedAt: completed ? now : null,
    transferredAt: null,
    transferredToDate: null,
    removedAt: null,
  };
}

function leaveTask(task: ReviewTaskState, destinationDate: string | null, now: string): ReviewTaskState {
  if (destinationDate === null) {
    return {
      ...task,
      status: 'REMOVED',
      removedAt: now,
      transferredAt: null,
      transferredToDate: null,
      completedAt: null,
    };
  }
  return {
    ...task,
    status: 'TRANSFERRED',
    transferredAt: now,
    transferredToDate: destinationDate,
    removedAt: null,
    completedAt: null,
  };
}

export function applyDailyPlanEvent(
  tasks: ReviewTaskState[],
  event: PlanEvent,
  reviewStatus: 'OPEN' | 'CLOSED' = 'OPEN'
): ReviewTaskState[] {
  if (reviewStatus === 'CLOSED') return tasks;

  if (event.type === 'enter') {
    const index = tasks.findIndex((task) => sameTask(task, event.task.sourceType, event.task.sourceTaskId));
    if (index === -1) return [...tasks, snapshotOf(event.task, event.now, event.completed)];
    const current = tasks[index];
    const next: ReviewTaskState = {
      ...current,
      titleSnapshot: event.task.titleSnapshot,
      projectIdSnapshot: event.task.projectIdSnapshot ?? null,
      projectNameSnapshot: event.task.projectNameSnapshot ?? null,
      prioritySnapshot: event.task.prioritySnapshot ?? current.prioritySnapshot,
      status: event.completed ? 'COMPLETED' : 'PLANNED',
      completedAt: event.completed ? (current.completedAt ?? event.now) : null,
      transferredAt: null,
      transferredToDate: null,
      removedAt: null,
    };
    return tasks.map((task, taskIndex) => (taskIndex === index ? next : task));
  }

  if (event.type === 'detach') {
    return tasks.map((task) => {
      if (!sameTask(task, event.sourceType, event.sourceTaskId)) return task;
      if (task.status !== 'PLANNED' && task.status !== 'INCOMPLETE') return task;
      return leaveTask(task, null, event.now);
    });
  }

  if (event.type === 'leave' || event.type === 'remove') {
    return tasks.map((task) => {
      if (!sameTask(task, event.sourceType, event.sourceTaskId)) return task;
      const destination = event.type === 'remove' ? null : event.destinationDate;
      return leaveTask(task, destination, event.now);
    });
  }

  if (event.type === 'complete') {
    return tasks.map((task) => {
      if (!sameTask(task, event.sourceType, event.sourceTaskId)) return task;
      if (task.status === 'TRANSFERRED' || task.status === 'REMOVED' || task.status === 'COMPLETED') {
        return task;
      }
      return { ...task, status: 'COMPLETED', completedAt: task.completedAt ?? event.now };
    });
  }

  if (event.type === 'reopen') {
    return tasks.map((task) => {
      if (!sameTask(task, event.sourceType, event.sourceTaskId) || task.status !== 'COMPLETED') return task;
      return { ...task, status: 'PLANNED', completedAt: null };
    });
  }

  return tasks.map((task) => {
    if (!sameTask(task, event.sourceType, event.sourceTaskId)) return task;
    return { ...task, titleSnapshot: event.title };
  });
}

export function finalizeReviewTasks(tasks: ReviewTaskState[]): ReviewTaskState[] {
  return tasks.map((task) =>
    task.status === 'PLANNED' || task.status === 'INCOMPLETE'
      ? { ...task, status: 'INCOMPLETE' }
      : task
  );
}

export interface DaySummaryInput {
  date: string;
  phase: DayPhase;
  historicalDataAvailable: boolean;
  plannedCount: number | null;
  completedCount: number | null;
  incompleteCount: number | null;
  hasComment: boolean;
}

export interface WeekSummary {
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  completionPercentage: number | null;
  historicalDayCount: number;
  unavailableDayCount: number;
  preliminary: boolean;
}

export function summarizeWeek(days: DaySummaryInput[]): WeekSummary {
  const historical = days.filter(
    (day) => day.phase === 'past' && day.historicalDataAvailable && day.plannedCount !== null
  );
  const plannedCount = historical.reduce((total, day) => total + (day.plannedCount ?? 0), 0);
  const completedCount = historical.reduce((total, day) => total + (day.completedCount ?? 0), 0);
  const incompleteCount = historical.reduce((total, day) => total + (day.incompleteCount ?? 0), 0);
  const current = days.some((day) => day.phase === 'current');
  const future = days.some((day) => day.phase === 'future');
  return {
    plannedCount,
    completedCount,
    incompleteCount,
    completionPercentage: completionPercentageOf(completedCount, plannedCount),
    historicalDayCount: historical.length,
    unavailableDayCount: days.filter((day) => day.phase === 'past' && !day.historicalDataAvailable).length,
    preliminary: current || future || days.some((day) => day.phase === 'past' && !day.historicalDataAvailable),
  };
}
