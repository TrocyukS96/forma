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
import { MAX_HISTORY_SPAN_DAYS } from '@/shared/lib/time-tracking/history-range';
import { parseCompletedInterval, rangesOverlap } from '@/shared/lib/time-tracking/time-interval';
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
    source: row.source,
    lifeAreaTitle: row.lifeArea?.title ?? '',
    lifeAreaTitleOverridden: row.lifeArea?.titleOverridden ?? false,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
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

async function loadEntry(
  db: TimeTrackingDb,
  userId: string,
  id: string,
  includeDeleted = false
): Promise<EntryRow | null> {
  return db.timeEntry.findFirst({
    where: { id, userId, ...(includeDeleted ? {} : { deletedAt: null }) },
    include: entryInclude,
  });
}

async function loadActive(db: TimeTrackingDb, userId: string): Promise<EntryRow | null> {
  return db.timeEntry.findFirst({
    where: { userId, endedAt: null, deletedAt: null },
    include: entryInclude,
  });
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

async function resolveLinks(
  tx: Prisma.TransactionClient,
  userId: string,
  draft: StartDraft,
  options?: { allowArchivedId?: string | null }
): Promise<ResolvedLinks> {
  const areas = await initializeDefaultLifeAreas(userId, tx);
  let lifeArea = draft.lifeAreaId ? areas.find((area) => area.id === draft.lifeAreaId) ?? null : null;
  if (draft.lifeAreaId && !lifeArea) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  if (!lifeArea) lifeArea = areas.find((area) => area.key === 'OTHER') ?? null;
  if (!lifeArea) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  if (lifeArea.archivedAt && lifeArea.id !== options?.allowArchivedId) {
    throw new TimeTrackingRuleError('LIFE_AREA_ARCHIVED');
  }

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
  const entry = await loadEntry(tx, userId, request.entryId, true);
  if (!entry) throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
  if (entry.deletedAt) throw new TimeTrackingRuleError('NOT_FOUND');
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
      source: 'TIMER',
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
  const entry = await loadEntry(db, userId, request.entryId, true);
  if (!entry) throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
  if (entry.deletedAt) throw new TimeTrackingRuleError('NOT_FOUND');
  return entry;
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

function isOverlapViolation(error: unknown): boolean {
  if (prismaCode(error) === 'P2004') return true;
  const message = error instanceof Error ? error.message : '';
  return message.includes('23P01') || message.includes('TimeEntry_no_overlap');
}

async function findOverlaps(
  db: TimeTrackingDb,
  userId: string,
  startedAt: Date,
  endedAt: Date,
  excludeId: string | null,
  now: Date
): Promise<EntryRow[]> {
  const candidates = await db.timeEntry.findMany({
    where: {
      userId,
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      startedAt: { lt: endedAt },
      OR: [{ endedAt: null }, { endedAt: { gt: startedAt } }],
    },
    include: entryInclude,
  });
  return candidates.filter((row) => {
    const rowEnd = row.endedAt ?? now;
    if (rowEnd.getTime() <= row.startedAt.getTime()) return false;
    return rangesOverlap(startedAt, endedAt, row.startedAt, rowEnd);
  });
}

function throwOverlap(rows: EntryRow[]): never {
  const views = rows.map((row) => toView(row));
  throw new TimeTrackingRuleError('INTERVAL_OVERLAP', views.find((view) => view.endedAt == null) ?? null, views);
}

interface ManualDraft extends StartDraft {
  startedAt: Date;
  endedAt: Date;
}

function parseManualDraft(body: unknown, now: Date): ManualDraft {
  if (!isRecord(body)) throw new TimeTrackingRuleError('TITLE_REQUIRED');
  const interval = parseCompletedInterval(body, now);
  const lifeAreaId = optionalRelationId(body.lifeAreaId, 'LIFE_AREA_NOT_FOUND');
  if (!lifeAreaId) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  return {
    title: parseTitle(body.title),
    description: parseDescription(body.description),
    projectId: optionalRelationId(body.projectId, 'PROJECT_NOT_FOUND'),
    taskId: optionalRelationId(body.taskId, 'TASK_NOT_FOUND'),
    weekLocalTaskId: optionalRelationId(body.weekLocalTaskId, 'LOCAL_TASK_NOT_FOUND'),
    lifeAreaId,
    timeZone: parseTimeZone(body.timeZone),
    idempotencyKey: parseIdempotencyKey(body.idempotencyKey ?? body.clientRequestId),
    startedAt: interval.startedAt,
    endedAt: interval.endedAt,
  };
}

function manualHash(operation: string, draft: ManualDraft, extra: Record<string, unknown> = {}): string {
  return hashTimeTrackingPayload(operation, {
    title: draft.title,
    description: draft.description,
    projectId: draft.projectId,
    taskId: draft.taskId,
    weekLocalTaskId: draft.weekLocalTaskId,
    lifeAreaId: draft.lifeAreaId,
    timeZone: draft.timeZone,
    startedAt: draft.startedAt.toISOString(),
    endedAt: draft.endedAt.toISOString(),
    ...extra,
  });
}

export interface HistoryQuery {
  date?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  timeZone?: unknown;
  limit?: unknown;
  cursor?: unknown;
  lifeAreaIds?: unknown;
  projectIds?: unknown;
  taskId?: unknown;
  search?: unknown;
  source?: unknown;
}

function parseCsv(value: unknown): string[] {
  if (value == null || value === '') return [];
  const source = Array.isArray(value) ? value.join(',') : value;
  if (typeof source !== 'string') throw new TimeTrackingRuleError('INVALID_RANGE');
  return source.split(',').map((item) => item.trim()).filter(Boolean);
}

function parseRange(input: HistoryQuery) {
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
  if (span < 0 || span > MAX_HISTORY_SPAN_DAYS) throw new TimeTrackingRuleError('INVALID_RANGE');

  let limit = 50;
  if (input.limit != null && input.limit !== '') {
    const parsed = Number(input.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw new TimeTrackingRuleError('INVALID_LIMIT');
    }
    limit = parsed;
  }

  const lifeAreaIds = parseCsv(input.lifeAreaIds);
  const projectTokens = parseCsv(input.projectIds);
  if (lifeAreaIds.length > 50 || projectTokens.length > 50) throw new TimeTrackingRuleError('INVALID_LIMIT');
  const projectIds = projectTokens.filter((id) => id !== 'none');
  const projectNone = projectTokens.includes('none');

  let taskId: string | null = null;
  let taskNone = false;
  if (typeof input.taskId === 'string' && input.taskId.trim()) {
    if (input.taskId.trim() === 'none') taskNone = true;
    else taskId = input.taskId.trim();
  }

  let search = '';
  if (input.search != null && input.search !== '') {
    if (typeof input.search !== 'string') throw new TimeTrackingRuleError('INVALID_RANGE');
    search = input.search.trim();
    if (search.length > 200) throw new TimeTrackingRuleError('INVALID_RANGE');
  }

  let source: 'TIMER' | 'MANUAL' | null = null;
  if (input.source != null && input.source !== '') {
    if (input.source !== 'TIMER' && input.source !== 'MANUAL') throw new TimeTrackingRuleError('SOURCE_INVALID');
    source = input.source;
  }

  const cursor = typeof input.cursor === 'string' && input.cursor.includes('|') ? input.cursor : null;
  return {
    timeZone,
    dateFrom,
    dateTo,
    limit,
    cursor,
    lifeAreaIds,
    projectIds,
    projectNone,
    taskId,
    taskNone,
    search,
    source,
  };
}

function decodeCursor(cursor: string | null): { startedAt: Date; id: string } | null {
  if (!cursor) return null;
  const separator = cursor.indexOf('|');
  const startedAt = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (!id || Number.isNaN(startedAt.getTime())) throw new TimeTrackingRuleError('INVALID_RANGE');
  return { startedAt, id };
}

function historyWhere(
  userId: string,
  range: ReturnType<typeof parseRange>,
  bounds: { start: Date; end: Date },
  cursor: { startedAt: Date; id: string } | null
): Prisma.TimeEntryWhereInput {
  const and: Prisma.TimeEntryWhereInput[] = [
    { userId, deletedAt: null },
    { startedAt: { lt: bounds.end } },
    { OR: [{ endedAt: null }, { endedAt: { gt: bounds.start } }] },
  ];
  if (range.lifeAreaIds.length > 0) and.push({ lifeAreaId: { in: range.lifeAreaIds } });
  if (range.projectIds.length > 0 || range.projectNone) {
    const projectOr: Prisma.TimeEntryWhereInput[] = [];
    if (range.projectIds.length > 0) projectOr.push({ projectId: { in: range.projectIds } });
    if (range.projectNone) projectOr.push({ projectId: null });
    and.push({ OR: projectOr });
  }
  if (range.taskNone) and.push({ taskId: null, weekLocalTaskId: null });
  else if (range.taskId) and.push({ OR: [{ taskId: range.taskId }, { weekLocalTaskId: range.taskId }] });
  if (range.search) and.push({ title: { contains: range.search, mode: 'insensitive' } });
  if (range.source) and.push({ source: range.source });
  if (cursor) {
    and.push({
      OR: [
        { startedAt: { lt: cursor.startedAt } },
        { AND: [{ startedAt: cursor.startedAt }, { id: { lt: cursor.id } }] },
      ],
    });
  }
  return { AND: and };
}

function summaryInput(row: {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  lifeAreaId: string | null;
  lifeArea: { key: string; color: string; title: string; titleOverridden: boolean } | null;
}) {
  return {
    id: row.id,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    lifeAreaId: row.lifeAreaId,
    lifeAreaKey: row.lifeArea?.key ?? null,
    lifeAreaColor: row.lifeArea?.color ?? null,
    lifeAreaTitle: row.lifeArea?.title ?? '',
    lifeAreaTitleOverridden: row.lifeArea?.titleOverridden ?? false,
  };
}

export async function listTimeEntries(
  userId: string,
  query: HistoryQuery,
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryList> {
  const range = parseRange(query);
  const bounds = rangeBounds(range.dateFrom, range.dateTo, range.timeZone);
  const client = dbClient(db);
  const cursor = decodeCursor(range.cursor);
  const [summaryRows, pageRows] = await Promise.all([
    client.timeEntry.findMany({
      where: historyWhere(userId, range, bounds, null),
      select: {
        id: true,
        startedAt: true,
        endedAt: true,
        lifeAreaId: true,
        lifeArea: { select: { key: true, color: true, title: true, titleOverridden: true } },
      },
    }),
    client.timeEntry.findMany({
      where: historyWhere(userId, range, bounds, cursor),
      include: entryInclude,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: range.limit + 1,
    }),
  ]);
  const hasMore = pageRows.length > range.limit;
  const page = hasMore ? pageRows.slice(0, range.limit) : pageRows;
  const next = hasMore ? page[page.length - 1] : null;
  const summary = calculateDailyTimeSummary(
    summaryRows.map(summaryInput),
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

async function writeManualEntry(
  tx: Prisma.TransactionClient,
  userId: string,
  draft: ManualDraft,
  links: ResolvedLinks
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
      startedAt: draft.startedAt,
      endedAt: draft.endedAt,
      durationSeconds: durationSecondsFrom(draft.startedAt, draft.endedAt),
      timeZone: draft.timeZone,
      source: 'MANUAL',
      idempotencyKey: draft.idempotencyKey,
    },
    include: entryInclude,
  });
}

export async function createManualTimeEntry(
  userId: string,
  body: unknown,
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryView> {
  const draft = parseManualDraft(body, now);
  const hash = manualHash('create', draft);
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'create', draft.idempotencyKey, hash);
      if (previous) return previous;
      const links = await resolveLinks(tx, userId, draft);
      const overlaps = await findOverlaps(tx, userId, draft.startedAt, draft.endedAt, null, now);
      if (overlaps.length > 0) throwOverlap(overlaps);
      const created = await writeManualEntry(tx, userId, draft, links);
      await remember(tx, userId, 'create', draft.idempotencyKey, hash, created.id);
      return created;
    });
    return toView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    if (isOverlapViolation(error) || prismaCode(error) === 'P2002') {
      const recovered = await recoverIdempotent(client, userId, 'create', draft.idempotencyKey, hash);
      if (recovered) return toView(recovered);
      const overlaps = await findOverlaps(client, userId, draft.startedAt, draft.endedAt, null, now);
      if (overlaps.length > 0) throwOverlap(overlaps);
    }
    rethrowKnown(error);
  }
}

