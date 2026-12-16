import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '@/shared/lib/db';
import {
  calendarDateOfInstant,
  calendarDaysBetween,
  isRealIsoDate,
} from '@/shared/lib/planner/calendar-date';
import { initializeDefaultLifeAreas } from '@/shared/lib/time-tracking/life-area-service';
import {
  assertLinkCombination,
  assertNoClientClock,
  hashTimeTrackingPayload,
  optionalRelationId,
  parseDescription,
  parseIdempotencyKey,
  parseTimeZone,
  parseTitle,
} from '@/shared/lib/time-tracking/time-entry-rules';
import {
  calculateDailyTimeSummary,
  calculateDurationMs,
  durationSecondsFrom,
  overlapMs,
  rangeBounds,
  type DailyTimeSummary,
} from '@/shared/lib/time-tracking/time-entry-stats';

export { calculateDailyTimeSummary, calculateDurationMs as calculateDuration };
import {
  TimeTrackingRuleError,
  isTimeTrackingRuleError,
  type TimeEntryView,
} from '@/shared/lib/time-tracking/time-tracking-error';

const entryInclude = { lifeArea: true } as const;

type TimeTrackingDb = PrismaClient | Prisma.TransactionClient;
type EntryRow = Prisma.TimeEntryGetPayload<{ include: typeof entryInclude }>;

export interface TimeEntryList {
  entries: TimeEntryView[];
  summary: DailyTimeSummary;
  serverNow: string;
  nextCursor: string | null;
}

interface ResolvedLinks {
  projectId: string | null;
  taskId: string | null;
  weekLocalTaskId: string | null;
  lifeAreaId: string;
  projectTitleSnapshot: string;
  taskTitleSnapshot: string;
}

interface StartDraft {
  title: string;
  description: string;
  projectId: string | null;
  taskId: string | null;
  weekLocalTaskId: string | null;
  lifeAreaId: string | null;
  timeZone: string;
  idempotencyKey: string | null;
}

function dbClient(db?: PrismaClient): PrismaClient {
  return db ?? prisma;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prismaCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return null;
}

function toView(row: EntryRow, overlap?: number): TimeEntryView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    projectId: row.projectId,
    taskId: row.taskId,
    weekLocalTaskId: row.weekLocalTaskId,
    lifeAreaId: row.lifeAreaId,
    lifeAreaKey: row.lifeArea?.key ?? null,
    lifeAreaColor: row.lifeArea?.color ?? null,
    lifeAreaIcon: row.lifeArea?.icon ?? null,
    projectTitleSnapshot: row.projectTitleSnapshot,
    taskTitleSnapshot: row.taskTitleSnapshot,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    durationSeconds: row.durationSeconds,
    timeZone: row.timeZone,
    ...(overlap == null ? {} : { overlapMs: overlap }),
  };
}

const transactionOptions = { maxWait: 15_000, timeout: 30_000 } as const;

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  // Row lock for the whole transaction. A raw SELECT FOR UPDATE is retried by the
  // shared Prisma extension when Postgres reports a closed transaction, so the
  // lock is taken with a normal UPDATE of the owner's updatedAt.
  const locked = await tx.user.updateMany({
    where: { id: userId },
    data: { updatedAt: new Date() },
  });
  if (locked.count !== 1) throw new TimeTrackingRuleError('NOT_FOUND');
}

function runLocked<T>(db: PrismaClient, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(fn, transactionOptions);
}

async function loadEntry(db: TimeTrackingDb, userId: string, id: string): Promise<EntryRow | null> {
  return db.timeEntry.findFirst({ where: { id, userId }, include: entryInclude });
}

async function loadActive(db: TimeTrackingDb, userId: string): Promise<EntryRow | null> {
  return db.timeEntry.findFirst({ where: { userId, endedAt: null }, include: entryInclude });
}

function parseStartDraft(body: unknown): StartDraft {
  if (!isRecord(body)) throw new TimeTrackingRuleError('TITLE_REQUIRED');
  assertNoClientClock(body);
  return {
    title: parseTitle(body.title),
    description: parseDescription(body.description),
    projectId: optionalRelationId(body.projectId, 'PROJECT_NOT_FOUND'),
    taskId: optionalRelationId(body.taskId, 'TASK_NOT_FOUND'),
    weekLocalTaskId: optionalRelationId(body.weekLocalTaskId, 'LOCAL_TASK_NOT_FOUND'),
    lifeAreaId: optionalRelationId(body.lifeAreaId, 'LIFE_AREA_NOT_FOUND'),
    timeZone: parseTimeZone(body.timeZone),
    idempotencyKey: parseIdempotencyKey(body.idempotencyKey ?? body.clientRequestId),
  };
}

