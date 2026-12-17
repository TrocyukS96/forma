import type { Prisma, TaskColumn } from '@prisma/client';
import { prisma } from '@/shared/lib/db';
import {
  addCalendarDays, calendarDateOfInstant, mondayOfCalendarWeek, zonedDayEnd, zonedDayStart,
} from './calendar-date';
import { calendarDateToDb, dailyReviewStats, dbDateToCalendar, weekCalendarDayKeys } from './daily-review-rules';
import { isPrismaErrorCode } from './planner-error';
import { keyToPlannedDate, plannedDateToKey } from './week-board';
import { formatWeekTitleFromCalendar, resolveTaskColumnId } from './week-column-range';

type Clock = { now: Date; today: string; timeZone: string };
type Tx = Prisma.TransactionClient;
type Assignment = {
  sourceType: 'GLOBAL' | 'LOCAL';
  sourceTaskId: string;
  weekColumnId: string;
  date: string;
  title: string;
  priority: string;
  projectId: string | null;
  projectName: string | null;
  completed: boolean;
  completedAt: Date | null;
  sortOrder: number;
};

async function currentWeek(tx: Tx, userId: string, columns: TaskColumn[], clock: Clock) {
  const { today, timeZone } = clock;
  const weeks = columns.filter((c) => c.kind === 'week' && c.dateFrom && c.dateTo);
  const existing = weeks.find((c) => weekCalendarDayKeys(c.dateFrom, c.dateTo, timeZone).includes(today));
  if (existing) return existing.archivedAt ? null : existing;

  // Respect custom ranges and archived weeks. Never create an overlapping column.
  let from = mondayOfCalendarWeek(today);
  let to = addCalendarDays(from, 6);
  for (const week of weeks) {
    const start = calendarDateOfInstant(week.dateFrom!, timeZone);
    const end = calendarDateOfInstant(week.dateTo!, timeZone);
    if (end && end < today && end >= from) from = addCalendarDays(end, 1);
    if (start && start > today && start <= to) to = addCalendarDays(start, -1);
  }
  const dateFrom = zonedDayStart(from, timeZone);
  const dateTo = zonedDayEnd(to, timeZone);
  if (weeks.some((week) => week.dateFrom! <= dateTo && week.dateTo! >= dateFrom)) return null;
  return tx.taskColumn.create({
    data: {
      userId, kind: 'week', title: formatWeekTitleFromCalendar(from, to), dateFrom, dateTo,
      sortOrder: columns.reduce((max, column) => Math.max(max, column.sortOrder), -1) + 1,
    },
  });
}

async function snapshotDay(
  tx: Tx, week: TaskColumn, date: string, items: Assignment[], clock: Clock
) {
  const { userId } = week;
  const day = calendarDateToDb(date);
  const past = date < clock.today;
  const existing = await tx.dailyReview.findFirst({
    where: { userId, date: day, historyAvailable: true },
  });
  // A deleted/recreated week must not claim a second copy of a historical day.
  if (existing && (existing.status === 'CLOSED' || existing.weekColumnIdSnapshot !== week.id)) return;
  if (existing && calendarDateOfInstant(clock.now, existing.timeZone) !== clock.today) return;

  const dates = weekCalendarDayKeys(week.dateFrom, week.dateTo, clock.timeZone);
  const review = existing ?? await tx.dailyReview.upsert({
    where: { userId_weekColumnIdSnapshot_date: { userId, weekColumnIdSnapshot: week.id, date: day } },
    create: {
      userId, date: day, weekColumnId: week.id, weekColumnIdSnapshot: week.id,
      weekTitleSnapshot: week.title, timeZone: clock.timeZone,
      weekDateFrom: calendarDateToDb(dates[0]), weekDateTo: calendarDateToDb(dates[dates.length - 1]),
    },
    update: {},
  });
  if (review.status === 'CLOSED') return;
  // Preserve observed completions, transfers, removals, notes and the original task titles.
  const endOfDay = past ? zonedDayEnd(date, clock.timeZone) : clock.now;
  const plannedAt = past ? zonedDayStart(date, clock.timeZone) : clock.now;
  await tx.dailyReviewTask.createMany({
    skipDuplicates: true,
    data: items.map((item) => {
      const completed = item.completed && (!item.completedAt || item.completedAt <= endOfDay);
      return {
        dailyReviewId: review.id, sourceType: item.sourceType, sourceTaskId: item.sourceTaskId,
        titleSnapshot: item.title, prioritySnapshot: item.priority,
        projectIdSnapshot: item.projectId, projectNameSnapshot: item.projectName,
        plannedAt, completedAt: completed ? item.completedAt : null,
        status: completed ? 'COMPLETED' : 'PLANNED',
      };
    }),
  });
  if (past) {
    await tx.dailyReviewTask.updateMany({
      where: { dailyReviewId: review.id, status: 'PLANNED' }, data: { status: 'INCOMPLETE' },
    });
  }
  const tasks = await tx.dailyReviewTask.findMany({ where: { dailyReviewId: review.id }, select: { status: true } });
  await tx.dailyReview.update({
    where: { id: review.id },
    data: {
      ...dailyReviewStats(tasks), planSeeded: true, historyAvailable: true,
      ...(past ? { status: 'CLOSED' as const, closedAt: clock.now } : {}),
    },
  });
}

