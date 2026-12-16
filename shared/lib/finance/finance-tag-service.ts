import 'server-only';

import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FinanceTagRecord, FinanceTagWriteInput, StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { prisma } from '@/shared/lib/db';
import { FinanceRuleError } from './finance-error';
import {
  applyArchiveTag,
  applyCreateTag,
  applyRestoreTag,
  applyUpdateTag,
  resolveTransactionTags,
} from './finance-tag-rules';

type TagRow = {
  id: string;
  title: string;
  titleKey: string;
  color: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type TagDb = Prisma.TransactionClient | typeof prisma;

function asWrite(input: unknown): FinanceTagWriteInput {
  if (!input || typeof input !== 'object') return {};
  return input as FinanceTagWriteInput;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function toStored(row: TagRow): StoredFinanceTag {
  return {
    id: row.id,
    title: row.title,
    titleKey: row.titleKey,
    color: row.color,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function readStored(userId: string, db: TagDb = prisma): Promise<StoredFinanceTag[]> {
  const rows = await db.financeTag.findMany({
    where: { userId },
    orderBy: [{ title: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toStored);
}

async function transactionCounts(userId: string): Promise<Map<string, number>> {
  const grouped = await prisma.financeTransactionTag.groupBy({
    by: ['tagId'],
    where: { userId },
    _count: { _all: true },
  });
  return new Map(grouped.map((row) => [row.tagId, row._count._all]));
}

function withCount(tag: StoredFinanceTag, counts: Map<string, number>): FinanceTagRecord {
  return { ...tag, transactionCount: counts.get(tag.id) ?? 0 };
}

async function saveTag(userId: string, tag: StoredFinanceTag, existed: boolean) {
  const data = {
    title: tag.title,
    titleKey: tag.titleKey,
    color: tag.color,
    archivedAt: tag.archivedAt ? new Date(tag.archivedAt) : null,
  };
  try {
    if (!existed) {
      await prisma.financeTag.create({
        data: {
          id: tag.id,
          userId,
          ...data,
          createdAt: new Date(tag.createdAt),
        },
      });
      return;
    }
    const updated = await prisma.financeTag.updateMany({
      where: { userId, id: tag.id },
      data,
    });
    if (updated.count === 0) throw new FinanceRuleError('TAG_NOT_FOUND');
  } catch (error) {
    if (error instanceof FinanceRuleError) throw error;
    if (isUniqueViolation(error)) throw new FinanceRuleError('TAG_TITLE_TAKEN');
    console.error(error);
    throw new Error('Failed to save tag');
  }
}

export async function listFinanceTags(
  userId: string,
  options: { includeArchived?: boolean; search?: string | null } = {}
): Promise<FinanceTagRecord[]> {
  let tags = await readStored(userId);
  if (!options.includeArchived) tags = tags.filter((tag) => !tag.archivedAt);
  const needle = options.search?.trim().toLowerCase();
  if (needle) tags = tags.filter((tag) => tag.title.toLowerCase().includes(needle));
  const counts = await transactionCounts(userId);
  return tags.map((tag) => withCount(tag, counts));
}

export async function getFinanceTag(userId: string, id: string): Promise<FinanceTagRecord | null> {
  const tag = (await readStored(userId)).find((item) => item.id === id);
  if (!tag) return null;
  const counts = await transactionCounts(userId);
  return withCount(tag, counts);
}

export async function createFinanceTag(userId: string, input: unknown): Promise<FinanceTagRecord> {
  const stored = await readStored(userId);
  const result = applyCreateTag(stored, asWrite(input), { id: randomUUID(), now: new Date().toISOString() });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveTag(userId, result.tag, false);
  return withCount(result.tag, await transactionCounts(userId));
}

export async function updateFinanceTag(userId: string, id: string, input: unknown): Promise<FinanceTagRecord> {
  const stored = await readStored(userId);
  const result = applyUpdateTag(stored, id, asWrite(input), { now: new Date().toISOString() });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveTag(userId, result.tag, true);
  return withCount(result.tag, await transactionCounts(userId));
}

export async function archiveFinanceTag(userId: string, id: string): Promise<FinanceTagRecord> {
  const stored = await readStored(userId);
  const result = applyArchiveTag(stored, id, { now: new Date().toISOString() });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveTag(userId, result.tag, true);
  return withCount(result.tag, await transactionCounts(userId));
}

export async function restoreFinanceTag(userId: string, id: string): Promise<FinanceTagRecord> {
  const stored = await readStored(userId);
  const result = applyRestoreTag(stored, id, { now: new Date().toISOString() });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveTag(userId, result.tag, stored.some((tag) => tag.id === result.tag.id));
  return withCount(result.tag, await transactionCounts(userId));
}

export async function validateTransactionTags(
  userId: string,
  input: {
    tagIds: unknown;
    mode: 'create' | 'update';
    previousTagIds: readonly string[];
  },
  db: TagDb = prisma
): Promise<string[]> {
  const tags = await readStored(userId, db);
  const resolved = resolveTransactionTags({ tags, ...input });
  if (!resolved.ok) throw new FinanceRuleError(resolved.code);
  return resolved.tagIds;
}

/**
 * Replaces the links of one transaction inside the caller's database transaction.
 * Invalid tags abort the caller, so the financial operation is not stored partially.
 */
export async function replaceTransactionTags(
  db: TagDb,
  userId: string,
  transactionId: string,
  tagIds: readonly string[]
): Promise<void> {
  const owned = await db.financeTransaction.findFirst({
    where: { id: transactionId, userId },
    select: { id: true },
  });
  if (!owned) throw new FinanceRuleError('TRANSACTION_NOT_FOUND');

  const existing = await db.financeTransactionTag.findMany({
    where: { transactionId, userId },
    select: { tagId: true },
  });
  const resolved = await validateTransactionTags(
    userId,
    { tagIds: [...tagIds], mode: 'update', previousTagIds: existing.map((link) => link.tagId) },
    db
  );

  await db.financeTransactionTag.deleteMany({ where: { transactionId, userId } });
  if (resolved.length === 0) return;
  const now = Date.now();
  await db.financeTransactionTag.createMany({
    data: resolved.map((tagId, index) => ({
      transactionId,
      tagId,
      userId,
      createdAt: new Date(now + index),
    })),
  });
}