function startHash(operation: string, draft: StartDraft, extra: Record<string, unknown> = {}): string {
  return hashTimeTrackingPayload(operation, {
    title: draft.title,
    description: draft.description,
    projectId: draft.projectId,
    taskId: draft.taskId,
    weekLocalTaskId: draft.weekLocalTaskId,
    lifeAreaId: draft.lifeAreaId,
    timeZone: draft.timeZone,
    ...extra,
  });
}

async function resolveLinks(tx: Prisma.TransactionClient, userId: string, draft: StartDraft): Promise<ResolvedLinks> {
  const areas = await initializeDefaultLifeAreas(userId, tx);
  let lifeArea = draft.lifeAreaId ? areas.find((area) => area.id === draft.lifeAreaId) ?? null : null;
  if (draft.lifeAreaId && !lifeArea) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  if (!lifeArea) lifeArea = areas.find((area) => area.key === 'OTHER') ?? null;
  if (!lifeArea) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  if (lifeArea.archivedAt) throw new TimeTrackingRuleError('LIFE_AREA_ARCHIVED');

  let taskProjectId: string | null = null;
  let projectTitle = '';
  let taskTitle = '';

  if (draft.taskId) {
    const task = await tx.task.findFirst({
      where: { id: draft.taskId, userId },
      include: { project: true },
    });
    if (!task) throw new TimeTrackingRuleError('TASK_NOT_FOUND');
    taskProjectId = task.projectId;
    taskTitle = task.title;
    projectTitle = task.project?.title ?? '';
  }

  const linked = assertLinkCombination({
    taskId: draft.taskId,
    weekLocalTaskId: draft.weekLocalTaskId,
    projectId: draft.projectId,
    taskProjectId,
  });

  if (draft.weekLocalTaskId) {
    const local = await tx.weekLocalTask.findFirst({ where: { id: draft.weekLocalTaskId, userId } });
    if (!local) throw new TimeTrackingRuleError('LOCAL_TASK_NOT_FOUND');
    taskTitle = local.title;
  }

  if (!draft.taskId && linked.projectId) {
    const project = await tx.project.findFirst({ where: { id: linked.projectId, userId } });
    if (!project) throw new TimeTrackingRuleError('PROJECT_NOT_FOUND');
    projectTitle = project.title;
  }

  return {
    projectId: linked.projectId,
    taskId: draft.taskId,
    weekLocalTaskId: draft.weekLocalTaskId,
    lifeAreaId: lifeArea.id,
    projectTitleSnapshot: projectTitle,
    taskTitleSnapshot: taskTitle,
  };
}

async function replay(
  tx: Prisma.TransactionClient,
  userId: string,
  operation: string,
  key: string | null,
  hash: string
): Promise<EntryRow | null> {
  if (!key) return null;
  const request = await tx.timeTrackingRequest.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
  });
  if (!request) return null;
  if (request.operation !== operation || request.payloadHash !== hash) {
    throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
  }
  const entry = await loadEntry(tx, userId, request.entryId);
  if (!entry) throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
  return entry;
}

async function remember(
  tx: Prisma.TransactionClient,
  userId: string,
  operation: string,
  key: string | null,
  hash: string,
  entryId: string
): Promise<void> {
  if (!key) return;
  await tx.timeTrackingRequest.create({
    data: { userId, operation, idempotencyKey: key, payloadHash: hash, entryId },
  });
}

async function createOpenEntry(
  tx: Prisma.TransactionClient,
  userId: string,
  draft: StartDraft,
  links: ResolvedLinks,
  now: Date
): Promise<EntryRow> {
  return tx.timeEntry.create({
    data: {
      userId,
      title: draft.title,
      description: draft.description,
      projectId: links.projectId,
      taskId: links.taskId,
      weekLocalTaskId: links.weekLocalTaskId,
      lifeAreaId: links.lifeAreaId,
      projectTitleSnapshot: links.projectTitleSnapshot,
      taskTitleSnapshot: links.taskTitleSnapshot,
      startedAt: now,
      endedAt: null,
      durationSeconds: null,
      timeZone: draft.timeZone,
      idempotencyKey: draft.idempotencyKey,
    },
    include: entryInclude,
  });
}