export async function updateTimeEntry(
  userId: string,
  entryId: string,
  body: unknown,
  now = new Date(),
  db?: PrismaClient
): Promise<TimeEntryView> {
  const draft = parseManualDraft(body, now);
  const hash = manualHash('update', draft, { entryId });
  const client = dbClient(db);

  try {
    const row = await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      const previous = await replay(tx, userId, 'update', draft.idempotencyKey, hash);
      if (previous) return previous;
      const current = await loadEntry(tx, userId, entryId);
      if (!current) throw new TimeTrackingRuleError('NOT_FOUND');
      if (!current.endedAt) throw new TimeTrackingRuleError('ACTIVE_ENTRY_LOCKED');

      const sameLinks =
        draft.projectId === current.projectId &&
        draft.taskId === current.taskId &&
        draft.weekLocalTaskId === current.weekLocalTaskId;
      let links: ResolvedLinks;
      if (sameLinks) {
        const areas = await initializeDefaultLifeAreas(userId, tx);
        const lifeArea = areas.find((area) => area.id === draft.lifeAreaId) ?? null;
        if (!lifeArea) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
        if (lifeArea.archivedAt && lifeArea.id !== current.lifeAreaId) {
          throw new TimeTrackingRuleError('LIFE_AREA_ARCHIVED');
        }
        links = {
          projectId: current.projectId,
          taskId: current.taskId,
          weekLocalTaskId: current.weekLocalTaskId,
          lifeAreaId: lifeArea.id,
          projectTitleSnapshot: current.projectTitleSnapshot,
          taskTitleSnapshot: current.taskTitleSnapshot,
        };
      } else {
        links = await resolveLinks(tx, userId, draft, { allowArchivedId: current.lifeAreaId });
      }

      const overlaps = await findOverlaps(tx, userId, draft.startedAt, draft.endedAt, current.id, now);
      if (overlaps.length > 0) throwOverlap(overlaps);
      const updated = await tx.timeEntry.update({
        where: { id: current.id },
        data: {
          title: draft.title,
          description: draft.description,
          projectId: links.projectId,
          taskId: links.taskId,
          weekLocalTaskId: links.weekLocalTaskId,
          lifeAreaId: links.lifeAreaId,
          projectTitleSnapshot: links.projectTitleSnapshot,
          taskTitleSnapshot: links.taskTitleSnapshot,
          startedAt: draft.startedAt,
          endedAt: draft.endedAt,
          durationSeconds: durationSecondsFrom(draft.startedAt, draft.endedAt),
          timeZone: draft.timeZone,
        },
        include: entryInclude,
      });
      await remember(tx, userId, 'update', draft.idempotencyKey, hash, updated.id);
      return updated;
    });
    return toView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    if (isOverlapViolation(error)) {
      const overlaps = await findOverlaps(client, userId, draft.startedAt, draft.endedAt, entryId, now);
      if (overlaps.length > 0) throwOverlap(overlaps);
    }
    rethrowKnown(error);
  }
}