async function rollForward(tx: Tx, userId: string, clock: Clock, firstDate: Date) {
  const plannedDate = keyToPlannedDate(clock.today)!;
  const where = {
    userId, plannedDate: { gte: firstDate, lte: plannedDate },
    weekColumn: { userId, kind: 'week', archivedAt: null },
  };
  const columns = await tx.taskColumn.findMany({ where: { userId } });
  const locals = await tx.weekLocalTask.findMany({ where });
  const placements = await tx.weekTaskPlacement.findMany({
    where: { ...where, task: { userId } },
    include: { task: { include: { project: { select: { title: true } } } } },
  });
  const assignments: Assignment[] = locals.map((local) => ({
    sourceType: 'LOCAL', sourceTaskId: local.id, weekColumnId: local.weekColumnId,
    date: plannedDateToKey(local.plannedDate)!, title: local.title, priority: local.priority,
    projectId: null, projectName: null, completed: local.status === 'done',
    completedAt: null, sortOrder: local.sortOrder,
  }));
  for (const { task, weekColumnId, plannedDate, sortOrder } of placements) {
    // Old placements can remain after a task was moved to another board.
    if (resolveTaskColumnId(task, columns) !== weekColumnId) continue;
    assignments.push({
      sourceType: 'GLOBAL', sourceTaskId: task.id, weekColumnId, date: plannedDateToKey(plannedDate)!,
      title: task.title, priority: task.priority, projectId: task.projectId,
      projectName: task.project?.title ?? null, completed: task.completed, completedAt: task.completedAt, sortOrder,
    });
  }

  const days = new Map<string, TaskColumn>();
  for (const column of columns) {
    if (column.kind !== 'week' || column.archivedAt) continue;
    for (const day of weekCalendarDayKeys(column.dateFrom, column.dateTo, clock.timeZone)) days.set(day, column);
  }
  const scheduled = assignments.filter((item) => days.get(item.date)?.id === item.weekColumnId);
  const overdue = scheduled.filter((item) => item.date < clock.today && !item.completed);
  if (!overdue.length) return;

  const target = await currentWeek(tx, userId, columns, clock);
  if (target) {
    for (const day of weekCalendarDayKeys(target.dateFrom, target.dateTo, clock.timeZone)) days.set(day, target);
  }
  // Replay missed calendar days without moving or cloning the live cards on each step.
  const byDate = new Map<string, Assignment[]>();
  for (const item of scheduled) {
    const bucket = byDate.get(item.date) ?? [];
    bucket.push(item);
    byDate.set(item.date, bucket);
  }
  let pending: Assignment[] = [];
  for (const date of [...days.keys()].sort()) {
    if (date > clock.today) break;
    const items = [...(byDate.get(date) ?? []), ...pending];
    if (!pending.length && !items.some((item) => !item.completed)) continue;
    await snapshotDay(tx, days.get(date)!, date, items, clock);
    pending = items.filter((item) => !item.completed);
  }
  if (!target) return;

  let order = (byDate.get(clock.today) ?? []).reduce((max, item) => Math.max(max, item.sortOrder), -1);
  overdue.sort((a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder || a.sourceTaskId.localeCompare(b.sourceTaskId));
  for (const item of overdue) {
    const data = { plannedDate, sortOrder: ++order };
    if (item.sourceType === 'LOCAL') {
      await tx.weekLocalTask.update({ where: { id: item.sourceTaskId }, data: { ...data, weekColumnId: target.id } });
      continue;
    }
    const taskId = item.sourceTaskId;
    if (item.weekColumnId !== target.id) {
      await tx.task.update({ where: { id: taskId }, data: { columnId: target.id } });
      await tx.weekTaskPlacement.deleteMany({ where: { userId, taskId, weekColumnId: item.weekColumnId } });
    }
    await tx.weekTaskPlacement.upsert({
      where: { taskId_weekColumnId: { taskId, weekColumnId: target.id } },
      create: { userId, taskId, weekColumnId: target.id, ...data }, update: data,
    });
  }
}

export async function rolloverWeekPlans(userId: string, clock: Clock) {
  const where = {
    userId, plannedDate: { lt: keyToPlannedDate(clock.today)! },
    weekColumn: { userId, kind: 'week', archivedAt: null },
  };
  const earliest = { orderBy: { plannedDate: 'asc' }, select: { plannedDate: true } } as const;
  const [local, global] = await Promise.all([
    prisma.weekLocalTask.findFirst({ where: { ...where, status: { not: 'done' } }, ...earliest }),
    prisma.weekTaskPlacement.findFirst({ where: { ...where, task: { userId, completed: false } }, ...earliest }),
  ]);
  const firstDate = [local?.plannedDate, global?.plannedDate]
    .filter((value): value is Date => Boolean(value))
    .sort((a, b) => a.getTime() - b.getTime())[0];
  if (!firstDate) return;
  // The board, planner sync and analytics can all load at once.
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction((tx) => rollForward(tx, userId, clock, firstDate), {
        isolationLevel: 'Serializable', timeout: 20_000,
      });
    } catch (error) {
      if (attempt >= 3 || !(isPrismaErrorCode(error, 'P2034') || isPrismaErrorCode(error, 'P2002'))) throw error;
    }
  }
}
