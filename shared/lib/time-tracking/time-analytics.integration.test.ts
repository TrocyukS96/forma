import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { analyticsIsBalanced } from '@/shared/lib/time-tracking/analytics';
import { formatAnalyticsDuration } from '@/shared/lib/time-tracking/duration-format';

const HOUR = 60 * 60 * 1000;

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

describe('time analytics on Neon', () => {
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

  async function counts() {
    const [users, tasks, projects, entries, areas, goals] = await Promise.all([
      prisma.user.count(),
      prisma.task.count(),
      prisma.project.count(),
      prisma.timeEntry.count(),
      prisma.lifeArea.count(),
      prisma.lifeAreaTimeGoal.count(),
    ]);
    return { users, tasks, projects, entries, areas, goals };
  }

  it('aggregates a sample week, goals, and a second user without changing existing rows', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the time analytics integration test');
    const before = await counts();
    const { getTimeAnalytics } = await import('@/shared/lib/time-tracking/analytics-service');
    const { deleteTimeEntry, startTimeEntry, stopTimeEntry, updateTimeEntry } = await import('@/shared/lib/time-tracking/time-entry-service');
    const { initializeDefaultLifeAreas, archiveLifeArea, restoreLifeArea, updateLifeArea } = await import('@/shared/lib/time-tracking/life-area-service');
    const { createLifeAreaGoal, deleteLifeAreaGoal, listLifeAreaGoals, updateLifeAreaGoal } = await import('@/shared/lib/time-tracking/life-area-goal-service');

    const userA = await prisma.user.create({ data: { email: `mh012-${randomUUID()}@example.test`, name: 'MH-012 A' } });
    const userB = await prisma.user.create({ data: { email: `mh012-${randomUUID()}@example.test`, name: 'MH-012 B' } });
    createdUserIds.push(userA.id, userB.id);

    const areas = await initializeDefaultLifeAreas(userA.id);
    const areasB = await initializeDefaultLifeAreas(userB.id);
    const area = (key: string) => {
      const found = areas.find((item) => item.key === key);
      if (!found) throw new Error(`Missing ${key}`);
      return found;
    };
    const work = area('WORK');
    const learning = area('LEARNING');
    const sport = area('SPORT');
    const family = area('FAMILY');
    const rest = area('REST');

    const week = [
      ['work', work.id, '2026-05-04T08:00:00.000Z', '2026-05-04T18:00:00.000Z', 10 * 3600],
      ['learning', learning.id, '2026-05-05T08:00:00.000Z', '2026-05-05T12:00:00.000Z', 4 * 3600],
      ['sport', sport.id, '2026-05-06T08:00:00.000Z', '2026-05-06T10:00:00.000Z', 2 * 3600],
      ['family', family.id, '2026-05-07T08:00:00.000Z', '2026-05-07T11:00:00.000Z', 3 * 3600],
      ['rest', rest.id, '2026-05-08T08:00:00.000Z', '2026-05-08T09:00:00.000Z', 3600],
    ] as const;
    const created = [];
    for (const [title, lifeAreaId, startedAt, endedAt, durationSeconds] of week) {
      created.push(await prisma.timeEntry.create({
        data: {
          userId: userA.id,
          title,
          lifeAreaId,
          startedAt: new Date(startedAt),
          endedAt: new Date(endedAt),
          durationSeconds,
          timeZone: 'UTC',
          source: 'MANUAL',
        },
      }));
    }
    await prisma.timeEntry.create({
      data: {
        userId: userA.id,
        title: 'previous',
        lifeAreaId: work.id,
        startedAt: new Date('2026-04-28T08:00:00.000Z'),
        endedAt: new Date('2026-04-28T10:00:00.000Z'),
        durationSeconds: 2 * 3600,
        timeZone: 'UTC',
        source: 'MANUAL',
      },
    });
    await prisma.timeEntry.create({
      data: {
        userId: userB.id,
        title: 'foreign',
        lifeAreaId: areasB.find((item) => item.key === 'WORK')?.id,
        startedAt: new Date('2026-05-04T08:00:00.000Z'),
        endedAt: new Date('2026-05-04T13:00:00.000Z'),
        durationSeconds: 5 * 3600,
        timeZone: 'UTC',
        source: 'MANUAL',
      },
    });

    const now = new Date('2026-05-11T12:00:00.000Z');
    const analytics = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
      granularity: 'day',
    }, now);

    expect(analytics.totals.totalMs).toBe(20 * HOUR);
    expect(analytics.totals.entryCount).toBe(5);
    expect(analytics.totals.daysWithTime).toBe(5);
    expect(analytics.totals.calendarDays).toBe(7);
    expect(formatAnalyticsDuration(analytics.totals.totalMs / analytics.totals.calendarDays, 'ru')).toBe('2 ч 51 мин.');
    expect(analytics.areas.map((item) => [item.key, item.share])).toEqual([
      ['WORK', 50],
      ['LEARNING', 20],
      ['FAMILY', 15],
      ['SPORT', 10],
      ['REST', 5],
    ]);
    expect(analyticsIsBalanced(analytics)).toBe(true);
    expect(analytics.comparison.total).toMatchObject({ current: 20 * HOUR, previous: 2 * HOUR, percent: 900 });
    expect(analytics.projects).toEqual([expect.objectContaining({ projectId: null, ms: 20 * HOUR })]);

    const weekBuckets = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
      granularity: 'week',
    }, now);
    const monthBuckets = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
      granularity: 'month',
    }, now);
    expect(weekBuckets.totals.totalMs).toBe(analytics.totals.totalMs);
    expect(monthBuckets.totals.totalMs).toBe(analytics.totals.totalMs);
    expect(analyticsIsBalanced(weekBuckets)).toBe(true);
    expect(analyticsIsBalanced(monthBuckets)).toBe(true);

    const foreign = await getTimeAnalytics(userB.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
    }, now);
    expect(foreign.totals.totalMs).toBe(5 * HOUR);
    expect(foreign.areas.every((item) => item.lifeAreaId !== work.id)).toBe(true);

    const openWeek = new Date('2026-05-08T18:00:00.000Z');
    const learningGoal = await createLifeAreaGoal(userA.id, { lifeAreaId: learning.id, minSeconds: 5 * 3600, maxSeconds: null });
    const sportGoal = await createLifeAreaGoal(userA.id, { lifeAreaId: sport.id, minSeconds: 2 * 3600, maxSeconds: null });
    const workGoal = await createLifeAreaGoal(userA.id, { lifeAreaId: work.id, minSeconds: 20 * 3600, maxSeconds: 35 * 3600 });
    await expect(
      createLifeAreaGoal(userA.id, { lifeAreaId: learning.id, minSeconds: 3600, maxSeconds: null }),
    ).rejects.toMatchObject({ code: 'GOAL_ALREADY_EXISTS' });
    await expect(createLifeAreaGoal(userA.id, { lifeAreaId: rest.id, minSeconds: null, maxSeconds: null })).rejects.toMatchObject({ code: 'GOAL_BOUNDS_REQUIRED' });
    await expect(createLifeAreaGoal(userA.id, { lifeAreaId: rest.id, minSeconds: 10, maxSeconds: 5 })).rejects.toMatchObject({ code: 'GOAL_BOUNDS_INVALID' });
    await expect(createLifeAreaGoal(userB.id, { lifeAreaId: work.id, minSeconds: 3600, maxSeconds: null })).rejects.toMatchObject({ code: 'LIFE_AREA_NOT_FOUND' });
    await expect(updateLifeAreaGoal(userB.id, workGoal.id, { minSeconds: 3600, maxSeconds: null })).rejects.toMatchObject({ code: 'GOAL_NOT_FOUND' });

    const goalList = await listLifeAreaGoals(userA.id, 'UTC', openWeek);
    expect(goalList.week).toEqual({ dateFrom: '2026-05-04', dateTo: '2026-05-10', through: '2026-05-08' });
    expect(goalList.goals.find((goal) => goal.id === learningGoal.id)).toMatchObject({ trackedMs: 4 * HOUR, status: 'in-progress', participates: true });
    expect(goalList.goals.find((goal) => goal.id === sportGoal.id)?.status).toBe('min-reached');
    expect(goalList.goals.find((goal) => goal.id === workGoal.id)?.status).toBe('in-progress');

    const workRow = created[0];
    if (!workRow) throw new Error('Missing work entry');
    await updateTimeEntry(userA.id, workRow.id, {
      title: 'work',
      lifeAreaId: work.id,
      timeZone: 'UTC',
      startedAt: '2026-05-04T08:00:00.000Z',
      endedAt: '2026-05-04T17:00:00.000Z',
    }, now);
    const restRow = created[4];
    if (!restRow) throw new Error('Missing rest entry');
    await deleteTimeEntry(userA.id, restRow.id, {}, now);

    const edited = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
    }, now);
    expect(edited.totals.totalMs).toBe(18 * HOUR);
    expect(edited.areas.find((item) => item.key === 'WORK')?.ms).toBe(9 * HOUR);
    expect(edited.areas.find((item) => item.key === 'REST')?.ms ?? 0).toBe(0);
    expect(analyticsIsBalanced(edited)).toBe(true);

    await updateLifeArea(userA.id, sport.id, { color: '#115533', title: 'Движение' });
    const renamed = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
    }, now);
    expect(renamed.areas.find((item) => item.lifeAreaId === sport.id)).toMatchObject({
      color: '#115533',
      title: 'Движение',
      titleOverridden: true,
      ms: 2 * HOUR,
    });

    await archiveLifeArea(userA.id, sport.id);
    const archivedGoals = await listLifeAreaGoals(userA.id, 'UTC', openWeek);
    expect(archivedGoals.goals.find((goal) => goal.id === sportGoal.id)?.participates).toBe(false);
    const archivedAnalytics = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
    }, now);
    expect(archivedAnalytics.areas.find((item) => item.lifeAreaId === sport.id)).toMatchObject({ archived: true, ms: 2 * HOUR });

    await restoreLifeArea(userA.id, sport.id);
    expect((await listLifeAreaGoals(userA.id, 'UTC', openWeek)).goals.find((goal) => goal.id === sportGoal.id)?.participates).toBe(true);
    await updateLifeAreaGoal(userA.id, sportGoal.id, { isActive: false });
    expect((await listLifeAreaGoals(userA.id, 'UTC', openWeek)).goals.find((goal) => goal.id === sportGoal.id)?.participates).toBe(false);
    await deleteLifeAreaGoal(userA.id, learningGoal.id);
    expect(await prisma.timeEntry.count({ where: { userId: userA.id, lifeAreaId: learning.id, deletedAt: null } })).toBe(1);

    await prisma.timeEntry.create({
      data: {
        userId: userA.id,
        title: 'midnight',
        lifeAreaId: rest.id,
        startedAt: new Date('2026-05-10T23:00:00.000Z'),
        endedAt: new Date('2026-05-11T01:00:00.000Z'),
        durationSeconds: 2 * 3600,
        timeZone: 'UTC',
        source: 'MANUAL',
      },
    });
    const overnight = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-10',
      dateTo: '2026-05-11',
      timeZone: 'UTC',
      granularity: 'day',
    }, new Date('2026-05-12T00:00:00.000Z'));
    expect(overnight.buckets.map((bucket) => bucket.totalMs)).toEqual([HOUR, HOUR]);
    expect(overnight.totals.totalMs).toBe(2 * HOUR);

    const folder = await prisma.projectFolder.create({ data: { userId: userA.id, title: 'Clients', titleKey: `clients-${randomUUID()}` } });
    const project = await prisma.project.create({ data: { userId: userA.id, title: 'PacificVido', folderId: folder.id } });
    const task = await prisma.task.create({ data: { userId: userA.id, projectId: project.id, title: 'Screen' } });
    await prisma.timeEntry.create({
      data: {
        userId: userA.id,
        title: 'project',
        lifeAreaId: work.id,
        projectId: project.id,
        taskId: task.id,
        projectTitleSnapshot: project.title,
        taskTitleSnapshot: task.title,
        startedAt: new Date('2026-05-11T08:00:00.000Z'),
        endedAt: new Date('2026-05-11T09:00:00.000Z'),
        durationSeconds: 3600,
        timeZone: 'UTC',
        source: 'MANUAL',
      },
    });
    const byProject = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-11',
      dateTo: '2026-05-11',
      timeZone: 'UTC',
    }, new Date('2026-05-12T00:00:00.000Z'));
    expect(byProject.totals.totalMs).toBe(2 * HOUR);
    expect(byProject.projects.find((item) => item.projectId === project.id)).toMatchObject({
      title: 'PacificVido',
      folderTitle: 'Clients',
      ms: HOUR,
    });
    expect(byProject.projects.find((item) => item.projectId === project.id)?.tasks[0]).toMatchObject({ taskId: task.id, title: 'Screen', ms: HOUR });
    expect(analyticsIsBalanced(byProject)).toBe(true);

    const startedAt = new Date('2026-05-09T10:00:00.000Z');
    const active = await startTimeEntry(userA.id, {
      title: 'Still going',
      lifeAreaId: family.id,
      timeZone: 'UTC',
      idempotencyKey: 'mh012-active',
    }, startedAt);
    const runningNow = new Date('2026-05-09T10:40:00.000Z');
    const withTimer = await getTimeAnalytics(userA.id, {
      preset: 'custom',
      dateFrom: '2026-05-04',
      dateTo: '2026-05-10',
      timeZone: 'UTC',
    }, runningNow);
    expect(withTimer.activeTimer?.entryId).toBe(active.id);
    expect(withTimer.totals.activeMs).toBe(40 * 60 * 1000);
    expect(analyticsIsBalanced(withTimer)).toBe(true);
    const reread = await prisma.timeEntry.findUniqueOrThrow({ where: { id: active.id } });
    expect(reread.startedAt.toISOString()).toBe(startedAt.toISOString());
    expect(reread.endedAt).toBeNull();
    await stopTimeEntry(userA.id, active.id, { idempotencyKey: 'mh012-stop' }, new Date('2026-05-09T11:00:00.000Z'));

    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    createdUserIds.length = 0;
    expect(await counts()).toEqual(before);
  }, 180_000);
});
