import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zonedDayEnd, zonedDayStart } from '@/shared/lib/planner/calendar-date';
import { keyToPlannedDate } from '@/shared/lib/planner/week-board';
import type { PrismaClient } from '@prisma/client';

function loadEnv(): void {
  if (process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('[SENSITIVE]')) return;
  const text = readFileSync('.env', 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator);
    let value = trimmed.slice(separator + 1);
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

const MONDAY = { now: new Date('2026-12-07T12:00:00.000Z'), timeZone: 'UTC' };
const TUESDAY = { now: new Date('2026-12-08T12:00:00.000Z'), timeZone: 'UTC' };
const COUNT_MODELS = [
  'user',
  'project',
  'projectFolder',
  'task',
  'taskColumn',
  'weekLocalTask',
  'weekTaskPlacement',
  'projectNote',
  'goal',
  'financeTransaction',
  'financeAccount',
  'challenge',
  'journalEntry',
  'habit',
  'dailyReview',
  'dailyReviewTask',
] as const;

describe('daily review history on Neon', () => {
  let prisma: PrismaClient;
  let ready = false;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    loadEnv();
    if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('[SENSITIVE]')) return;
    prisma = (await import('@/shared/lib/db')).prisma;
    ready = true;
  }, 30000);

  afterAll(async () => {
    if (!ready || createdUserIds.length === 0) return;
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }, 30000);

  async function counts() {
    const entries = await Promise.all(
      COUNT_MODELS.map(async (model) => {
        const count = await (prisma[model] as { count: () => Promise<number> }).count();
        return [model, count] as const;
      })
    );
    return Object.fromEntries(entries);
  }

  it('keeps a closed day at 40 percent after the task is finished later', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the daily review integration test');
    const before = await counts();
    const {
      finalizeOverdueDailyReviews,
      getDailyReview,
      getWeekDailyReviews,
      updateDailyReviewNotes,
    } = await import('@/shared/lib/planner/daily-review-service');
    const { updateTask, deleteTask } = await import('@/shared/lib/planner/planner-service');
    const { createWeekLocalTask, saveWeekLayout, updateWeekLocalTask } = await import('@/shared/lib/planner/week-local-task-service');

    const userA = await prisma.user.create({
      data: { email: `mh003-${randomUUID()}@example.test`, name: 'MH-003 A' },
    });
    const userB = await prisma.user.create({
      data: { email: `mh003-${randomUUID()}@example.test`, name: 'MH-003 B' },
    });
    createdUserIds.push(userA.id, userB.id);

    try {
      const week = await prisma.taskColumn.create({
        data: {
          userId: userA.id,
          title: 'MH-003 week',
          kind: 'week',
          dateFrom: zonedDayStart('2026-12-07', 'UTC'),
          dateTo: zonedDayEnd('2026-12-13', 'UTC'),
        },
      });
      const project = await prisma.project.create({ data: { userId: userA.id, title: 'Приложение' } });
      const globalTitles = ['Разработка приложения', 'Пробежка', 'Английский язык'];
      const globals: Array<{ id: string; title: string }> = [];
      for (const [index, title] of globalTitles.entries()) {
        const task = await prisma.task.create({
          data: {
            userId: userA.id,
            title,
            columnId: week.id,
            projectId: index === 0 ? project.id : null,
            type: 'week',
          },
        });
        await prisma.weekTaskPlacement.create({
          data: {
            userId: userA.id,
            taskId: task.id,
            weekColumnId: week.id,
            plannedDate: keyToPlannedDate('2026-12-07'),
            sortOrder: index,
          },
        });
        globals.push(task);
      }
      const localA = await createWeekLocalTask(userA.id, week.id, { title: 'Поиск клиентов', plannedDate: '2026-12-07' }, MONDAY);
      const localB = await createWeekLocalTask(userA.id, week.id, { title: 'Обновление сайта', plannedDate: '2026-12-07' }, MONDAY);

      await updateTask(userA.id, globals[0].id, { completed: true }, MONDAY);
      await updateWeekLocalTask(userA.id, week.id, localA.id, { status: 'done' }, MONDAY);

      const monday = await getDailyReview(userA.id, week.id, '2026-12-07', MONDAY);
      expect(monday.historicalDataAvailable).toBe(true);
      expect(monday).toMatchObject({
        plannedCount: 5,
        completedCount: 2,
        incompleteCount: 3,
        completionPercentage: 40,
      });

      await saveWeekLayout(userA.id, week.id, {
        localTasks: [],
        placements: [{ taskId: globals[1].id, plannedDate: '2026-12-08', sortOrder: 0 }],
      }, MONDAY);

      const afterMove = await getDailyReview(userA.id, week.id, '2026-12-07', MONDAY);
      expect(afterMove).toMatchObject({
        plannedCount: 5,
        completedCount: 2,
        incompleteCount: 3,
        transferredCount: 1,
        completionPercentage: 40,
      });
      expect(afterMove.tasks.find((task) => task.sourceTaskId === globals[1].id)?.status).toBe('TRANSFERRED');

      const saved = await updateDailyReviewNotes(userA.id, week.id, '2026-12-07', {
        comment: 'Слишком много запланировал. Завтра оставлю резерв времени.',
        reasons: ['OVERPLANNING', 'UNDERESTIMATED_COMPLEXITY', 'OVERPLANNING'],
      }, MONDAY);
      expect(saved.comment).toContain('резерв');
      expect(saved.reasons).toEqual(['OVERPLANNING', 'UNDERESTIMATED_COMPLEXITY']);
      expect(saved.completionPercentage).toBe(40);

      const reloaded = await getDailyReview(userA.id, week.id, '2026-12-07', MONDAY);
      expect(reloaded.comment).toBe(saved.comment);
      expect(reloaded.reasons).toEqual(saved.reasons);

      await Promise.all([
        finalizeOverdueDailyReviews(userA.id, week.id, TUESDAY),
        finalizeOverdueDailyReviews(userA.id, week.id, TUESDAY),
      ]);
      const closed = await prisma.dailyReview.findMany({ where: { userId: userA.id, date: new Date('2026-12-07T00:00:00.000Z') } });
      expect(closed).toHaveLength(1);
      expect(closed[0]).toMatchObject({ status: 'CLOSED', completionPercentage: 40, plannedCount: 5, completedCount: 2 });
      expect(closed[0].comment).toContain('резерв');
      expect(closed[0].reasons).toEqual(['OVERPLANNING', 'UNDERESTIMATED_COMPLEXITY']);

      await updateTask(userA.id, globals[1].id, { completed: true, title: 'Пробежка переименована' }, TUESDAY);
      const mondayAfter = await getDailyReview(userA.id, week.id, '2026-12-07', TUESDAY);
      expect(mondayAfter.completionPercentage).toBe(40);
      expect(mondayAfter.tasks.find((task) => task.sourceTaskId === globals[1].id)).toMatchObject({
        status: 'TRANSFERRED',
        title: 'Пробежка',
      });
      const tuesday = await getDailyReview(userA.id, week.id, '2026-12-08', TUESDAY);
      expect(tuesday.tasks.find((task) => task.sourceTaskId === globals[1].id)?.status).toBe('COMPLETED');

      await deleteTask(userA.id, globals[2].id, TUESDAY);
      const afterDelete = await getDailyReview(userA.id, week.id, '2026-12-07', TUESDAY);
      const removed = afterDelete.tasks.find((task) => task.title === 'Английский язык');
      expect(removed?.sourceExists).toBe(false);
      expect(removed?.title).toBe('Английский язык');
      expect(afterDelete.completionPercentage).toBe(40);

      const storedTasks = await prisma.dailyReviewTask.findMany({ where: { dailyReviewId: closed[0].id } });
      expect(storedTasks).toHaveLength(5);
      expect(new Set(storedTasks.map((task) => task.sourceTaskId)).size).toBe(5);

      await expect(getWeekDailyReviews(userB.id, week.id, TUESDAY)).rejects.toThrow('Week not found');
      const otherWeek = await prisma.taskColumn.create({
        data: {
          userId: userB.id,
          title: 'MH-003 other',
          kind: 'week',
          dateFrom: zonedDayStart('2026-12-07', 'UTC'),
          dateTo: zonedDayEnd('2026-12-13', 'UTC'),
        },
      });
      const otherReviews = await getWeekDailyReviews(userB.id, otherWeek.id, TUESDAY);
      expect(otherReviews.days.every((day) => day.plannedCount === 0 || day.plannedCount === null || !day.historicalDataAvailable || day.phase !== 'past')).toBe(true);
      expect(await prisma.dailyReview.count({ where: { userId: userB.id, weekColumnIdSnapshot: week.id } })).toBe(0);

      const unavailable = await getDailyReview(userA.id, week.id, '2026-12-06', TUESDAY).catch((error: Error) => error);
      expect(unavailable).toMatchObject({ message: 'DATE_OUTSIDE_WEEK' });
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      createdUserIds.length = 0;
      expect(await counts()).toEqual(before);
    }
  }, 240000);

  async function seedWeek(date: string) {
    if (!ready) throw new Error('DATABASE_URL is not available for the rollover test');
    const { id: userId } = await prisma.user.create({ data: { email: `${randomUUID()}@example.test` } });
    createdUserIds.push(userId);
    const timeZone = 'Europe/Moscow';
    const { id: weekColumnId } = await prisma.taskColumn.create({
      data: {
        userId, title: 'December', kind: 'week',
        dateFrom: zonedDayStart('2026-12-07', timeZone), dateTo: zonedDayEnd('2026-12-13', timeZone),
      },
    });
    const data = { userId, weekColumnId, plannedDate: keyToPlannedDate(date) };
    const task = await prisma.task.create({
      data: { userId, title: 'Global', type: 'week', columnId: weekColumnId },
    });
    await prisma.weekTaskPlacement.create({ data: { ...data, taskId: task.id } });
    const local = await prisma.weekLocalTask.create({ data: { ...data, title: 'Local', status: 'in_progress' } });
    return { data, task, local, timeZone };
  }

  it('keeps 0/5 for an unopened Wednesday after automatic and manual rescheduling', async () => {
    const { getDailyReview } = await import('./daily-review-service');
    const { getWeekBoard, saveWeekLayout, updateWeekLocalTask } = await import('./week-local-task-service');
    const { data, task, local, timeZone } = await seedWeek('2026-12-09');
    const { userId, weekColumnId } = data;
    await prisma.weekLocalTask.createMany({ data: ['A', 'B', 'C'].map(title => ({ ...data, title })) });
    const clock = { now: new Date('2026-12-09T21:01:00Z'), timeZone };
    const load = () => getWeekBoard(userId, weekColumnId, clock);
    const [board] = await Promise.all([load(), load()]);
    expect(board.localTasks.map(item => item.plannedDate)).toEqual(Array(4).fill('2026-12-10'));
    expect(board.placements).toMatchObject([{ taskId: task.id, plannedDate: '2026-12-10' }]);
    await updateWeekLocalTask(userId, weekColumnId, local.id, { status: 'done' }, clock);
    await saveWeekLayout(userId, weekColumnId, {
      localTasks: [], placements: [{ taskId: task.id, plannedDate: '2026-12-11', sortOrder: 0 }],
    }, clock);
    const yesterday = await getDailyReview(userId, weekColumnId, '2026-12-09', clock);
    expect(yesterday).toMatchObject({ plannedCount: 5, completedCount: 0, incompleteCount: 5, completionPercentage: 0 });
    expect(yesterday.tasks.map(item => item.status)).toEqual(Array(5).fill('INCOMPLETE'));
    expect(await getDailyReview(userId, weekColumnId, '2026-12-10', clock)).toMatchObject({
      plannedCount: 5, completedCount: 1, transferredCount: 1,
    });
  }, 60000);

  it('carries only unfinished dated cards across a week boundary and records the missed Monday', async () => {
    const { getDailyReview } = await import('./daily-review-service');
    const { getWeekBoard } = await import('./week-local-task-service');
    const { data, task, local, timeZone } = await seedWeek('2026-12-13');
    const { userId, weekColumnId } = data;
    await prisma.weekLocalTask.createMany({ data: [
      { ...data, title: 'Done', status: 'done' }, { ...data, title: 'Backlog', plannedDate: null },
    ] });
    const clock = { now: new Date('2026-12-15T09:00:00Z'), timeZone };
    const old = await getWeekBoard(userId, weekColumnId, clock);
    expect(old.localTasks.map(item => item.title).sort()).toEqual(['Backlog', 'Done']);
    expect(old.placements).toHaveLength(0);
    expect(await getDailyReview(userId, weekColumnId, '2026-12-13', clock)).toMatchObject({
      plannedCount: 3, completedCount: 1, incompleteCount: 2,
    });
    const next = await prisma.taskColumn.findFirstOrThrow({ where: { userId, id: { not: weekColumnId } } });
    const board = await getWeekBoard(userId, next.id, clock);
    expect(board.localTasks).toMatchObject([{ id: local.id, plannedDate: '2026-12-15', status: 'in_progress' }]);
    expect(board.placements).toMatchObject([{ taskId: task.id, plannedDate: '2026-12-15' }]);
    expect(await getDailyReview(userId, next.id, '2026-12-14', clock)).toMatchObject({
      plannedCount: 2, completedCount: 0, incompleteCount: 2,
    });
  }, 60000);
});
