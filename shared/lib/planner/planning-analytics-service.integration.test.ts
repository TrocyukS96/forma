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
const WEDNESDAY = { now: new Date('2026-12-09T12:00:00.000Z'), timeZone: 'UTC' };
const THURSDAY = { now: new Date('2026-12-10T12:00:00.000Z'), timeZone: 'UTC' };
const FRIDAY = { now: new Date('2026-12-11T12:00:00.000Z'), timeZone: 'UTC' };

describe('planning analytics on Neon', () => {
  let prisma: PrismaClient;
  let ready = false;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    loadEnv();
    if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('[SENSITIVE]')) return;
    prisma = (await import('@/shared/lib/db')).prisma;
    ready = true;
  }, 30_000);

  afterAll(async () => {
    if (!ready || createdUserIds.length === 0) return;
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }, 30_000);

  it('calculates history, keeps a deleted week, and does not double-count a recreated week', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the planning analytics integration test');
    const before = await prisma.dailyReview.count();
    const beforeTasks = await prisma.dailyReviewTask.count();
    const {
      getDailyReviewById,
      getWeekDailyReviews,
      updateDailyReviewNotes,
      updateDailyReviewNotesById,
    } = await import('@/shared/lib/planner/daily-review-service');
    const { getPlanningAnalytics, listPlanningComments } = await import('@/shared/lib/planner/planning-analytics-service');
    const { updateTask } = await import('@/shared/lib/planner/planner-service');
    const { saveWeekLayout } = await import('@/shared/lib/planner/week-local-task-service');
    const { deleteTaskColumn } = await import('@/shared/lib/planner/task-column-service');

    const userA = await prisma.user.create({ data: { email: `mh004-${randomUUID()}@example.test`, name: 'MH-004 A' } });
    const userB = await prisma.user.create({ data: { email: `mh004-${randomUUID()}@example.test`, name: 'MH-004 B' } });
    createdUserIds.push(userA.id, userB.id);

    try {
      await prisma.taskColumn.create({
        data: { userId: userA.id, title: 'Backlog', kind: 'default', legacyKey: 'backlog' },
      });
      const week = await prisma.taskColumn.create({
        data: {
          userId: userA.id,
          title: 'MH-004 week',
          kind: 'week',
          dateFrom: zonedDayStart('2026-12-07', 'UTC'),
          dateTo: zonedDayEnd('2026-12-13', 'UTC'),
        },
      });

      const place = async (title: string, date: string) => {
        const task = await prisma.task.create({
          data: { userId: userA.id, title, columnId: week.id, type: 'week' },
        });
        await prisma.weekTaskPlacement.create({
          data: {
            userId: userA.id,
            taskId: task.id,
            weekColumnId: week.id,
            plannedDate: keyToPlannedDate(date),
            sortOrder: 0,
          },
        });
        return task;
      };

      const mondayDone = await place('Понедельник готово', '2026-12-07');
      await place('Понедельник открыто', '2026-12-07');
      await updateTask(userA.id, mondayDone.id, { completed: true }, MONDAY);
      await updateDailyReviewNotes(userA.id, week.id, '2026-12-07', {
        comment: 'Слишком много, оставлю резерв',
        reasons: ['OVERPLANNING'],
      }, MONDAY);

      await getWeekDailyReviews(userA.id, week.id, TUESDAY);

      const wednesdayDone = await place('Среда готово', '2026-12-09');
      await place('Среда открыто', '2026-12-09');
      await updateTask(userA.id, wednesdayDone.id, { completed: true }, WEDNESDAY);
      await updateDailyReviewNotes(userA.id, week.id, '2026-12-09', {
        comment: 'Среда прошла собранно',
        reasons: ['LOW_ENERGY', 'DISTRACTIONS'],
      }, WEDNESDAY);

      const thursday = [];
      for (let index = 0; index < 4; index += 1) thursday.push(await place(`Четверг ${index + 1}`, '2026-12-10'));
      await getWeekDailyReviews(userA.id, week.id, THURSDAY);
      await updateTask(userA.id, thursday[0].id, { completed: true }, THURSDAY);
      await updateTask(userA.id, thursday[1].id, { completed: true }, THURSDAY);
      await saveWeekLayout(userA.id, week.id, {
        localTasks: [],
        placements: [
          { taskId: thursday[2].id, plannedDate: '2026-12-12', sortOrder: 0 },
          { taskId: thursday[3].id, plannedDate: null, sortOrder: 0 },
        ],
      }, THURSDAY);

      const fridayDone = await place('Пятница готово', '2026-12-11');
      const fridayOpen = await place('Пятница открыто', '2026-12-11');
      await updateTask(userA.id, fridayDone.id, { completed: true }, FRIDAY);

      const mondayId = (await prisma.dailyReview.findFirstOrThrow({
        where: { userId: userA.id, date: new Date('2026-12-07T00:00:00.000Z') },
      })).id;

      await deleteTaskColumn(userA.id, week.id, { clock: FRIDAY });

      const fridayReview = await prisma.dailyReview.findFirstOrThrow({
        where: { userId: userA.id, date: new Date('2026-12-11T00:00:00.000Z') },
        include: { tasks: true },
      });
      expect(fridayReview.status).toBe('OPEN');
      expect(fridayReview.tasks.find((task) => task.sourceTaskId === fridayDone.id)?.status).toBe('COMPLETED');
      expect(fridayReview.tasks.find((task) => task.sourceTaskId === fridayOpen.id)?.status).toBe('REMOVED');
      expect(await prisma.dailyReview.count({ where: { userId: userA.id, date: new Date('2026-12-12T00:00:00.000Z') } })).toBe(0);

      const query = {
        preset: 'custom' as const,
        dateFrom: '2026-12-06',
        dateTo: '2026-12-11',
        timeZone: 'UTC',
        now: FRIDAY.now,
      };
      const report = await getPlanningAnalytics(userA.id, query);
      // Unfinished work counts on each day it remains in the plan (2 + 1 + 3 + 6).
      expect(report.summary).toMatchObject({
        plannedCount: 12,
        completedCount: 4,
        incompleteCount: 8,
        transferredCount: 1,
        removedCount: 1,
        completionPercentage: 33,
        averagePlanned: 3,
        averageCompleted: 1,
        transferRate: 8,
        removedRate: 8,
        closedDaysCount: 4,
        daysWithPlannedTasks: 4,
      });
      expect(report.coverage).toMatchObject({
        historyDayCount: 4,
        plannedDayCount: 4,
        missingDayCount: 1,
        todayInRange: true,
        futureDayCount: 0,
      });
      expect(report.todayPreview).toMatchObject({ state: 'open', plannedCount: 4, completedCount: 1 });
      expect(report.weekdayBreakdown.days[0]).toMatchObject({ plannedCount: 2, completedCount: 1, completionPercentage: 50 });
      expect(report.weekdayBreakdown.days[2]).toMatchObject({ plannedCount: 3, completedCount: 1, completionPercentage: 33 });
      expect(report.weekdayBreakdown.days[3]).toMatchObject({ plannedCount: 6, completedCount: 2, completionPercentage: 33 });
      expect(report.weekdayBreakdown.bestWeekday).toBeNull();
      expect(report.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '1-3')?.days).toBe(3);
      expect(report.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '4-5')?.days).toBe(0);
      expect(report.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '6-8')?.days).toBe(1);
      expect(report.workloadBreakdown.buckets.find((bucket) => bucket.bucket === '9+')?.days).toBe(0);
      expect(report.workloadBreakdown.insight.available).toBe(false);
      expect(report.reasonBreakdown.daysWithReasons).toBe(2);
      expect(report.reasonBreakdown.sharesMayExceed100).toBe(true);
      expect(report.reasonBreakdown.reasons.map((reason) => reason.reason).sort()).toEqual(['DISTRACTIONS', 'LOW_ENERGY', 'OVERPLANNING']);
      expect(report.calendar.days.find((day) => day.date === '2026-12-06')?.state).toBe('missing');
      expect(report.calendar.days.find((day) => day.date === '2026-12-08')).toMatchObject({ plannedCount: 1, completedCount: 0, completionPercentage: 0 });

      const notes = await listPlanningComments(userA.id, { ...query, search: 'резерв', limit: '8' });
      expect(notes.items).toHaveLength(1);
      expect(notes.items[0]?.date).toBe('2026-12-07');
      const byReason = await listPlanningComments(userA.id, { ...query, reasons: 'DISTRACTIONS', limit: '8' });
      expect(byReason.items.map((item) => item.date)).toEqual(['2026-12-09']);

      const deletedWeek = await getDailyReviewById(userA.id, mondayId, FRIDAY);
      expect(deletedWeek.weekAvailable).toBe(false);
      expect(deletedWeek.completionPercentage).toBe(50);
      expect(deletedWeek.tasks.length).toBeGreaterThan(0);
      const edited = await updateDailyReviewNotesById(userA.id, mondayId, {
        comment: 'Слишком много, оставлю резерв. Уточнение.',
        reasons: ['OVERPLANNING', 'OTHER'],
      }, FRIDAY);
      expect(edited.completionPercentage).toBe(50);
      expect(edited.plannedCount).toBe(2);
      const afterEdit = await getPlanningAnalytics(userA.id, query);
      expect(afterEdit.summary.completionPercentage).toBe(33);
      expect(afterEdit.reasonBreakdown.reasons.some((reason) => reason.reason === 'OTHER')).toBe(true);

      await expect(getDailyReviewById(userB.id, mondayId, FRIDAY)).rejects.toThrow('Review not found');
      const other = await getPlanningAnalytics(userB.id, query);
      expect(other.summary).toMatchObject({ plannedCount: 0, completionPercentage: null, closedDaysCount: 0 });

      const recreated = await prisma.taskColumn.create({
        data: {
          userId: userA.id,
          title: 'MH-004 week again',
          kind: 'week',
          dateFrom: zonedDayStart('2026-12-07', 'UTC'),
          dateTo: zonedDayEnd('2026-12-13', 'UTC'),
        },
      });
      await getWeekDailyReviews(userA.id, recreated.id, FRIDAY);
      expect(await prisma.dailyReview.count({ where: { userId: userA.id, date: new Date('2026-12-07T00:00:00.000Z'), historyAvailable: true } })).toBe(1);
      expect(await prisma.dailyReview.count({ where: { userId: userA.id, date: new Date('2026-12-11T00:00:00.000Z'), historyAvailable: true } })).toBe(1);
      const again = await getPlanningAnalytics(userA.id, query);
      expect(again.summary.plannedCount).toBe(12);
      expect(again.summary.completedCount).toBe(4);
      expect(again.coverage.conflictDayCount).toBe(0);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      createdUserIds.length = 0;
      expect(await prisma.dailyReview.count()).toBe(before);
      expect(await prisma.dailyReviewTask.count()).toBe(beforeTasks);
    }
  }, 360_000);
});
