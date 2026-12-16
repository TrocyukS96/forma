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

describe('time history on Neon', () => {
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
    const [users, tasks, projects, transactions, challenges, entries] = await Promise.all([
      prisma.user.count(),
      prisma.task.count(),
      prisma.project.count(),
      prisma.financeTransaction.count(),
      prisma.challenge.count(),
      prisma.timeEntry.count(),
    ]);
    return { users, tasks, projects, transactions, challenges, entries };
  }

  it('edits history, protects overlaps, and keeps life-area history', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the time history integration test');
    const before = await counts();
    const {
      createManualTimeEntry,
      deleteTimeEntry,
      getActiveTimeEntry,
      listTimeEntries,
      startTimeEntry,
      stopTimeEntry,
      updateTimeEntry,
    } = await import('@/shared/lib/time-tracking/time-entry-service');
    const { archiveLifeArea, createLifeArea, listLifeAreas, restoreLifeArea, updateLifeArea } = await import(
      '@/shared/lib/time-tracking/life-area-service'
    );

    const userA = await prisma.user.create({ data: { email: `mh011-${randomUUID()}@example.test`, name: 'MH-011 A' } });
    const userB = await prisma.user.create({ data: { email: `mh011-${randomUUID()}@example.test`, name: 'MH-011 B' } });
    createdUserIds.push(userA.id, userB.id);
    const now = new Date('2026-12-02T12:00:00.000Z');
    const zone = 'UTC';

    try {
      const areas = await listLifeAreas(userA.id);
      const work = areas.find((area) => area.key === 'WORK');
      const learning = areas.find((area) => area.key === 'LEARNING');
      const sport = areas.find((area) => area.key === 'SPORT');
      const other = areas.find((area) => area.key === 'OTHER');
      if (!work || !learning || !sport || !other) throw new Error('missing spheres');

      const manual = (title: string, lifeAreaId: string, start: string, end: string, extra: Record<string, unknown> = {}) =>
        createManualTimeEntry(
          userA.id,
          {
            title,
            lifeAreaId,
            timeZone: zone,
            startedAt: `2026-12-01T${start}:00.000Z`,
            endedAt: `2026-12-01T${end}:00.000Z`,
            ...extra,
          },
          now
        );

      const workEntry = await manual('Работа', work.id, '09:00', '11:00', { durationSeconds: 1, idempotencyKey: 'mh011-work' });
      const learningEntry = await manual('Обучение', learning.id, '11:15', '12:45');
      const sportEntry = await manual('Спорт', sport.id, '17:00', '18:00');
      expect(workEntry.source).toBe('MANUAL');
      expect(workEntry.durationSeconds).toBe(120 * 60);
      expect(await getActiveTimeEntry(userA.id, now)).toMatchObject({ entry: null });
      const repeated = await manual('Работа', work.id, '09:00', '11:00', { idempotencyKey: 'mh011-work' });
      expect(repeated.id).toBe(workEntry.id);

      const day = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone }, now);
      expect(day.summary.totalMs).toBe(270 * 60 * 1000);
      expect(day.summary.entryCount).toBe(3);

      await expect(manual('Пересечение', learning.id, '10:00', '11:30')).rejects.toMatchObject({ code: 'INTERVAL_OVERLAP' });
      await expect(manual('Нуль', work.id, '08:00', '08:00')).rejects.toMatchObject({ code: 'INVALID_INTERVAL' });
      await expect(
        createManualTimeEntry(
          userA.id,
          { title: 'Назад', lifeAreaId: work.id, timeZone: zone, startedAt: '2026-12-01T08:00:00.000Z', endedAt: '2026-12-01T07:00:00.000Z' },
          now
        )
      ).rejects.toMatchObject({ code: 'INVALID_INTERVAL' });
      await expect(
        createManualTimeEntry(
          userA.id,
          { title: 'Будущее', lifeAreaId: work.id, timeZone: zone, startedAt: '2026-12-02T11:00:00.000Z', endedAt: '2026-12-02T13:00:00.000Z' },
          now
        )
      ).rejects.toMatchObject({ code: 'ENDED_IN_FUTURE' });

      const adjacent = await manual('Рядом', other.id, '11:00', '11:15');
      expect(adjacent.durationSeconds).toBe(15 * 60);
      await deleteTimeEntry(userA.id, adjacent.id, {}, now);

      const shortened = await updateTimeEntry(
        userA.id,
        workEntry.id,
        {
          title: 'Работа',
          lifeAreaId: work.id,
          timeZone: zone,
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: '2026-12-01T10:30:00.000Z',
          durationSeconds: 1,
        },
        now
      );
      expect(shortened.durationSeconds).toBe(90 * 60);
      expect(shortened.source).toBe('MANUAL');
      const afterEdit = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone }, now);
      expect(afterEdit.summary.totalMs).toBe(240 * 60 * 1000);

      await updateTimeEntry(
        userA.id,
        shortened.id,
        {
          title: 'Работа',
          lifeAreaId: shortened.lifeAreaId,
          timeZone: zone,
          startedAt: shortened.startedAt,
          endedAt: shortened.endedAt,
        },
        now
      );
      const selfEdit = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone }, now);
      expect(selfEdit.summary.totalMs).toBe(240 * 60 * 1000);

      await deleteTimeEntry(userA.id, sportEntry.id, { idempotencyKey: 'mh011-delete-sport' }, now);
      await deleteTimeEntry(userA.id, sportEntry.id, { idempotencyKey: 'mh011-delete-sport' }, now);
      const afterDelete = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone }, now);
      expect(afterDelete.summary.totalMs).toBe(180 * 60 * 1000);
      expect(afterDelete.entries.some((entry) => entry.id === sportEntry.id)).toBe(false);
      const replayed = await manual('Работа', work.id, '09:00', '11:00', { idempotencyKey: 'mh011-work' });
      expect(replayed.id).toBe(workEntry.id);
      const removed = await manual('Лишнее', other.id, '15:00', '15:30', { idempotencyKey: 'mh011-removed' });
      await deleteTimeEntry(userA.id, removed.id, {}, now);
      await expect(manual('Лишнее', other.id, '15:00', '15:30', { idempotencyKey: 'mh011-removed' })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(await prisma.timeEntry.count({ where: { id: removed.id, deletedAt: null } })).toBe(0);

      const renamed = await updateLifeArea(userA.id, learning.id, { title: 'Курсы' });
      expect(renamed.titleOverridden).toBe(true);
      expect(renamed.key).toBe('LEARNING');
      const kept = await prisma.timeEntry.findUnique({ where: { id: learningEntry.id } });
      expect(kept?.durationSeconds).toBe(90 * 60);
      const archived = await archiveLifeArea(userA.id, learning.id);
      expect(archived.archivedAt).not.toBeNull();
      expect(await prisma.timeEntry.count({ where: { id: learningEntry.id, deletedAt: null } })).toBe(1);
      await expect(manual('Снова курсы', learning.id, '13:00', '14:00')).rejects.toMatchObject({ code: 'LIFE_AREA_ARCHIVED' });
      const restored = await restoreLifeArea(userA.id, learning.id);
      expect(restored.archivedAt).toBeNull();

      const custom = await createLifeArea(userA.id, { title: '  Музыка  ', color: '#C779AB', icon: 'music' });
      expect(custom.isSystem).toBe(false);
      expect(custom.title).toBe('Музыка');
      await expect(createLifeArea(userA.id, { title: 'музыка', color: '#111111', icon: 'music' })).rejects.toMatchObject({
        code: 'LIFE_AREA_TITLE_TAKEN',
      });
      await expect(createLifeArea(userB.id, { title: 'Музыка', color: '#111111', icon: 'music' })).resolves.toMatchObject({
        title: 'Музыка',
      });
      await expect(updateLifeArea(userB.id, custom.id, { title: 'Чужое' })).rejects.toMatchObject({ code: 'LIFE_AREA_NOT_FOUND' });
      await expect(archiveLifeArea(userA.id, other.id)).rejects.toMatchObject({ code: 'LIFE_AREA_PROTECTED' });

      const colored = await updateLifeArea(userA.id, work.id, { color: '#123456', icon: 'laptop' });
      expect(colored.color).toBe('#123456');
      const visible = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, lifeAreaIds: work.id }, now);
      expect(visible.entries.every((entry) => entry.lifeAreaId === work.id)).toBe(true);
      expect(visible.summary.totalMs).toBe(90 * 60 * 1000);
      const found = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, search: 'обуч' }, now);
      expect(found.entries.map((entry) => entry.id)).toEqual([learningEntry.id]);
      const page = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, limit: 1 }, now);
      expect(page.entries).toHaveLength(1);
      expect(page.summary.entryCount).toBe(2);
      expect(page.nextCursor).toBeTruthy();

      const project = await prisma.project.create({ data: { userId: userA.id, title: 'Pacific' } });
      const task = await prisma.task.create({ data: { userId: userA.id, projectId: project.id, title: 'Собрать экран', completed: false } });
      const linked = await updateTimeEntry(
        userA.id,
        learningEntry.id,
        {
          title: 'Обучение',
          lifeAreaId: learning.id,
          projectId: project.id,
          taskId: task.id,
          timeZone: zone,
          startedAt: learningEntry.startedAt,
          endedAt: learningEntry.endedAt,
        },
        now
      );
      expect(linked.projectTitleSnapshot).toBe('Pacific');
      expect(linked.taskTitleSnapshot).toBe('Собрать экран');
      expect(linked.durationSeconds).toBe(90 * 60);
      const byProject = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, projectIds: project.id }, now);
      expect(byProject.entries.map((entry) => entry.id)).toEqual([learningEntry.id]);
      const withoutProject = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, projectIds: 'none' }, now);
      expect(withoutProject.entries.every((entry) => entry.projectId == null)).toBe(true);
      const byTask = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, taskId: task.id }, now);
      expect(byTask.summary.totalMs).toBe(90 * 60 * 1000);
      const withoutTask = await listTimeEntries(userA.id, { date: '2026-12-01', timeZone: zone, taskId: 'none' }, now);
      expect(withoutTask.entries.every((entry) => entry.taskId == null)).toBe(true);

      await prisma.task.delete({ where: { id: task.id } });
      const orphan = await prisma.timeEntry.findUnique({ where: { id: learningEntry.id } });
      expect(orphan?.taskId).toBeNull();
      expect(orphan?.taskTitleSnapshot).toBe('Собрать экран');
      const renamedOrphan = await updateTimeEntry(
        userA.id,
        learningEntry.id,
        {
          title: 'Обучение без задачи',
          lifeAreaId: learning.id,
          projectId: project.id,
          taskId: null,
          timeZone: zone,
          startedAt: learningEntry.startedAt,
          endedAt: learningEntry.endedAt,
        },
        now
      );
      expect(renamedOrphan.title).toBe('Обучение без задачи');
      expect(renamedOrphan.taskTitleSnapshot).toBe('Собрать экран');

      const timerStart = new Date('2026-12-01T19:00:00.000Z');
      const active = await startTimeEntry(userA.id, { title: 'Вечер', lifeAreaId: work.id, timeZone: zone }, timerStart);
      const beforeActive = await createManualTimeEntry(
        userA.id,
        {
          title: 'До таймера',
          lifeAreaId: other.id,
          timeZone: zone,
          startedAt: '2026-12-01T18:00:00.000Z',
          endedAt: '2026-12-01T19:00:00.000Z',
        },
        new Date('2026-12-01T20:00:00.000Z')
      );
      expect(beforeActive.endedAt).toBe('2026-12-01T19:00:00.000Z');
      await expect(
        createManualTimeEntry(
          userA.id,
          {
            title: 'Поверх таймера',
            lifeAreaId: other.id,
            timeZone: zone,
            startedAt: '2026-12-01T18:30:00.000Z',
            endedAt: '2026-12-01T19:30:00.000Z',
          },
          new Date('2026-12-01T20:00:00.000Z')
        )
      ).rejects.toMatchObject({ code: 'INTERVAL_OVERLAP' });
      const stillActive = await getActiveTimeEntry(userA.id, new Date('2026-12-01T20:00:00.000Z'));
      expect(stillActive.entry?.id).toBe(active.id);
      expect(stillActive.entry?.startedAt).toBe(timerStart.toISOString());
      await expect(deleteTimeEntry(userA.id, active.id, {}, new Date('2026-12-01T20:00:00.000Z'))).rejects.toMatchObject({
        code: 'ACTIVE_ENTRY_LOCKED',
      });
      await expect(archiveLifeArea(userA.id, work.id)).rejects.toMatchObject({ code: 'LIFE_AREA_IN_USE' });
      const stopped = await stopTimeEntry(userA.id, active.id, {}, new Date('2026-12-01T20:00:00.000Z'));
      expect(stopped.source).toBe('TIMER');
      const editedTimer = await updateTimeEntry(
        userA.id,
        stopped.id,
        {
          title: 'Вечернее',
          lifeAreaId: work.id,
          timeZone: zone,
          startedAt: stopped.startedAt,
          endedAt: stopped.endedAt,
        },
        new Date('2026-12-01T21:00:00.000Z')
      );
      expect(editedTimer.source).toBe('TIMER');

      const hidden = await listTimeEntries(userB.id, { date: '2026-12-01', timeZone: zone }, now);
      expect(hidden.entries).toHaveLength(0);
      expect(hidden.summary.totalMs).toBe(0);

      const wide = await listTimeEntries(
        userA.id,
        { dateFrom: '2026-12-01', dateTo: '2026-12-02', timeZone: 'Europe/Moscow' },
        new Date('2026-12-02T12:00:00.000Z')
      );
      const stored = await prisma.timeEntry.findMany({ where: { userId: userA.id, deletedAt: null } });
      const expected = stored.reduce((sum, row) => sum + (row.durationSeconds ?? 0), 0) * 1000;
      expect(wide.summary.totalMs).toBe(expected);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
      createdUserIds.splice(0, createdUserIds.length);
      expect(await counts()).toEqual(before);
    }
  }, 180_000);

  it('rejects overlapping manual writes and a racing timer without merging rows', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the time history integration test');
    const { createManualTimeEntry, getActiveTimeEntry, startTimeEntry } = await import('@/shared/lib/time-tracking/time-entry-service');
    const { listLifeAreas } = await import('@/shared/lib/time-tracking/life-area-service');
    const userA = await prisma.user.create({ data: { email: `mh011-${randomUUID()}@example.test`, name: 'MH-011 race' } });
    createdUserIds.push(userA.id);
    try {
      const areas = await listLifeAreas(userA.id);
      const work = areas.find((area) => area.key === 'WORK');
      if (!work) throw new Error('missing sphere');
      const now = new Date('2026-11-02T15:00:00.000Z');
      const body = (title: string, start: string, end: string) => ({
        title,
        lifeAreaId: work.id,
        timeZone: 'UTC',
        startedAt: start,
        endedAt: end,
        idempotencyKey: `mh011-${title}`,
      });
      const raced = await Promise.allSettled([
        createManualTimeEntry(userA.id, body('one', '2026-11-01T09:00:00.000Z', '2026-11-01T11:00:00.000Z'), now),
        createManualTimeEntry(userA.id, body('two', '2026-11-01T10:00:00.000Z', '2026-11-01T12:00:00.000Z'), now),
      ]);
      expect(raced.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(raced.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect((raced.find((result) => result.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(TimeTrackingRuleError);
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, deletedAt: null } })).toBe(1);

      const later = new Date('2026-11-03T12:00:00.000Z');
      const [timer, manual] = await Promise.allSettled([
        startTimeEntry(userA.id, { title: 'Сейчас', lifeAreaId: work.id, timeZone: 'UTC', idempotencyKey: 'mh011-live' }, later),
        createManualTimeEntry(
          userA.id,
          {
            title: 'Раньше',
            lifeAreaId: work.id,
            timeZone: 'UTC',
            startedAt: '2026-11-03T09:00:00.000Z',
            endedAt: '2026-11-03T11:00:00.000Z',
            idempotencyKey: 'mh011-before-live',
          },
          later
        ),
      ]);
      expect(timer.status).toBe('fulfilled');
      expect(manual.status).toBe('fulfilled');
      const active = await getActiveTimeEntry(userA.id, later);
      expect(active.entry?.startedAt).toBe(later.toISOString());
      expect(await prisma.timeEntry.count({ where: { userId: userA.id, endedAt: null } })).toBe(1);
    } finally {
      await prisma.user.deleteMany({ where: { id: userA.id } });
      createdUserIds.splice(0, createdUserIds.length);
    }
  }, 180_000);
});