async function activeConflict(db: TimeTrackingDb, userId: string): Promise<TimeTrackingRuleError> {
  const active = await loadActive(db, userId);
  return new TimeTrackingRuleError('ACTIVE_TIMER_EXISTS', active ? toView(active) : null);
}

async function recoverIdempotent(
  db: PrismaClient,
  userId: string,
  operation: string,
  key: string | null,
  hash: string
): Promise<EntryRow | null> {
  if (!key) return null;
  const request = await db.timeTrackingRequest.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
  });
  if (!request) return null;
  if (request.operation !== operation || request.payloadHash !== hash) {
    throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
  }
  return loadEntry(db, userId, request.entryId);
}

function rethrowKnown(error: unknown): never {
  if (isTimeTrackingRuleError(error)) throw error;
  if (prismaCode(error) === 'P2003' || prismaCode(error) === 'P2025') {
    throw new TimeTrackingRuleError('NOT_FOUND');
  }
  throw error;
}

export async function getActiveTimeEntry(
  userId: string,
  now = new Date(),
  db?: PrismaClient
): Promise<{ entry: TimeEntryView | null; serverNow: string }> {
  const row = await loadActive(dbClient(db), userId);
  return { entry: row ? toView(row) : null, serverNow: now.toISOString() };
}

export async function startTimeEntry(userId: string, body: unknown, now = new Date(), db?: PrismaClient): Promise<TimeEntryView> {
  const draft = parseStartDraft(body);
  const hash = startHash('start', draft);
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'start', draft.idempotencyKey, hash);
      if (previous) return previous;
      const active = await loadActive(tx, userId);
      if (active) throw new TimeTrackingRuleError('ACTIVE_TIMER_EXISTS', toView(active));
      const links = await resolveLinks(tx, userId, draft);
      const created = await createOpenEntry(tx, userId, draft, links, now);
      await remember(tx, userId, 'start', draft.idempotencyKey, hash, created.id);
      return created;
    });
    return toView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    if (prismaCode(error) === 'P2002') {
      const recovered = await recoverIdempotent(client, userId, 'start', draft.idempotencyKey, hash);
      if (recovered) return toView(recovered);
      throw await activeConflict(client, userId);
    }
    rethrowKnown(error);
  }
}

export async function stopTimeEntry(
  userId: string,
  entryId: string,
  body: unknown = {},
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('NOT_FOUND');
  assertNoClientClock(body);
  const idempotencyKey = parseIdempotencyKey(body.idempotencyKey ?? body.clientRequestId);
  const hash = hashTimeTrackingPayload('stop', { entryId });
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'stop', idempotencyKey, hash);
      if (previous) return previous;
      const current = await loadEntry(tx, userId, entryId);
      if (!current) throw new TimeTrackingRuleError('NOT_FOUND');
      if (current.endedAt) return current;
      const durationSeconds = durationSecondsFrom(current.startedAt, now);
      const updated = await tx.timeEntry.update({
        where: { id: current.id },
        data: { endedAt: now, durationSeconds },
        include: entryInclude,
      });
      await remember(tx, userId, 'stop', idempotencyKey, hash, updated.id);
      return updated;
    });
    return toView(row);
  } catch (error) {
    rethrowKnown(error);
  }
}

