import { rolloverWeekPlans } from './week-rollover';
import { Prisma, type DailyReviewReason } from '@prisma/client';
import type {
  DailyReviewDetail,
  DailyReviewDaySummary,
  DailyReviewTaskView,
  WeekDailyReviews,
} from '@/entities/daily-review/model/types';
import { prisma } from '@/shared/lib/db';
import { addCalendarDays, calendarDateOfInstant, requireTimeZone } from '@/shared/lib/planner/calendar-date';
import {
  applyDailyPlanEvent,
  calendarDateToDb,
  calendarDayPhase,
  dailyReviewStats,
  dbDateToCalendar,
  type ReviewStats,
  finalizeReviewTasks,
  isCompletedEarly,
  normalizeDailyReviewComment,
  normalizeDailyReviewReasons,
  shouldFinalizeReview,
  shouldRecordPlanChange,
  summarizeWeek,
  weekCalendarDayKeys,
  type PlanEvent,
  type ReviewTaskSnapshot,
  type ReviewTaskState,
} from '@/shared/lib/planner/daily-review-rules';
import { isPrismaErrorCode, PlannerHttpError } from '@/shared/lib/planner/planner-error';
import { allowedPlacementTaskIds, keyToPlannedDate, plannedDateToKey } from '@/shared/lib/planner/week-board';

type Tx = Prisma.TransactionClient;

export interface DailyReviewClock {
  now?: Date;
  timeZone?: string;
}

interface ResolvedClock {
  now: Date;
  timeZone: string;
  today: string;
}

interface WeekColumnRef {
  id: string;
  userId: string;
  title: string;
  kind: string;
  dateFrom: Date | null;
  dateTo: Date | null;
  archivedAt: Date | null;
}

export interface TrackedLocalTask {
  id: string;
  title: string;
  priority: string;
  status: string;
  plannedDate: Date | null;
}

interface ReviewRow {
  id: string;
  userId: string;
  weekColumnIdSnapshot: string;
  date: Date;
  timeZone: string;
  status: 'OPEN' | 'CLOSED';
  historyAvailable: boolean;
  planSeeded: boolean;
  comment: string;
  reasons: DailyReviewReason[];
  closedAt: Date | null;
}

interface AssignmentSnapshot {
  sourceType: 'GLOBAL' | 'LOCAL';
  sourceTaskId: string;
  title: string;
  projectId: string | null;
  projectName: string | null;
  priority: string | null;
  completed: boolean;
  completedAt: Date | null;
}

const reviewUnique = (userId: string, weekColumnId: string, isoDate: string) => ({
  userId_weekColumnIdSnapshot_date: {
    userId,
    weekColumnIdSnapshot: weekColumnId,
    date: calendarDateToDb(isoDate),
  },
});

export function resolveDailyReviewClock(input?: DailyReviewClock): ResolvedClock {
  const now = input?.now && !Number.isNaN(input.now.getTime()) ? input.now : new Date();
  let timeZone = 'UTC';
  const requested = input?.timeZone?.trim();
  if (requested) {
    try {
      timeZone = requireTimeZone(requested);
    } catch {
      throw new PlannerHttpError('INVALID_TIME_ZONE', 400);
    }
  }
  const today = calendarDateOfInstant(now, timeZone);
  if (!today) throw new PlannerHttpError('INVALID_TIME_ZONE', 400);
  return { now, timeZone, today };
}

function assertCalendarDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new PlannerHttpError('INVALID_DATE', 400);
  return value;
}

async function ownedWeek(userId: string, columnId: string): Promise<WeekColumnRef> {
  const column = await prisma.taskColumn.findFirst({ where: { id: columnId, userId } });
  if (!column || column.kind !== 'week') throw new PlannerHttpError('Week not found', 404);
  return column;
}

function dayKeysOf(column: WeekColumnRef, timeZone: string): string[] {
  return weekCalendarDayKeys(column.dateFrom, column.dateTo, timeZone);
}

function mapTask(row: {
  sourceType: 'GLOBAL' | 'LOCAL';
  sourceTaskId: string;
  titleSnapshot: string;
  projectIdSnapshot: string | null;
  projectNameSnapshot: string | null;
  prioritySnapshot: string | null;
  status: ReviewTaskState['status'];
  plannedAt: Date;
  completedAt: Date | null;
  transferredAt: Date | null;
  transferredToDate: Date | null;
  removedAt: Date | null;
}): ReviewTaskState {
  return {
    sourceType: row.sourceType,
    sourceTaskId: row.sourceTaskId,
    titleSnapshot: row.titleSnapshot,
    projectIdSnapshot: row.projectIdSnapshot,
    projectNameSnapshot: row.projectNameSnapshot,
    prioritySnapshot: row.prioritySnapshot,
    status: row.status,
    plannedAt: row.plannedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    transferredAt: row.transferredAt?.toISOString() ?? null,
    transferredToDate: row.transferredToDate ? dbDateToCalendar(row.transferredToDate) : null,
    removedAt: row.removedAt?.toISOString() ?? null,
  };
}

function taskWrite(reviewId: string, task: ReviewTaskState) {
  const data = {
    titleSnapshot: task.titleSnapshot,
    projectIdSnapshot: task.projectIdSnapshot,
    projectNameSnapshot: task.projectNameSnapshot,
    prioritySnapshot: task.prioritySnapshot,
    status: task.status,
    plannedAt: new Date(task.plannedAt),
    completedAt: task.completedAt ? new Date(task.completedAt) : null,
    transferredAt: task.transferredAt ? new Date(task.transferredAt) : null,
    transferredToDate: task.transferredToDate ? calendarDateToDb(task.transferredToDate) : null,
    removedAt: task.removedAt ? new Date(task.removedAt) : null,
  };
  return {
    where: {
      dailyReviewId_sourceType_sourceTaskId: {
        dailyReviewId: reviewId,
        sourceType: task.sourceType,
        sourceTaskId: task.sourceTaskId,
      },
    },
    create: { dailyReviewId: reviewId, sourceType: task.sourceType, sourceTaskId: task.sourceTaskId, ...data },
    update: data,
  };
}

