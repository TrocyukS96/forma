import 'server-only';

import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type {
  FinanceCategoryRecord,
  FinanceCategoryWriteInput,
  StoredFinanceCategory,
} from '@/entities/finance/model/finance-category';
import type { TransactionType } from '@/entities/finance/model/types';
import { prisma } from '@/shared/lib/db';
import { FinanceRuleError } from './finance-error';
import {
  applyArchiveCategory,
  applyCreateCategory,
  applyRestoreCategory,
  applyUpdateCategory,
  resolveFinanceCategories,
  transactionCategoryError,
} from './finance-category-rules';

type CategoryRow = {
  id: string;
  key: string;
  title: string;
  titleKey: string;
  titleOverridden: boolean;
  type: string;
  color: string;
  icon: string;
  systemKey: string | null;
  archivedAt: Date | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

function asWrite(input: unknown): FinanceCategoryWriteInput {
  if (!input || typeof input !== 'object') return {};
  return input as FinanceCategoryWriteInput;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function toStored(row: CategoryRow): StoredFinanceCategory {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    titleKey: row.titleKey,
    titleOverridden: row.titleOverridden,
    type: row.type === 'income' ? 'income' : 'expense',
    color: row.color,
    icon: row.icon,
    systemKey: row.systemKey,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function readStored(userId: string): Promise<StoredFinanceCategory[]> {
  const rows = await prisma.financeCategory.findMany({
    where: { userId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toStored);
}

function resolvedFrom(stored: StoredFinanceCategory[], category: StoredFinanceCategory): FinanceCategoryRecord {
  const match = resolveFinanceCategories(stored).find((item) => item.key === category.key);
  if (!match) throw new FinanceRuleError('CATEGORY_NOT_FOUND');
  return match;
}

async function saveCategory(userId: string, before: StoredFinanceCategory[], category: StoredFinanceCategory) {
  const data = {
    key: category.key,
    title: category.title,
    titleKey: category.titleKey,
    titleOverridden: category.titleOverridden,
    type: category.type,
    color: category.color,
    icon: category.icon,
    systemKey: category.systemKey,
    archivedAt: category.archivedAt ? new Date(category.archivedAt) : null,
    sortOrder: category.sortOrder,
  };
  const existed = before.some((row) => row.key === category.key);
  try {
    if (!existed) {
      await prisma.financeCategory.create({
        data: {
          id: category.id,
          userId,
          ...data,
          createdAt: new Date(category.createdAt),
        },
      });
      return;
    }
    await prisma.financeCategory.updateMany({
      where: { userId, key: category.key },
      data,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new FinanceRuleError('CATEGORY_TITLE_TAKEN');
    console.error(error);
    throw new Error('Failed to save category');
  }
}

export async function listStoredFinanceCategories(userId: string): Promise<StoredFinanceCategory[]> {
  return readStored(userId);
}

export async function listFinanceCategories(
  userId: string,
  options: { type?: TransactionType | null; includeArchived?: boolean } = {}
): Promise<FinanceCategoryRecord[]> {
  let categories = resolveFinanceCategories(await readStored(userId));
  if (options.type === 'income' || options.type === 'expense') {
    categories = categories.filter((category) => category.type === options.type);
  }
  if (!options.includeArchived) {
    categories = categories.filter((category) => !category.archivedAt);
  }
  return categories;
}

export async function getFinanceCategory(userId: string, id: string): Promise<FinanceCategoryRecord | null> {
  const categories = resolveFinanceCategories(await readStored(userId));
  return categories.find((category) => category.id === id || category.key === id) ?? null;
}

export async function resolveFinanceCategory(
  userId: string,
  key: string
): Promise<FinanceCategoryRecord | null> {
  const categories = resolveFinanceCategories(await readStored(userId));
  return categories.find((category) => category.key === key) ?? null;
}

export async function validateFinanceTransactionCategory(
  userId: string,
  input: {
    categoryKey: unknown;
    type: TransactionType;
    mode: 'create' | 'update';
    previousCategoryKey?: string | null;
  }
): Promise<void> {
  const categories = resolveFinanceCategories(await readStored(userId));
  const code = transactionCategoryError({ categories, ...input });
  if (code) throw new FinanceRuleError(code);
}

export async function createFinanceCategory(userId: string, input: unknown): Promise<FinanceCategoryRecord> {
  const stored = await readStored(userId);
  const now = new Date().toISOString();
  const result = applyCreateCategory(stored, asWrite(input), { id: randomUUID(), now });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveCategory(userId, stored, result.category);
  return resolvedFrom(result.stored, result.category);
}

export async function updateFinanceCategory(
  userId: string,
  id: string,
  input: unknown
): Promise<FinanceCategoryRecord> {
  const stored = await readStored(userId);
  const now = new Date().toISOString();
  const result = applyUpdateCategory(stored, id, asWrite(input), { id: randomUUID(), now });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveCategory(userId, stored, result.category);
  return resolvedFrom(result.stored, result.category);
}

export async function archiveFinanceCategory(userId: string, id: string): Promise<FinanceCategoryRecord> {
  const stored = await readStored(userId);
  const now = new Date().toISOString();
  const result = applyArchiveCategory(stored, id, { id: randomUUID(), now });
  if (!result.ok) throw new FinanceRuleError(result.code);
  await saveCategory(userId, stored, result.category);
  return resolvedFrom(result.stored, result.category);
}

export async function restoreFinanceCategory(userId: string, id: string): Promise<FinanceCategoryRecord> {
  const stored = await readStored(userId);
  const now = new Date().toISOString();
  const result = applyRestoreCategory(stored, id, { now });
  if (!result.ok) throw new FinanceRuleError(result.code);
  if (stored.some((row) => row.key === result.category.key)) {
    await saveCategory(userId, stored, result.category);
  }
  return resolvedFrom(result.stored, result.category);
}