export async function switchTimeEntry(userId: string, body: unknown, now = new Date(), db?: PrismaClient): Promise<TimeEntryView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('ACTIVE_TIMER_CONFLICT');
  const expectedActiveId = optionalRelationId(body.expectedActiveId, 'ACTIVE_TIMER_CONFLICT');
  if (!expectedActiveId) throw new TimeTrackingRuleError('ACTIVE_TIMER_CONFLICT');
  const draft = parseStartDraft(body);
  const hash = startHash('switch', draft, { expectedActiveId });
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'switch', draft.idempotencyKey, hash);
      if (previous) return previous;
      const current = await loadEntry(tx, userId, expectedActiveId);
      const active = await loadActive(tx, userId);
      if (!current || current.endedAt || !active || active.id !== expectedActiveId) {
        throw new TimeTrackingRuleError('ACTIVE_TIMER_CONFLICT', active ? toView(active) : null);
      }
      const links = await resolveLinks(tx, userId, draft);
      await tx.timeEntry.update({
        where: { id: current.id },
        data: { endedAt: now, durationSeconds: durationSecondsFrom(current.startedAt, now) },
      });
      const created = await createOpenEntry(tx, userId, draft, links, now);
      await remember(tx, userId, 'switch', draft.idempotencyKey, hash, created.id);
      return created;
    });
    return toView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    if (prismaCode(error) === 'P2002') {
      const recovered = await recoverIdempotent(client, userId, 'switch', draft.idempotencyKey, hash);
      if (recovered) return toView(recovered);
      const active = await loadActive(client, userId);
      throw new TimeTrackingRuleError('ACTIVE_TIMER_CONFLICT', active ? toView(active) : null);
    }
    rethrowKnown(error);
  }
}

async function reusableDraft(
  tx: Prisma.TransactionClient,
  userId: string,
  source: EntryRow,
  timeZone: string,
  idempotencyKey: string | null,
  lifeAreaId: string | null
): Promise<{ draft: StartDraft; links: ResolvedLinks }> {
  let taskId = source.taskId;
  let projectId = source.projectId;
  let weekLocalTaskId = source.weekLocalTaskId;
  let projectTitle = source.projectTitleSnapshot;
  let taskTitle = source.taskTitleSnapshot;

  if (taskId && weekLocalTaskId) weekLocalTaskId = null;

  if (taskId) {
    const task = await tx.task.findFirst({ where: { id: taskId, userId }, include: { project: true } });
    if (!task) {
      taskId = null;
      projectId = null;
    } else {
      taskTitle = task.title;
      projectId = task.projectId;
      projectTitle = task.project?.title ?? source.projectTitleSnapshot;
      if (!task.projectId) projectTitle = source.projectTitleSnapshot;
    }
  } else if (projectId) {
    const project = await tx.project.findFirst({ where: { id: projectId, userId } });
    if (!project) projectId = null;
    else projectTitle = project.title;
  }

  if (weekLocalTaskId) {
    const local = await tx.weekLocalTask.findFirst({ where: { id: weekLocalTaskId, userId } });
    if (!local) weekLocalTaskId = null;
    else taskTitle = local.title;
  }

  const draft: StartDraft = {
    title: source.title,
    description: source.description,
    projectId,
    taskId,
    weekLocalTaskId,
    lifeAreaId,
    timeZone,
    idempotencyKey,
  };
  const links = await resolveLinks(tx, userId, draft);
  return {
    draft,
    links: {
      ...links,
      projectTitleSnapshot: projectTitle,
      taskTitleSnapshot: taskTitle,
    },
  };
}

export async function resumeTimeEntry(
  userId: string,
  entryId: string,
  body: unknown,
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('INVALID_TIME_ZONE');
  assertNoClientClock(body);
  const timeZone = parseTimeZone(body.timeZone);
  const idempotencyKey = parseIdempotencyKey(body.idempotencyKey ?? body.clientRequestId);
  const lifeAreaId = optionalRelationId(body.lifeAreaId, 'LIFE_AREA_NOT_FOUND');
  const hash = hashTimeTrackingPayload('resume', { entryId, timeZone, lifeAreaId });
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'resume', idempotencyKey, hash);
      if (previous) return previous;
      const source = await loadEntry(tx, userId, entryId);
      if (!source) throw new TimeTrackingRuleError('NOT_FOUND');
      const active = await loadActive(tx, userId);
      if (active) throw new TimeTrackingRuleError('ACTIVE_TIMER_EXISTS', toView(active));
      let reusable: { draft: StartDraft; links: ResolvedLinks };
      try {
        reusable = await reusableDraft(tx, userId, source, timeZone, idempotencyKey, lifeAreaId ?? source.lifeAreaId);
      } catch (error) {
        if (!isTimeTrackingRuleError(error) || error.code !== 'LIFE_AREA_ARCHIVED') throw error;
        reusable = await reusableDraft(tx, userId, source, timeZone, idempotencyKey, null);
      }
      const created = await createOpenEntry(tx, userId, reusable.draft, reusable.links, now);
      await remember(tx, userId, 'resume', idempotencyKey, hash, created.id);
      return created;
    });
    return toView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    if (prismaCode(error) === 'P2002') {
      const recovered = await recoverIdempotent(client, userId, 'resume', idempotencyKey, hash);
      if (recovered) return toView(recovered);
      throw await activeConflict(client, userId);
    }
    rethrowKnown(error);
  }
}

