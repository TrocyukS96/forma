import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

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

describe('time tracking on Neon', () => {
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
    const [users, tasks, projects, transactions, challenges, localTasks] = await Promise.all([
      prisma.user.count(),
      prisma.task.count(),
      prisma.project.count(),
      prisma.financeTransaction.count(),
      prisma.challenge.count(),
      prisma.weekLocalTask.count(),
    ]);
    return { users, tasks, projects, transactions, challenges, localTasks };
  }

  it('tracks one timer per user, keeps history, and isolates accounts', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the time tracking integration test');
    const before = await counts();
    const {
      getActiveTimeEntry,
      getTodayTimeEntries,
      listTimeEntries,
      resumeTimeEntry,
      startTimeEntry,
      stopTimeEntry,
      switchTimeEntry,
    } = await import('@/shared/lib/time-tracking/time-entry-service');
    const { initializeDefaultLifeAreas, listLifeAreas } = await import('@/shared/lib/time-tracking/life-area-service');

    const userA = await prisma.user.create({
      data: { email: `mh010-${randomUUID()}@example.test`, name: 'MH-010 A' },
    });
    const userB = await prisma.user.create({
      data: { email: `mh010-${randomUUID()}@example.test`, name: 'MH-010 B' },
    });
    createdUserIds.push(userA.id, userB.id);

    try {
      const firstAreas = await initializeDefaultLifeAreas(userA.id);
      const secondAreas = await listLifeAreas(userA.id);
      expect(firstAreas.filter((area) => area.isSystem)).toHaveLength(8);
      expect(secondAreas).toHaveLength(8);
      expect(new Set(secondAreas.map((area) => area.key)).size).toBe(8);
      const other = secondAreas.find((area) => area.key === 'OTHER');
      const work = secondAreas.find((area) => area.key === 'WORK');
      expect(other?.color).toBe('#9299A4');
      expect(work?.color).toBe('#5188D5');

      const areasB = await listLifeAreas(userB.id);
      expect(areasB.every((area) => !secondAreas.some((owned) => owned.id === area.id))).toBe(true);

      const freeStarted = new Date('2026-05-02T23:30:00.000Z');
      const free = await startTimeEntry(
        userA.id,
        { title: '  Пробежка  ', timeZone: 'UTC', idempotencyKey: 'mh010-free-start' },
        freeStarted
      );
      expect(free.title).toBe('Пробежка');
      expect(free.lifeAreaId).toBe(other?.id);
      expect(free.projectId).toBeNull();
      expect(free.taskId).toBeNull();
      const repeated = await startTimeEntry(
        userA.id,
        { title: 'Пробежка', timeZone: 'UTC', idempotencyKey: 'mh010-free-start' },
        freeStarted
      );
      expect(repeated.id).toBe(free.id);
      await expect(
        startTimeEntry(userA.id, { title: 'Другое', timeZone: 'UTC', idempotencyKey: 'mh010-free-start' }, freeStarted)
      ).rejects.toMatchObject({ code: 'IDEMPOTENCY_MISMATCH' });

      const active = await getActiveTimeEntry(userA.id, freeStarted);
      expect(active.entry?.id).toBe(free.id);
      const reread = await getActiveTimeEntry(userA.id, new Date('2026-05-02T23:40:00.000Z'));
      expect(reread.entry?.id).toBe(free.id);

      await expect(
        prisma.timeEntry.create({
          data: { userId: userA.id, title: 'Second', startedAt: freeStarted, timeZone: 'UTC' },
        })
      ).rejects.toThrow();
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);

      const freeEnded = new Date('2026-05-03T00:30:00.000Z');
      const stopped = await stopTimeEntry(userA.id, free.id, { idempotencyKey: 'mh010-free-stop' }, freeEnded);
      expect(stopped.endedAt).toBe(freeEnded.toISOString());
      expect(stopped.durationSeconds).toBe(3600);
      const stoppedAgain = await stopTimeEntry(userA.id, free.id, { idempotencyKey: 'mh010-free-stop' }, new Date('2026-05-03T02:00:00.000Z'));
      expect(stoppedAgain.endedAt).toBe(stopped.endedAt);
      expect(stoppedAgain.durationSeconds).toBe(3600);

      const firstDay = await listTimeEntries(userA.id, { date: '2026-05-02', timeZone: 'UTC' }, freeEnded);
      const secondDay = await listTimeEntries(userA.id, { date: '2026-05-03', timeZone: 'UTC' }, freeEnded);
      expect(firstDay.entries[0]?.overlapMs).toBe(30 * 60 * 1000);
      expect(secondDay.entries[0]?.overlapMs).toBe(30 * 60 * 1000);
      expect(firstDay.summary.totalMs).toBe(30 * 60 * 1000);
      expect(secondDay.summary.totalMs).toBe(30 * 60 * 1000);

      const project = await prisma.project.create({ data: { userId: userA.id, title: 'Pacific' } });
      const task = await prisma.task.create({
        data: { userId: userA.id, projectId: project.id, title: 'Собрать экран', completed: false },
      });
      const column = await prisma.taskColumn.create({
        data: {
          userId: userA.id,
          title: 'MH010 week',
          kind: 'week',
          dateFrom: new Date('2026-05-04T00:00:00.000Z'),
          dateTo: new Date('2026-05-10T00:00:00.000Z'),
        },
      });
      const local = await prisma.weekLocalTask.create({
        data: { userId: userA.id, weekColumnId: column.id, title: 'Локальная заметка' },
      });
      const foreignProject = await prisma.project.create({ data: { userId: userB.id, title: 'Foreign' } });
      const foreignTask = await prisma.task.create({ data: { userId: userB.id, title: 'Foreign task' } });
      const foreignLocal = await prisma.weekLocalTask.create({
        data: {
          userId: userB.id,
          weekColumnId: (
            await prisma.taskColumn.create({
              data: {
                userId: userB.id,
                title: 'MH010 week B',
                kind: 'week',
                dateFrom: new Date('2026-05-04T00:00:00.000Z'),
                dateTo: new Date('2026-05-10T00:00:00.000Z'),
              },
            })
          ).id,
          title: 'Foreign local',
        },
      });

      await expect(
        startTimeEntry(userA.id, { title: 'Nope', timeZone: 'UTC', projectId: foreignProject.id }, new Date('2026-05-03T08:00:00.000Z'))
      ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
      await expect(
        startTimeEntry(userA.id, { title: 'Nope', timeZone: 'UTC', taskId: foreignTask.id }, new Date('2026-05-03T08:00:00.000Z'))
      ).rejects.toMatchObject({ code: 'TASK_NOT_FOUND' });
      await expect(
        startTimeEntry(
          userA.id,
          { title: 'Nope', timeZone: 'UTC', weekLocalTaskId: foreignLocal.id },
          new Date('2026-05-03T08:00:00.000Z')
        )
      ).rejects.toMatchObject({ code: 'LOCAL_TASK_NOT_FOUND' });
      await expect(
        startTimeEntry(userA.id, { title: 'Nope', timeZone: 'UTC', lifeAreaId: areasB[0]?.id }, new Date('2026-05-03T08:00:00.000Z'))
      ).rejects.toMatchObject({ code: 'LIFE_AREA_NOT_FOUND' });
      await expect(
        startTimeEntry(
          userA.id,
          { title: 'Nope', timeZone: 'UTC', startedAt: '2020-01-01T00:00:00.000Z' },
          new Date('2026-05-03T08:00:00.000Z')
        )
      ).rejects.toMatchObject({ code: 'CLIENT_TIME_FORBIDDEN' });
      await expect(startTimeEntry(userA.id, { title: 'Nope', timeZone: 'Mars/Base' }, new Date())).rejects.toMatchObject({
        code: 'INVALID_TIME_ZONE',
      });

      const taskStarted = new Date('2026-05-03T09:00:00.000Z');
      const taskEntry = await startTimeEntry(
        userA.id,
        { title: 'Собрать экран', timeZone: 'UTC', taskId: task.id, lifeAreaId: work?.id, idempotencyKey: 'mh010-task' },
        taskStarted
      );
      expect(taskEntry.projectId).toBe(project.id);
      expect(taskEntry.taskId).toBe(task.id);
      expect(taskEntry.projectTitleSnapshot).toBe('Pacific');
      expect(taskEntry.taskTitleSnapshot).toBe('Собрать экран');
      const taskStopped = await stopTimeEntry(userA.id, taskEntry.id, {}, new Date('2026-05-03T09:20:00.000Z'));
      expect(taskStopped.durationSeconds).toBe(1200);
      const taskRow = await prisma.task.findUnique({ where: { id: task.id } });
      expect(taskRow?.completed).toBe(false);

      const localStarted = new Date('2026-05-03T10:00:00.000Z');
      const localEntry = await startTimeEntry(
        userA.id,
        { title: 'Локальная заметка', timeZone: 'UTC', weekLocalTaskId: local.id },
        localStarted
      );
      expect(localEntry.weekLocalTaskId).toBe(local.id);
      expect(localEntry.taskId).toBeNull();
      await stopTimeEntry(userA.id, localEntry.id, {}, new Date('2026-05-03T10:05:00.000Z'));

      const projectOnly = await startTimeEntry(
        userA.id,
        { title: 'Разбор проекта', timeZone: 'UTC', projectId: project.id },
        new Date('2026-05-03T11:00:00.000Z')
      );
      expect(projectOnly.projectId).toBe(project.id);
      expect(projectOnly.taskId).toBeNull();
      const switchAt = new Date('2026-05-03T11:15:00.000Z');
      const switched = await switchTimeEntry(
        userA.id,
        {
          expectedActiveId: projectOnly.id,
          title: 'Следующая деятельность',
          timeZone: 'UTC',
          idempotencyKey: 'mh010-switch',
        },
        switchAt
      );
      const previous = await prisma.timeEntry.findUnique({ where: { id: projectOnly.id } });
      expect(previous?.endedAt?.toISOString()).toBe(switchAt.toISOString());
      expect(switched.startedAt).toBe(switchAt.toISOString());
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);
      const lateStop = await stopTimeEntry(userA.id, projectOnly.id, {}, new Date('2026-05-03T12:00:00.000Z'));
      expect(lateStop.endedAt).toBe(switchAt.toISOString());
      expect((await getActiveTimeEntry(userA.id, switchAt)).entry?.id).toBe(switched.id);

      await expect(stopTimeEntry(userB.id, switched.id, {}, switchAt)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const userBTimer = await startTimeEntry(userB.id, { title: 'Независимо', timeZone: 'UTC' }, switchAt);
      expect((await getActiveTimeEntry(userA.id, switchAt)).entry?.id).toBe(switched.id);
      expect((await getActiveTimeEntry(userB.id, switchAt)).entry?.id).toBe(userBTimer.id);
      await stopTimeEntry(userB.id, userBTimer.id, {}, new Date(switchAt.getTime() + 60_000));
      await stopTimeEntry(userA.id, switched.id, {}, new Date(switchAt.getTime() + 60_000));

      const resumed = await resumeTimeEntry(userA.id, taskEntry.id, { timeZone: 'UTC', idempotencyKey: 'mh010-resume' }, new Date('2026-05-03T13:00:00.000Z'));
      const original = await prisma.timeEntry.findUnique({ where: { id: taskEntry.id } });
      expect(original?.endedAt?.toISOString()).toBe(taskStopped.endedAt);
      expect(resumed.id).not.toBe(taskEntry.id);
      expect(resumed.taskId).toBe(task.id);
      await stopTimeEntry(userA.id, resumed.id, {}, new Date('2026-05-03T13:10:00.000Z'));

      await prisma.task.delete({ where: { id: task.id } });
      const historical = await prisma.timeEntry.findUnique({ where: { id: taskEntry.id } });
      expect(historical).not.toBeNull();
      expect(historical?.taskId).toBeNull();
      expect(historical?.taskTitleSnapshot).toBe('Собрать экран');
      expect(historical?.projectTitleSnapshot).toBe('Pacific');
      const resumedAfterDelete = await resumeTimeEntry(
        userA.id,
        taskEntry.id,
        { timeZone: 'UTC', idempotencyKey: 'mh010-resume-after-delete' },
        new Date('2026-05-03T14:00:00.000Z')
      );
      expect(resumedAfterDelete.taskId).toBeNull();
      expect(resumedAfterDelete.taskTitleSnapshot).toBe('Собрать экран');
      await stopTimeEntry(userA.id, resumedAfterDelete.id, {}, new Date('2026-05-03T14:05:00.000Z'));

      await prisma.project.delete({ where: { id: project.id } });
      const afterProjectDelete = await prisma.timeEntry.findUnique({ where: { id: taskEntry.id } });
      expect(afterProjectDelete).not.toBeNull();
      expect(afterProjectDelete?.projectId).toBeNull();
      expect(afterProjectDelete?.projectTitleSnapshot).toBe('Pacific');

      const yesterdayActive = await startTimeEntry(
        userA.id,
        { title: 'Через полночь', timeZone: 'UTC' },
        new Date('2026-05-03T23:00:00.000Z')
      );
      const today = await getTodayTimeEntries(userA.id, 'UTC', new Date('2026-05-04T01:00:00.000Z'));
      const activeRow = today.entries.find((row) => row.id === yesterdayActive.id);
      expect(activeRow?.endedAt).toBeNull();
      expect(today.summary.activeMs).toBe(60 * 60 * 1000);
      expect(today.summary.totalMs).toBe(today.summary.completedMs + today.summary.activeMs);
      await stopTimeEntry(userA.id, yesterdayActive.id, {}, new Date('2026-05-04T01:00:00.000Z'));

      const index = await prisma.$queryRaw<Array<{ indexdef: string }>>`
        SELECT indexdef FROM pg_indexes WHERE indexname = 'TimeEntry_one_active_per_user'
      `;
      expect(index[0]?.indexdef).toContain('UNIQUE');
      expect(index[0]?.indexdef.toLowerCase()).toContain('where');
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
      createdUserIds.splice(0, createdUserIds.length);
      expect(await counts()).toEqual(before);
    }
  }, 180_000);

  it('lets the database reject a second active timer under parallel starts', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the time tracking integration test');
    const { startTimeEntry, switchTimeEntry } = await import('@/shared/lib/time-tracking/time-entry-service');
    const userA = await prisma.user.create({
      data: { email: `mh010-${randomUUID()}@example.test`, name: 'MH-010 race A' },
    });
    const userB = await prisma.user.create({
      data: { email: `mh010-${randomUUID()}@example.test`, name: 'MH-010 race B' },
    });
    createdUserIds.push(userA.id, userB.id);

    try {
      const raced = await Promise.allSettled([
        startTimeEntry(userA.id, { title: 'Вкладка 1', timeZone: 'UTC', idempotencyKey: 'mh010-race-1' }),
        startTimeEntry(userA.id, { title: 'Вкладка 2', timeZone: 'UTC', idempotencyKey: 'mh010-race-2' }),
      ]);
      const fulfilled = raced.filter((result) => result.status === 'fulfilled');
      const rejected = raced.filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(TimeTrackingRuleError);
      expect((rejected[0] as PromiseRejectedResult).reason.code).toBe('ACTIVE_TIMER_EXISTS');
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);

      const winner = (fulfilled[0] as PromiseFulfilledResult<{ id: string; title: string }>).value;
      const winnerKey = winner.title === 'Вкладка 1' ? 'mh010-race-1' : 'mh010-race-2';
      const [replay, userBTimer] = await Promise.all([
        startTimeEntry(userA.id, { title: winner.title, timeZone: 'UTC', idempotencyKey: winnerKey }),
        startTimeEntry(userB.id, { title: 'Пользователь B', timeZone: 'UTC', idempotencyKey: 'mh010-user-b' }),
      ]);
      expect(replay.id).toBe(winner.id);
      expect(userBTimer.id).not.toBe(winner.id);
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);
      expect(await prisma.timeEntry.count({ where: { userId: userB.id, endedAt: null } })).toBe(1);

      const active = await prisma.timeEntry.findFirst({ where: { userId: userA.id, endedAt: null } });
      const switched = await Promise.allSettled([
        switchTimeEntry(userA.id, {
          expectedActiveId: active?.id,
          title: 'Переключение 1',
          timeZone: 'UTC',
          idempotencyKey: 'mh010-switch-race-1',
        }),
        switchTimeEntry(userA.id, {
          expectedActiveId: active?.id,
          title: 'Переключение 2',
          timeZone: 'UTC',
          idempotencyKey: 'mh010-switch-race-2',
        }),
      ]);
      expect(switched.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(switched.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
      createdUserIds.splice(0, createdUserIds.length);
    }
  }, 180_000);
});