async function lockReview(tx: Tx, reviewId: string) {
  await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "DailyReview" WHERE "id" = ${reviewId} FOR UPDATE`;
}

function taskIdentity(task: ReviewTaskState): string {
  return `${task.sourceType}:${task.sourceTaskId}`;
}

function sameReviewTask(left: ReviewTaskState, right: ReviewTaskState): boolean {
  return left.status === right.status
    && left.titleSnapshot === right.titleSnapshot
    && left.projectIdSnapshot === right.projectIdSnapshot
    && left.projectNameSnapshot === right.projectNameSnapshot
    && left.prioritySnapshot === right.prioritySnapshot
    && left.plannedAt === right.plannedAt
    && left.completedAt === right.completedAt
    && left.transferredAt === right.transferredAt
    && left.transferredToDate === right.transferredToDate
    && left.removedAt === right.removedAt;
}

async function writeOpenTasks(tx: Tx, reviewId: string, previous: ReviewTaskState[], tasks: ReviewTaskState[]) {
  const before = new Map(previous.map((task) => [taskIdentity(task), task]));
  for (const task of tasks) {
    const prior = before.get(taskIdentity(task));
    if (prior && sameReviewTask(prior, task)) continue;
    await tx.dailyReviewTask.upsert(taskWrite(reviewId, task));
  }
  const stats = dailyReviewStats(tasks);
  await tx.dailyReview.updateMany({
    where: { id: reviewId, status: 'OPEN' },
    data: stats,
  });
}

async function loadTasks(tx: Tx, reviewId: string): Promise<ReviewTaskState[]> {
  const rows = await tx.dailyReviewTask.findMany({
    where: { dailyReviewId: reviewId },
    orderBy: [{ plannedAt: 'asc' }, { sourceTaskId: 'asc' }],
  });
  return rows.map(mapTask);
}

function reviewToday(review: { date: Date; timeZone: string }, now: Date): string | null {
  return calendarDateOfInstant(now, review.timeZone);
}

async function finalizeReviewRow(tx: Tx, review: ReviewRow, now: Date) {
  const today = reviewToday(review, now);
  if (!today || !shouldFinalizeReview(dbDateToCalendar(review.date), today)) return;
  await lockReview(tx, review.id);
  const fresh = await tx.dailyReview.findUnique({ where: { id: review.id } });
  if (!fresh || fresh.status !== 'OPEN') return;
  const current = await loadTasks(tx, review.id);
  const next = finalizeReviewTasks(current);
  for (let index = 0; index < next.length; index += 1) {
    if (next[index].status === current[index]?.status) continue;
    await tx.dailyReviewTask.update({
      where: {
        dailyReviewId_sourceType_sourceTaskId: {
          dailyReviewId: review.id,
          sourceType: next[index].sourceType,
          sourceTaskId: next[index].sourceTaskId,
        },
      },
      data: { status: next[index].status },
    });
  }
  const stats = dailyReviewStats(next);
  await tx.dailyReview.updateMany({
    where: { id: review.id, status: 'OPEN' },
    data: { status: 'CLOSED', closedAt: now, ...stats },
  });
}

async function finalizeOpenReviews(tx: Tx, userId: string, weekColumnId: string | undefined, source: { sourceType: 'GLOBAL' | 'LOCAL'; sourceTaskId: string } | undefined, now: Date) {
  const reviews = await tx.dailyReview.findMany({
    where: {
      userId,
      status: 'OPEN',
      ...(weekColumnId ? { weekColumnIdSnapshot: weekColumnId } : {}),
      ...(source ? { tasks: { some: source } } : {}),
    },
  });
  for (const review of reviews) {
    await finalizeReviewRow(tx, review, now);
  }
}

async function applyToCurrentDay(tx: Tx, userId: string, weekColumnId: string, isoDate: string, event: PlanEvent, now: Date) {
  const review = await tx.dailyReview.findUnique({ where: reviewUnique(userId, weekColumnId, isoDate) });
  if (!review || review.status !== 'OPEN' || !review.historyAvailable) return;
  const today = reviewToday(review, now);
  if (!today || dbDateToCalendar(review.date) !== today) return;
  await lockReview(tx, review.id);
  const fresh = await tx.dailyReview.findUnique({ where: { id: review.id } });
  if (!fresh || fresh.status !== 'OPEN' || !fresh.historyAvailable) return;
  const current = await loadTasks(tx, review.id);
  const next = applyDailyPlanEvent(current, event, 'OPEN');
  await writeOpenTasks(tx, review.id, current, next);
}

async function columnAssignments(userId: string, column: WeekColumnRef, isoDate: string): Promise<AssignmentSnapshot[]> {
  if (!keyToPlannedDate(isoDate)) return [];
  const [locals, placements, taskRows, columnRows] = await Promise.all([
    prisma.weekLocalTask.findMany({ where: { userId, weekColumnId: column.id } }),
    prisma.weekTaskPlacement.findMany({ where: { userId, weekColumnId: column.id } }),
    prisma.task.findMany({ where: { userId } }),
    prisma.taskColumn.findMany({ where: { userId }, select: { id: true, legacyKey: true } }),
  ]);
  const allowed = allowedPlacementTaskIds(taskRows, columnRows, column.id, userId);
  const projects = await prisma.project.findMany({
    where: { userId, id: { in: taskRows.flatMap((task) => (task.projectId ? [task.projectId] : [])) } },
    select: { id: true, title: true },
  });
  const projectNames = new Map(projects.map((project) => [project.id, project.title]));
  const tasks = new Map(taskRows.map((task) => [task.id, task]));
  const assigned: AssignmentSnapshot[] = [];

  for (const local of locals) {
    if (plannedDateToKey(local.plannedDate) !== isoDate) continue;
    assigned.push({
      sourceType: 'LOCAL',
      sourceTaskId: local.id,
      title: local.title,
      projectId: null,
      projectName: null,
      priority: local.priority,
      completed: local.status === 'done',
      completedAt: null,
    });
  }

  for (const placement of placements) {
    if (!allowed.has(placement.taskId) || plannedDateToKey(placement.plannedDate) !== isoDate) continue;
    const task = tasks.get(placement.taskId);
    if (!task) continue;
    assigned.push({
      sourceType: 'GLOBAL',
      sourceTaskId: task.id,
      title: task.title,
      projectId: task.projectId,
      projectName: task.projectId ? (projectNames.get(task.projectId) ?? null) : null,
      priority: task.priority,
      completed: task.completed,
      completedAt: task.completedAt,
    });
  }

  return assigned;
}

function observedCompletion(completedAt: Date | null, completed: boolean, now: Date): string | null {
  if (!completed) return null;
  if (!completedAt || completedAt.getTime() > now.getTime()) return now.toISOString();
  return completedAt.toISOString();
}

async function seedReview(reviewId: string, userId: string, column: WeekColumnRef, clock: ResolvedClock) {
  const assigned = await columnAssignments(userId, column, clock.today);
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.dailyReview.findUnique({ where: { id: reviewId } });
    if (!fresh || fresh.planSeeded || fresh.status !== 'OPEN' || !fresh.historyAvailable) return;
    await lockReview(tx, reviewId);
    const locked = await tx.dailyReview.findUnique({ where: { id: reviewId } });
    if (!locked || locked.planSeeded || locked.status !== 'OPEN') return;
    const states: ReviewTaskState[] = assigned.map((item) => ({
      sourceType: item.sourceType,
      sourceTaskId: item.sourceTaskId,
      titleSnapshot: item.title,
      projectIdSnapshot: item.projectId,
      projectNameSnapshot: item.projectName,
      prioritySnapshot: item.priority,
      status: item.completed ? 'COMPLETED' : 'PLANNED',
      plannedAt: clock.now.toISOString(),
      completedAt: observedCompletion(item.completedAt, item.completed, clock.now),
      transferredAt: null,
      transferredToDate: null,
      removedAt: null,
    }));
    for (const state of states) {
      await tx.dailyReviewTask.upsert({
        ...taskWrite(reviewId, state),
        update: { updatedAt: clock.now },
      });
    }
    const stored = await loadTasks(tx, reviewId);
    await tx.dailyReview.update({
      where: { id: reviewId },
      data: { planSeeded: true, ...dailyReviewStats(stored) },
    });
  }, { timeout: 20_000 });
}

export async function ensureCurrentDayPlan(userId: string, column: WeekColumnRef, clock: ResolvedClock) {
  if (column.archivedAt) return null;
  const days = dayKeysOf(column, clock.timeZone);
  if (!days.includes(clock.today)) return null;
  const existing = await prisma.dailyReview.findUnique({ where: reviewUnique(userId, column.id, clock.today) });
  if (existing) {
    if (existing.historyAvailable && existing.status === 'OPEN' && !existing.planSeeded) {
      await seedReview(existing.id, userId, column, clock);
    }
    return existing;
  }

  const competitors = await prisma.dailyReview.findMany({
    where: {
      userId,
      date: calendarDateToDb(clock.today),
      historyAvailable: true,
      NOT: { weekColumnIdSnapshot: column.id },
    },
  });
  if (competitors.length > 0) {
    const candidate = competitors.length === 1 ? competitors[0] : null;
    if (candidate && candidate.status === 'OPEN' && candidate.weekColumnId === null) {
      try {
        const adopted = await prisma.dailyReview.update({
          where: { id: candidate.id },
          data: {
            weekColumnId: column.id,
            weekColumnIdSnapshot: column.id,
            weekTitleSnapshot: column.title,
            weekDateFrom: calendarDateToDb(days[0]),
            weekDateTo: calendarDateToDb(days[days.length - 1]),
            timeZone: clock.timeZone,
          },
        });
        if (adopted.historyAvailable && adopted.status === 'OPEN' && !adopted.planSeeded) {
          await seedReview(adopted.id, userId, column, clock);
        }
        return adopted;
      } catch (error) {
        if (!isPrismaErrorCode(error, 'P2002')) throw error;
        return prisma.dailyReview.findUnique({ where: reviewUnique(userId, column.id, clock.today) });
      }
    }
    return null;
  }

  try {
    const created = await prisma.dailyReview.create({
      data: {
        userId,
        weekColumnId: column.id,
        weekColumnIdSnapshot: column.id,
        weekTitleSnapshot: column.title,
        weekDateFrom: calendarDateToDb(days[0]),
        weekDateTo: calendarDateToDb(days[days.length - 1]),
        date: calendarDateToDb(clock.today),
        timeZone: clock.timeZone,
        status: 'OPEN',
        historyAvailable: true,
        planSeeded: false,
        comment: '',
        reasons: [],
      },
    });
    await seedReview(created.id, userId, column, clock);
    return created;
  } catch (error) {
    if (!isPrismaErrorCode(error, 'P2002')) throw error;
    const winner = await prisma.dailyReview.findUnique({ where: reviewUnique(userId, column.id, clock.today) });
    if (winner && winner.historyAvailable && winner.status === 'OPEN' && !winner.planSeeded) {
      await seedReview(winner.id, userId, column, clock);
    }
    return winner;
  }
}

async function ensureTodayForColumn(userId: string, columnId: string, clock: ResolvedClock) {
  const column = await prisma.taskColumn.findFirst({ where: { id: columnId, userId } });
  if (!column || column.kind !== 'week') return;
  await ensureCurrentDayPlan(userId, column, clock);
}

export async function ensurePlansTouchingGlobalTask(userId: string, taskId: string, clock: ResolvedClock) {
  const placements = await prisma.weekTaskPlacement.findMany({
    where: { userId, taskId },
    include: { weekColumn: true },
  });
  for (const placement of placements) {
    if (plannedDateToKey(placement.plannedDate) !== clock.today) continue;
    if (placement.weekColumn.kind !== 'week' || placement.weekColumn.archivedAt) continue;
    await ensureCurrentDayPlan(userId, placement.weekColumn, clock);
  }
}

function localSnapshot(task: TrackedLocalTask): ReviewTaskSnapshot {
  return {
    sourceType: 'LOCAL',
    sourceTaskId: task.id,
    titleSnapshot: task.title,
    prioritySnapshot: task.priority,
    projectIdSnapshot: null,
    projectNameSnapshot: null,
  };
}

export async function recordLocalTaskChange(
  tx: Tx,
  input: {
    userId: string;
    weekColumnId: string;
    before: TrackedLocalTask | null;
    after: TrackedLocalTask | null;
    clock: ResolvedClock;
  }
) {
  await finalizeOpenReviews(tx, input.userId, input.weekColumnId, undefined, input.clock.now);
  const from = input.before ? plannedDateToKey(input.before.plannedDate) : null;
  const to = input.after ? plannedDateToKey(input.after.plannedDate) : null;
  const now = input.clock.now.toISOString();

  if (!input.after && input.before && from && shouldRecordPlanChange(from, input.clock.today)) {
    await applyToCurrentDay(tx, input.userId, input.weekColumnId, from, {
      type: 'remove',
      sourceType: 'LOCAL',
      sourceTaskId: input.before.id,
      now,
    }, input.clock.now);
    return;
  }

  if (!input.after || !input.before) {
    if (input.after && to && shouldRecordPlanChange(to, input.clock.today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, to, {
        type: 'enter',
        task: localSnapshot(input.after),
        completed: input.after.status === 'done',
        now,
      }, input.clock.now);
    }
    return;
  }

  if (from !== to) {
    if (from && shouldRecordPlanChange(from, input.clock.today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, from, {
        type: 'leave',
        sourceType: 'LOCAL',
        sourceTaskId: input.before.id,
        destinationDate: to,
        now,
      }, input.clock.now);
    }
    if (to && shouldRecordPlanChange(to, input.clock.today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, to, {
        type: 'enter',
        task: localSnapshot(input.after),
        completed: input.after.status === 'done',
        now,
      }, input.clock.now);
    }
    return;
  }

  if (!to || !shouldRecordPlanChange(to, input.clock.today)) return;
  if (input.before.title !== input.after.title) {
    await applyToCurrentDay(tx, input.userId, input.weekColumnId, to, {
      type: 'rename',
      sourceType: 'LOCAL',
      sourceTaskId: input.after.id,
      title: input.after.title,
    }, input.clock.now);
  }
  if (input.before.status !== input.after.status) {
    await applyToCurrentDay(tx, input.userId, input.weekColumnId, to, input.after.status === 'done'
      ? { type: 'complete', sourceType: 'LOCAL', sourceTaskId: input.after.id, now }
      : input.before.status === 'done'
        ? { type: 'reopen', sourceType: 'LOCAL', sourceTaskId: input.after.id }
        : { type: 'rename', sourceType: 'LOCAL', sourceTaskId: input.after.id, title: input.after.title }, input.clock.now);
  }
}

export async function recordLayoutChanges(
  tx: Tx,
  input: {
    userId: string;
    weekColumnId: string;
    clock: ResolvedClock;
    locals: Array<TrackedLocalTask & { fromDate: string | null; toDate: string | null }>;
    placements: Array<{ taskId: string; fromDate: string | null; toDate: string | null }>;
  }
) {
  await finalizeOpenReviews(tx, input.userId, input.weekColumnId, undefined, input.clock.now);
  const now = input.clock.now.toISOString();
  const today = input.clock.today;

  for (const local of input.locals) {
    if (local.fromDate === local.toDate) continue;
    if (shouldRecordPlanChange(local.fromDate, today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, local.fromDate as string, {
        type: 'leave',
        sourceType: 'LOCAL',
        sourceTaskId: local.id,
        destinationDate: local.toDate,
        now,
      }, input.clock.now);
    }
    if (shouldRecordPlanChange(local.toDate, today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, local.toDate as string, {
        type: 'enter',
        task: localSnapshot(local),
        completed: local.status === 'done',
        now,
      }, input.clock.now);
    }
  }

  const entering = input.placements.filter((item) => item.fromDate !== item.toDate && shouldRecordPlanChange(item.toDate, today));
  const taskIds = entering.map((item) => item.taskId);
  const taskRows = taskIds.length
    ? await tx.task.findMany({
        where: { userId: input.userId, id: { in: taskIds } },
        include: { project: { select: { title: true } } },
      })
    : [];
  const tasks = new Map(taskRows.map((task) => [task.id, task]));

  for (const placement of input.placements) {
    if (placement.fromDate === placement.toDate) continue;
    if (shouldRecordPlanChange(placement.fromDate, today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, placement.fromDate as string, {
        type: 'leave',
        sourceType: 'GLOBAL',
        sourceTaskId: placement.taskId,
        destinationDate: placement.toDate,
        now,
      }, input.clock.now);
    }
    const task = tasks.get(placement.taskId);
    if (task && shouldRecordPlanChange(placement.toDate, today)) {
      await applyToCurrentDay(tx, input.userId, input.weekColumnId, placement.toDate as string, {
        type: 'enter',
        task: {
          sourceType: 'GLOBAL',
          sourceTaskId: task.id,
          titleSnapshot: task.title,
          projectIdSnapshot: task.projectId,
          projectNameSnapshot: task.project?.title ?? null,
          prioritySnapshot: task.priority,
        },
        completed: task.completed,
        now,
      }, input.clock.now);
    }
  }
}

async function mutateCurrentCopies(
  tx: Tx,
  userId: string,
  sourceType: 'GLOBAL' | 'LOCAL',
  sourceTaskId: string,
  eventFor: (reviewDate: string) => PlanEvent | null,
  now: Date
) {
  const reviews = await tx.dailyReview.findMany({
    where: {
      userId,
      status: 'OPEN',
      historyAvailable: true,
      tasks: { some: { sourceType, sourceTaskId } },
    },
  });
  for (const review of reviews) {
    const today = reviewToday(review, now);
    const date = dbDateToCalendar(review.date);
    if (!today || date !== today) continue;
    const event = eventFor(date);
    if (!event) continue;
    await applyToCurrentDay(tx, userId, review.weekColumnIdSnapshot, date, event, now);
  }
}

export async function recordGlobalTaskChange(
  tx: Tx,
  input: {
    userId: string;
    taskId: string;
    clock: ResolvedClock;
    completedBefore: boolean;
    completedAfter: boolean;
    titleBefore: string;
    titleAfter: string;
  }
) {
  await finalizeOpenReviews(tx, input.userId, undefined, { sourceType: 'GLOBAL', sourceTaskId: input.taskId }, input.clock.now);
  const now = input.clock.now.toISOString();
  if (input.titleBefore !== input.titleAfter) {
    await mutateCurrentCopies(tx, input.userId, 'GLOBAL', input.taskId, () => ({
      type: 'rename',
      sourceType: 'GLOBAL',
      sourceTaskId: input.taskId,
      title: input.titleAfter,
    }), input.clock.now);
  }
  if (input.completedBefore === input.completedAfter) return;
  await mutateCurrentCopies(tx, input.userId, 'GLOBAL', input.taskId, () => (
    input.completedAfter
      ? { type: 'complete', sourceType: 'GLOBAL', sourceTaskId: input.taskId, now }
      : { type: 'reopen', sourceType: 'GLOBAL', sourceTaskId: input.taskId }
  ), input.clock.now);
}

export async function recordGlobalTaskRemoval(
  tx: Tx,
  userId: string,
  taskId: string,
  clock: ResolvedClock,
  options?: { preserveCompleted?: boolean }
) {
  await finalizeOpenReviews(tx, userId, undefined, { sourceType: 'GLOBAL', sourceTaskId: taskId }, clock.now);
  await mutateCurrentCopies(tx, userId, 'GLOBAL', taskId, () => (
    options?.preserveCompleted
      ? { type: 'detach', sourceType: 'GLOBAL', sourceTaskId: taskId, now: clock.now.toISOString() }
      : { type: 'remove', sourceType: 'GLOBAL', sourceTaskId: taskId, now: clock.now.toISOString() }
  ), clock.now);
}

export async function finalizeOverdueDailyReviews(userId: string, weekColumnId: string, clockInput?: DailyReviewClock) {
  const clock = resolveDailyReviewClock(clockInput);
  await prisma.$transaction(async (tx) => {
    await finalizeOpenReviews(tx, userId, weekColumnId, undefined, clock.now);
  }, { timeout: 20_000 });
}

export async function finalizeOpenReviewsInRange(
  userId: string,
  dateFrom: string,
  dateTo: string,
  clockInput?: DailyReviewClock
) {
  const clock = resolveDailyReviewClock(clockInput);
  if (dateFrom > dateTo) return;
  const yesterday = addCalendarDays(clock.today, -1);
  if (dateFrom > yesterday) return;
  const cappedTo = dateTo < yesterday ? dateTo : yesterday;
  await prisma.$transaction(async (tx) => {
    const reviews = await tx.dailyReview.findMany({
      where: {
        userId,
        status: 'OPEN',
        date: { gte: calendarDateToDb(dateFrom), lte: calendarDateToDb(cappedTo) },
      },
    });
    for (const review of reviews) {
      await finalizeReviewRow(tx, review, clock.now);
    }
  }, { timeout: 20_000 });
}

/** Marks unfinished tasks on the started day as removed when their week column is about to disappear. */
export async function releaseCurrentDayPlacements(userId: string, weekColumnId: string, clockInput?: DailyReviewClock) {
  const clock = resolveDailyReviewClock(clockInput);
  await prisma.$transaction(async (tx) => {
    const review = await tx.dailyReview.findUnique({ where: reviewUnique(userId, weekColumnId, clock.today) });
    if (!review || review.status !== 'OPEN' || !review.historyAvailable) return;
    const today = reviewToday(review, clock.now);
    if (!today || dbDateToCalendar(review.date) !== today) return;
    await lockReview(tx, review.id);
    const fresh = await tx.dailyReview.findUnique({ where: { id: review.id } });
    if (!fresh || fresh.status !== 'OPEN' || !fresh.historyAvailable) return;
    const current = await loadTasks(tx, review.id);
    let next = current;
    for (const task of current) {
      if (task.status !== 'PLANNED' && task.status !== 'INCOMPLETE') continue;
      next = applyDailyPlanEvent(next, {
        type: 'detach',
        sourceType: task.sourceType,
        sourceTaskId: task.sourceTaskId,
        now: clock.now.toISOString(),
      }, 'OPEN');
    }
    await writeOpenTasks(tx, review.id, current, next);
  }, { timeout: 20_000 });
}

function emptyCounts() {
  return {
    plannedCount: null,
    completedCount: null,
    incompleteCount: null,
    transferredCount: null,
    removedCount: null,
    completionPercentage: null,
  };
}

function summaryFromStats(
  date: string,
  phase: DailyReviewDaySummary['phase'],
  historicalDataAvailable: boolean,
  stats: ReturnType<typeof dailyReviewStats> | null,
  hasComment: boolean,
  hasReasons: boolean,
  closedAt: string | null
): DailyReviewDaySummary {
  return {
    date,
    phase,
    historicalDataAvailable,
    plannedCount: stats?.plannedCount ?? null,
    completedCount: stats?.completedCount ?? null,
    incompleteCount: stats?.incompleteCount ?? null,
    transferredCount: stats?.transferredCount ?? null,
    removedCount: stats?.removedCount ?? null,
    completionPercentage: stats?.completionPercentage ?? null,
    hasComment,
    hasReasons,
    closedAt,
  };
}

async function readWeek(userId: string, column: WeekColumnRef, clock: ResolvedClock): Promise<WeekDailyReviews> {
  const days = dayKeysOf(column, clock.timeZone);
  const [reviews, locals, placements, taskRows, columnRows] = await Promise.all([
    prisma.dailyReview.findMany({
      where: { userId, weekColumnIdSnapshot: column.id },
      include: { tasks: true },
    }),
    prisma.weekLocalTask.findMany({ where: { userId, weekColumnId: column.id } }),
    prisma.weekTaskPlacement.findMany({ where: { userId, weekColumnId: column.id } }),
    prisma.task.findMany({ where: { userId }, select: { id: true, userId: true, columnId: true, type: true, completed: true } }),
    prisma.taskColumn.findMany({ where: { userId }, select: { id: true, legacyKey: true } }),
  ]);
  const allowed = allowedPlacementTaskIds(taskRows, columnRows, column.id, userId);
  const completedByTask = new Map(taskRows.map((task) => [task.id, task.completed]));
  const reviewByDate = new Map(reviews.map((review) => [dbDateToCalendar(review.date), review]));

  const summaries = days.map((date) => {
    const phase = calendarDayPhase(date, clock.today);
    const review = reviewByDate.get(date);
    const hasComment = Boolean(review?.comment.trim());
    const hasReasons = Boolean(review && review.reasons.length > 0);
    const closedAt = review?.closedAt?.toISOString() ?? null;

    if (review?.historyAvailable && (phase !== 'future')) {
      return summaryFromStats(date, phase, true, dailyReviewStats(review.tasks.map(mapTask)), hasComment, hasReasons, closedAt);
    }

    if (phase === 'past') {
      return summaryFromStats(date, phase, false, null, hasComment, hasReasons, closedAt);
    }

    const lane = [
      ...locals.filter((local) => plannedDateToKey(local.plannedDate) === date).map((local) => ({
        status: local.status === 'done' ? 'COMPLETED' as const : 'PLANNED' as const,
      })),
      ...placements
        .filter((placement) => allowed.has(placement.taskId) && plannedDateToKey(placement.plannedDate) === date)
        .map((placement) => ({ status: completedByTask.get(placement.taskId) ? 'COMPLETED' as const : 'PLANNED' as const })),
    ];
    return summaryFromStats(date, phase, false, dailyReviewStats(lane), hasComment, hasReasons, closedAt);
  });

  return {
    timeZone: clock.timeZone,
    today: clock.today,
    days: summaries,
    week: summarizeWeek(summaries),
  };
}

async function prepareWeek(userId: string, column: WeekColumnRef, clock: ResolvedClock) {
  if (!column.archivedAt) await rolloverWeekPlans(userId, clock);
  await ensureCurrentDayPlan(userId, column, clock);
  await prisma.$transaction(async (tx) => {
    await finalizeOpenReviews(tx, userId, column.id, undefined, clock.now);
  }, { timeout: 20_000 });
}

export async function getWeekDailyReviews(userId: string, columnId: string, clockInput?: DailyReviewClock): Promise<WeekDailyReviews> {
  const clock = resolveDailyReviewClock(clockInput);
  const column = await ownedWeek(userId, columnId);
  await prepareWeek(userId, column, clock);
  return readWeek(userId, column, clock);
}

function toTaskView(
  task: ReviewTaskState,
  id: string,
  reviewDate: string,
  timeZone: string,
  preliminary: boolean,
  sourceExists: boolean
): DailyReviewTaskView {
  return {
    id,
    sourceType: task.sourceType,
    sourceTaskId: task.sourceTaskId,
    title: task.titleSnapshot,
    projectId: task.projectIdSnapshot,
    projectName: task.projectNameSnapshot,
    priority: task.prioritySnapshot,
    status: task.status,
    completedAt: task.completedAt,
    transferredToDate: task.transferredToDate,
    completedEarly: task.status === 'COMPLETED' && isCompletedEarly(task.completedAt, reviewDate, timeZone),
    preliminary,
    sourceExists,
  };
}

export async function getDailyReview(
  userId: string,
  columnId: string,
  date: string,
  clockInput?: DailyReviewClock
): Promise<DailyReviewDetail> {
  const clock = resolveDailyReviewClock(clockInput);
  const isoDate = assertCalendarDate(date);
  const column = await ownedWeek(userId, columnId);
  const days = dayKeysOf(column, clock.timeZone);
  if (!days.includes(isoDate)) throw new PlannerHttpError('DATE_OUTSIDE_WEEK', 400);
  await prepareWeek(userId, column, clock);
  const phase = calendarDayPhase(isoDate, clock.today);
  const review = await prisma.dailyReview.findUnique({
    where: reviewUnique(userId, column.id, isoDate),
    include: { tasks: { orderBy: [{ plannedAt: 'asc' }, { sourceTaskId: 'asc' }] } },
  });

  let tasks: DailyReviewTaskView[] = [];
  let stats: ReviewStats | ReturnType<typeof emptyCounts> = emptyCounts();
  let historicalDataAvailable = false;
  if (review?.historyAvailable && phase !== 'future') {
    historicalDataAvailable = true;
    const states = review.tasks.map(mapTask);
    const computed = dailyReviewStats(states);
    stats = computed;
    const globalIds = states.filter((task) => task.sourceType === 'GLOBAL').map((task) => task.sourceTaskId);
    const localIds = states.filter((task) => task.sourceType === 'LOCAL').map((task) => task.sourceTaskId);
    const [globals, locals] = await Promise.all([
      globalIds.length ? prisma.task.findMany({ where: { userId, id: { in: globalIds } }, select: { id: true } }) : [],
      localIds.length ? prisma.weekLocalTask.findMany({ where: { userId, id: { in: localIds } }, select: { id: true } }) : [],
    ]);
    const existing = new Set([...globals.map((task) => `GLOBAL:${task.id}`), ...locals.map((task) => `LOCAL:${task.id}`)]);
    tasks = review.tasks.map((row, index) =>
      toTaskView(states[index], row.id, isoDate, review.timeZone, false, existing.has(`${row.sourceType}:${row.sourceTaskId}`))
    );
  } else if (phase !== 'past') {
    const assigned = await columnAssignments(userId, column, isoDate);
    const states: ReviewTaskState[] = assigned.map((item) => ({
      sourceType: item.sourceType,
      sourceTaskId: item.sourceTaskId,
      titleSnapshot: item.title,
      projectIdSnapshot: item.projectId,
      projectNameSnapshot: item.projectName,
      prioritySnapshot: item.priority,
      status: item.completed ? 'COMPLETED' : 'PLANNED',
      plannedAt: clock.now.toISOString(),
      completedAt: observedCompletion(item.completedAt, item.completed, clock.now),
      transferredAt: null,
      transferredToDate: null,
      removedAt: null,
    }));
    const computed = dailyReviewStats(states);
    stats = computed;
    tasks = states.map((state) => toTaskView(state, `${state.sourceType}:${state.sourceTaskId}`, isoDate, clock.timeZone, true, true));
  }

  const summary = summaryFromStats(
    isoDate,
    phase,
    historicalDataAvailable,
    historicalDataAvailable || phase !== 'past'
      ? {
          plannedCount: stats.plannedCount ?? 0,
          completedCount: stats.completedCount ?? 0,
          incompleteCount: stats.incompleteCount ?? 0,
          transferredCount: stats.transferredCount ?? 0,
          removedCount: stats.removedCount ?? 0,
          completionPercentage: stats.completionPercentage,
        }
      : null,
    Boolean(review?.comment.trim()),
    Boolean(review && review.reasons.length > 0),
    review?.closedAt?.toISOString() ?? null
  );

  return {
    ...summary,
    reviewId: review?.id ?? null,
    weekColumnId: column.id,
    weekTitle: column.title,
    weekDateFrom: days[0] ?? null,
    weekDateTo: days[days.length - 1] ?? null,
    weekAvailable: column.archivedAt === null,
    comment: review?.comment ?? '',
    reasons: review?.reasons ?? [],
    canEditNotes: phase !== 'future',
    tasks,
  };
}

export async function updateDailyReviewNotes(
  userId: string,
  columnId: string,
  date: string,
  input: { comment?: unknown; reasons?: unknown },
  clockInput?: DailyReviewClock
): Promise<DailyReviewDetail> {
  if (input.comment === undefined && input.reasons === undefined) {
    throw new PlannerHttpError('INVALID_INPUT', 400);
  }
  const comment = input.comment === undefined ? undefined : normalizeDailyReviewComment(input.comment);
  const reasons = input.reasons === undefined ? undefined : normalizeDailyReviewReasons(input.reasons);
  const clock = resolveDailyReviewClock(clockInput);
  const isoDate = assertCalendarDate(date);
  const column = await ownedWeek(userId, columnId);
  const days = dayKeysOf(column, clock.timeZone);
  if (!days.includes(isoDate)) throw new PlannerHttpError('DATE_OUTSIDE_WEEK', 400);
  const phase = calendarDayPhase(isoDate, clock.today);
  if (phase === 'future') throw new PlannerHttpError('DAY_NOT_EDITABLE', 400);

  if (phase === 'current') await ensureCurrentDayPlan(userId, column, clock);
  await prisma.$transaction(async (tx) => {
    await finalizeOpenReviews(tx, userId, column.id, undefined, clock.now);
  }, { timeout: 20_000 });

  const existing = await prisma.dailyReview.findUnique({ where: reviewUnique(userId, column.id, isoDate) });
  const data = {
    ...(comment !== undefined ? { comment } : {}),
    ...(reasons !== undefined ? { reasons: reasons as DailyReviewReason[] } : {}),
  };

  if (!existing) {
    if (phase === 'current') throw new PlannerHttpError('Week not found', 404);
    try {
      await prisma.dailyReview.create({
        data: {
          userId,
          weekColumnId: column.archivedAt ? null : column.id,
          weekColumnIdSnapshot: column.id,
          weekTitleSnapshot: column.title,
          weekDateFrom: calendarDateToDb(days[0]),
          weekDateTo: calendarDateToDb(days[days.length - 1]),
          date: calendarDateToDb(isoDate),
          timeZone: clock.timeZone,
          status: 'CLOSED',
          historyAvailable: false,
          planSeeded: true,
          comment: comment ?? '',
          reasons: (reasons ?? []) as DailyReviewReason[],
          closedAt: clock.now,
        },
      });
    } catch (error) {
      if (!isPrismaErrorCode(error, 'P2002')) throw error;
      await prisma.dailyReview.update({ where: reviewUnique(userId, column.id, isoDate), data });
    }
  } else {
    await prisma.dailyReview.update({ where: { id: existing.id }, data });
  }

  return getDailyReview(userId, columnId, isoDate, clock);
}

async function ownedReview(userId: string, reviewId: string) {
  const review = await prisma.dailyReview.findFirst({
    where: { id: reviewId, userId },
    include: {
      tasks: { orderBy: [{ plannedAt: 'asc' }, { sourceTaskId: 'asc' }] },
      weekColumn: { select: { id: true, archivedAt: true } },
    },
  });
  if (!review) throw new PlannerHttpError('Review not found', 404);
  return review;
}

export async function getDailyReviewById(
  userId: string,
  reviewId: string,
  clockInput?: DailyReviewClock
): Promise<DailyReviewDetail> {
  const clock = resolveDailyReviewClock(clockInput);
  let review = await ownedReview(userId, reviewId);
  const isoDate = dbDateToCalendar(review.date);
  const phase = calendarDayPhase(isoDate, clock.today);
  if (review.status === 'OPEN' && phase === 'past') {
    await prisma.$transaction(async (tx) => {
      await finalizeReviewRow(tx, review, clock.now);
    }, { timeout: 20_000 });
    review = await ownedReview(userId, reviewId);
  }

  const states = review.tasks.map(mapTask);
  const historicalDataAvailable = review.historyAvailable && phase !== 'future';
  const stats = historicalDataAvailable ? dailyReviewStats(states) : emptyCounts();
  const globalIds = states.filter((task) => task.sourceType === 'GLOBAL').map((task) => task.sourceTaskId);
  const localIds = states.filter((task) => task.sourceType === 'LOCAL').map((task) => task.sourceTaskId);
  const [globals, locals] = await Promise.all([
    globalIds.length ? prisma.task.findMany({ where: { userId, id: { in: globalIds } }, select: { id: true } }) : [],
    localIds.length ? prisma.weekLocalTask.findMany({ where: { userId, id: { in: localIds } }, select: { id: true } }) : [],
  ]);
  const existing = new Set([...globals.map((task) => `GLOBAL:${task.id}`), ...locals.map((task) => `LOCAL:${task.id}`)]);
  const tasks = historicalDataAvailable
    ? review.tasks.map((row, index) =>
      toTaskView(states[index], row.id, isoDate, review.timeZone, phase === 'current', existing.has(`${row.sourceType}:${row.sourceTaskId}`))
    )
    : [];
  const summary = summaryFromStats(
    isoDate,
    phase,
    historicalDataAvailable,
    historicalDataAvailable
      ? {
          plannedCount: stats.plannedCount ?? 0,
          completedCount: stats.completedCount ?? 0,
          incompleteCount: stats.incompleteCount ?? 0,
          transferredCount: stats.transferredCount ?? 0,
          removedCount: stats.removedCount ?? 0,
          completionPercentage: stats.completionPercentage,
        }
      : null,
    Boolean(review.comment.trim()),
    review.reasons.length > 0,
    review.closedAt?.toISOString() ?? null
  );
  const weekAvailable = Boolean(review.weekColumn && review.weekColumn.archivedAt === null);

  return {
    ...summary,
    reviewId: review.id,
    weekColumnId: weekAvailable ? review.weekColumn?.id ?? null : null,
    weekTitle: review.weekTitleSnapshot,
    weekDateFrom: dbDateToCalendar(review.weekDateFrom),
    weekDateTo: dbDateToCalendar(review.weekDateTo),
    weekAvailable,
    comment: review.comment,
    reasons: review.reasons,
    canEditNotes: phase !== 'future',
    tasks,
  };
}

export async function updateDailyReviewNotesById(
  userId: string,
  reviewId: string,
  input: { comment?: unknown; reasons?: unknown },
  clockInput?: DailyReviewClock
): Promise<DailyReviewDetail> {
  if (input.comment === undefined && input.reasons === undefined) {
    throw new PlannerHttpError('INVALID_INPUT', 400);
  }
  const comment = input.comment === undefined ? undefined : normalizeDailyReviewComment(input.comment);
  const reasons = input.reasons === undefined ? undefined : normalizeDailyReviewReasons(input.reasons);
  const clock = resolveDailyReviewClock(clockInput);
  const existing = await prisma.dailyReview.findFirst({ where: { id: reviewId, userId } });
  if (!existing) throw new PlannerHttpError('Review not found', 404);
  const phase = calendarDayPhase(dbDateToCalendar(existing.date), clock.today);
  if (phase === 'future') throw new PlannerHttpError('DAY_NOT_EDITABLE', 400);
  if (existing.status === 'OPEN' && phase === 'past') {
    await prisma.$transaction(async (tx) => {
      await finalizeReviewRow(tx, existing, clock.now);
    }, { timeout: 20_000 });
  }
  const updated = await prisma.dailyReview.updateMany({
    where: { id: reviewId, userId },
    data: {
      ...(comment !== undefined ? { comment } : {}),
      ...(reasons !== undefined ? { reasons: reasons as DailyReviewReason[] } : {}),
    },
  });
  if (updated.count === 0) throw new PlannerHttpError('Review not found', 404);
  return getDailyReviewById(userId, reviewId, clock);
}

export async function prepareTrackedLocalWrite(userId: string, columnId: string, dates: Array<string | null>, clock: ResolvedClock) {
  if (dates.some((date) => shouldRecordPlanChange(date, clock.today))) {
    await ensureTodayForColumn(userId, columnId, clock);
  }
}

export async function columnForDailyReview(userId: string, columnId: string): Promise<WeekColumnRef> {
  return ownedWeek(userId, columnId);
}