function parseRange(input: { date?: unknown; dateFrom?: unknown; dateTo?: unknown; timeZone?: unknown; limit?: unknown; cursor?: unknown }) {
  const timeZone = parseTimeZone(input.timeZone);
  const date = typeof input.date === 'string' ? input.date : null;
  const dateFrom = typeof input.dateFrom === 'string' ? input.dateFrom : date;
  const dateTo = typeof input.dateTo === 'string' ? input.dateTo : date;
  if (!dateFrom || !dateTo || !isRealIsoDate(dateFrom) || !isRealIsoDate(dateTo)) {
    throw new TimeTrackingRuleError('INVALID_RANGE');
  }
  let span = 0;
  try {
    span = calendarDaysBetween(dateFrom, dateTo);
  } catch {
    throw new TimeTrackingRuleError('INVALID_RANGE');
  }
  if (span < 0 || span > 62) throw new TimeTrackingRuleError('INVALID_RANGE');

  let limit = 50;
  if (input.limit != null && input.limit !== '') {
    const parsed = Number(input.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw new TimeTrackingRuleError('INVALID_LIMIT');
    }
    limit = parsed;
  }

  const cursor = typeof input.cursor === 'string' && input.cursor.includes('|') ? input.cursor : null;
  return { timeZone, dateFrom, dateTo, limit, cursor };
}

function decodeCursor(cursor: string | null): { startedAt: Date; id: string } | null {
  if (!cursor) return null;
  const separator = cursor.indexOf('|');
  const startedAt = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (!id || Number.isNaN(startedAt.getTime())) throw new TimeTrackingRuleError('INVALID_RANGE');
  return { startedAt, id };
}

function isBeforeCursor(row: EntryRow, cursor: { startedAt: Date; id: string }): boolean {
  if (row.startedAt.getTime() < cursor.startedAt.getTime()) return true;
  return row.startedAt.getTime() === cursor.startedAt.getTime() && row.id < cursor.id;
}

export async function listTimeEntries(
  userId: string,
  query: { date?: unknown; dateFrom?: unknown; dateTo?: unknown; timeZone?: unknown; limit?: unknown; cursor?: unknown },
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryList> {
  const range = parseRange(query);
  const bounds = rangeBounds(range.dateFrom, range.dateTo, range.timeZone);
  const rows = await dbClient(db).timeEntry.findMany({
    where: {
      userId,
      startedAt: { lt: bounds.end },
      OR: [{ endedAt: null }, { endedAt: { gt: bounds.start } }],
    },
    include: entryInclude,
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
  });
  const cursor = decodeCursor(range.cursor);
  const visible = cursor ? rows.filter((row) => isBeforeCursor(row, cursor)) : rows;
  const page = visible.slice(0, range.limit);
  const next = visible.length > range.limit ? visible[range.limit - 1] : null;
  const summary = calculateDailyTimeSummary(
    rows.map((row) => ({
      id: row.id,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      lifeAreaId: row.lifeAreaId,
      lifeAreaKey: row.lifeArea?.key ?? null,
      lifeAreaColor: row.lifeArea?.color ?? null,
    })),
    range.dateFrom,
    range.dateTo,
    range.timeZone,
    now
  );

  return {
    entries: page.map((row) => toView(row, overlapMs(row.startedAt, row.endedAt ?? now, bounds.start, bounds.end))),
    summary,
    serverNow: now.toISOString(),
    nextCursor: next ? `${next.startedAt.toISOString()}|${next.id}` : null,
  };
}

export async function getTodayTimeEntries(
  userId: string,
  timeZone: string,
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryList> {
  const date = calendarDateOfInstant(now, timeZone);
  if (!date) throw new TimeTrackingRuleError('INVALID_TIME_ZONE');
  return listTimeEntries(userId, { date, timeZone, limit: 100 }, now, db);
}