export async function deleteTimeEntry(
  userId: string,
  entryId: string,
  body: unknown = {},
  now = new Date(),
  db?: PrismaClient
): Promise<{ deleted: true }> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('NOT_FOUND');
  const idempotencyKey = parseIdempotencyKey(body.idempotencyKey ?? body.clientRequestId);
  const hash = hashTimeTrackingPayload('delete', { entryId });
  const client = dbClient(db);

  try {
    await runLocked(client, async (tx) => {
      await lockUser(tx, userId);
      if (idempotencyKey) {
        const request = await tx.timeTrackingRequest.findUnique({
          where: { userId_idempotencyKey: { userId, idempotencyKey } },
        });
        if (request) {
          if (request.operation !== 'delete' || request.payloadHash !== hash || request.entryId !== entryId) {
            throw new TimeTrackingRuleError('IDEMPOTENCY_MISMATCH');
          }
          return;
        }
      }
      const current = await loadEntry(tx, userId, entryId);
      if (!current) throw new TimeTrackingRuleError('NOT_FOUND');
      if (!current.endedAt) throw new TimeTrackingRuleError('ACTIVE_ENTRY_LOCKED');
      await tx.timeEntry.update({
        where: { id: current.id },
        data: { deletedAt: now },
      });
      await remember(tx, userId, 'delete', idempotencyKey, hash, current.id);
    });
    return { deleted: true };
  } catch (error) {
    rethrowKnown(error);
  }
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
