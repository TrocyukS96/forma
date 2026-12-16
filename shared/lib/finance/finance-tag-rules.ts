import type { FinanceTagRecord, FinanceTagWriteInput, StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { FINANCE_TAG_LIMIT, FINANCE_TAG_TITLE_MAX } from '@/entities/finance/model/finance-tag';
import type { FinanceCurrency, FinanceTransaction, TransactionType } from '@/entities/finance/model/types';
import { convertCurrency } from '@/entities/finance/lib/currency-converter';
import type { ExchangeRatesMap } from '@/shared/lib/finance/nbrb-exchange-service';
import { FinanceRuleError, type FinanceErrorCode } from './finance-error';

const HEX_COLOR = /^#[0-9a-f]{6}$/;
const TAG_ID = /^[0-9a-z-]{8,64}$/i;

export interface TagMutationSuccess {
  ok: true;
  stored: StoredFinanceTag[];
  tag: StoredFinanceTag;
}

export interface TagMutationFailure {
  ok: false;
  code: FinanceErrorCode;
}

export type TagMutationResult = TagMutationSuccess | TagMutationFailure;

export type TagFilterMode = 'any' | 'all' | 'untagged';

export interface TagFilterSelection {
  tagIds: readonly string[];
  mode: TagFilterMode;
}

export interface TagBreakdownItem {
  tagId: string;
  title: string;
  color: string;
  archived: boolean;
  amount: number;
  count: number;
}

export interface TagCoverage {
  taggedCount: number;
  taggedAmount: number;
  untaggedCount: number;
  untaggedAmount: number;
}

export interface TagReport {
  items: TagBreakdownItem[];
  coverage: TagCoverage;
}

export function financeTagTitleKey(title: string): string {
  return title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function applyCreateTag(
  stored: readonly StoredFinanceTag[],
  input: FinanceTagWriteInput,
  options: { id: string; now: string }
): TagMutationResult {
  const title = readRequiredTitle(input.title);
  if (!title.ok) return title;
  const color = readRequiredColor(input.color);
  if (!color.ok) return color;
  if (stored.some((tag) => tag.titleKey === title.titleKey)) {
    return { ok: false, code: 'TAG_TITLE_TAKEN' };
  }
  const tag: StoredFinanceTag = {
    id: options.id,
    title: title.value,
    titleKey: title.titleKey,
    color: color.value,
    archivedAt: null,
    createdAt: options.now,
    updatedAt: options.now,
  };
  return { ok: true, stored: [...stored, tag], tag };
}

export function applyUpdateTag(
  stored: readonly StoredFinanceTag[],
  id: string,
  input: FinanceTagWriteInput,
  options: { now: string }
): TagMutationResult {
  const current = stored.find((tag) => tag.id === id);
  if (!current) return { ok: false, code: 'TAG_NOT_FOUND' };
  const title = readOptionalTitle(input.title);
  if (!title.ok) return title;
  const color = readOptionalColor(input.color);
  if (!color.ok) return color;
  const nextTitle = title.value?.title ?? current.title;
  const nextKey = title.value?.titleKey ?? current.titleKey;
  if (nextKey !== current.titleKey && stored.some((tag) => tag.id !== id && tag.titleKey === nextKey)) {
    return { ok: false, code: 'TAG_TITLE_TAKEN' };
  }
  const tag: StoredFinanceTag = {
    ...current,
    id: current.id,
    title: nextTitle,
    titleKey: nextKey,
    color: color.value ?? current.color,
    updatedAt: options.now,
  };
  return { ok: true, stored: replaceTag(stored, tag), tag };
}

export function applyArchiveTag(
  stored: readonly StoredFinanceTag[],
  id: string,
  options: { now: string }
): TagMutationResult {
  const current = stored.find((tag) => tag.id === id);
  if (!current) return { ok: false, code: 'TAG_NOT_FOUND' };
  if (current.archivedAt) return { ok: true, stored: [...stored], tag: current };
  const tag: StoredFinanceTag = { ...current, archivedAt: options.now, updatedAt: options.now };
  return { ok: true, stored: replaceTag(stored, tag), tag };
}

export function applyRestoreTag(
  stored: readonly StoredFinanceTag[],
  id: string,
  options: { now: string }
): TagMutationResult {
  const current = stored.find((tag) => tag.id === id);
  if (!current) return { ok: false, code: 'TAG_NOT_FOUND' };
  if (!current.archivedAt) return { ok: true, stored: [...stored], tag: current };
  const tag: StoredFinanceTag = { ...current, archivedAt: null, updatedAt: options.now };
  return { ok: true, stored: replaceTag(stored, tag), tag };
}

export function isolateFinanceTags(input: {
  ownerId: string | null;
  userId: string | null;
  tags: readonly StoredFinanceTag[];
}): { ownerId: string | null; tags: StoredFinanceTag[]; changed: boolean } {
  if (input.ownerId !== input.userId) {
    return { ownerId: input.userId, tags: [], changed: true };
  }
  return { ownerId: input.userId, tags: [...input.tags], changed: false };
}

export function normalizeStoredTags(value: unknown): StoredFinanceTag[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: StoredFinanceTag[] = [];
  for (const item of value) {
    const row = readStoredTag(item);
    if (!row || seen.has(row.id)) continue;
    seen.add(row.id);
    tags.push(row);
  }
  return tags;
}

export function storedFromTag(record: FinanceTagRecord): StoredFinanceTag {
  return {
    id: record.id,
    title: record.title,
    titleKey: record.titleKey,
    color: record.color,
    archivedAt: record.archivedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function upsertStoredTag(stored: readonly StoredFinanceTag[], record: FinanceTagRecord | StoredFinanceTag): StoredFinanceTag[] {
  const row = 'transactionCount' in record ? storedFromTag(record) : record;
  const index = stored.findIndex((tag) => tag.id === row.id);
  if (index === -1) return [...stored, row];
  const next = stored.slice();
  next[index] = row;
  return next;
}

export function tagUsageCount(transactions: readonly { tagIds?: readonly string[] | null }[], tagId: string): number {
  return transactions.reduce((count, transaction) => count + (transaction.tagIds?.includes(tagId) ? 1 : 0), 0);
}

/**
 * Resolves the tag list stored on a transaction.
 * Create without tagIds becomes an empty list.
 * Update without tagIds keeps the previous list.
 * Duplicates are removed. Archived tags can stay only when they were already assigned.
 */
export function resolveTransactionTags(input: {
  tagIds: unknown;
  mode: 'create' | 'update';
  previousTagIds: readonly string[];
  tags: readonly StoredFinanceTag[];
}): { ok: true; tagIds: string[] } | TagMutationFailure {
  if (input.tagIds === undefined) {
    return { ok: true, tagIds: input.mode === 'create' ? [] : [...input.previousTagIds] };
  }
  const parsed = parseTagIdList(input.tagIds);
  if (!parsed.ok) return parsed;
  const byId = new Map(input.tags.map((tag) => [tag.id, tag]));
  const previous = new Set(input.previousTagIds);
  for (const id of parsed.ids) {
    const tag = byId.get(id);
    if (!tag) return { ok: false, code: 'TAG_NOT_FOUND' };
    if (tag.archivedAt && !previous.has(id)) return { ok: false, code: 'TAG_ARCHIVED' };
  }
  return { ok: true, tagIds: parsed.ids };
}

/** Shape check used by the ledger before a catalog lookup. Does not accept omitted values. */
export function normalizeAssignedTagIds(value: unknown): string[] {
  if (value === undefined) return [];
  const parsed = parseTagIdList(value);
  if (!parsed.ok) throw new FinanceRuleError(parsed.code);
  return parsed.ids;
}

export function filterTransactionsByTags<T extends { id: string; tagIds?: readonly string[] | null }>(
  transactions: readonly T[],
  filter: TagFilterSelection | null
): T[] {
  if (!filter || (filter.mode !== 'untagged' && filter.tagIds.length === 0)) {
    return [...transactions];
  }
  if (filter.mode === 'untagged') {
    return transactions.filter((transaction) => (transaction.tagIds?.length ?? 0) === 0);
  }
  const ids = [...new Set(filter.tagIds)];
  const seen = new Set<string>();
  const matched: T[] = [];
  for (const transaction of transactions) {
    const tags = transaction.tagIds ?? [];
    const hit = filter.mode === 'all' ? ids.every((id) => tags.includes(id)) : ids.some((id) => tags.includes(id));
    if (!hit || seen.has(transaction.id)) continue;
    seen.add(transaction.id);
    matched.push(transaction);
  }
  return matched;
}

export function summarizeFinanceTags(input: {
  transactions: readonly FinanceTransaction[];
  accounts: readonly { id: string; currency: FinanceCurrency }[];
  tags: readonly StoredFinanceTag[];
  type: TransactionType;
  currency: FinanceCurrency;
  rates: ExchangeRatesMap | null;
}): TagReport {
  const eligible = input.transactions.filter((transaction) => isReportTransaction(transaction, input.type));
  const currencies = new Map(input.accounts.map((account) => [account.id, account.currency]));
  const amountOf = (transaction: FinanceTransaction) => {
    const from = currencies.get(transaction.accountId) ?? 'BYN';
    if (!input.rates || from === input.currency) return transaction.amount;
    return convertCurrency(transaction.amount, from, input.currency, input.rates);
  };

  const coverage: TagCoverage = {
    taggedCount: 0,
    taggedAmount: 0,
    untaggedCount: 0,
    untaggedAmount: 0,
  };
  const totals = new Map<string, { amount: number; count: number }>();
  for (const transaction of eligible) {
    const amount = amountOf(transaction);
    const ids = transaction.tagIds ?? [];
    if (ids.length === 0) {
      coverage.untaggedCount += 1;
      coverage.untaggedAmount += amount;
    } else {
      coverage.taggedCount += 1;
      coverage.taggedAmount += amount;
    }
    const seen = new Set<string>();
    for (const tagId of ids) {
      if (seen.has(tagId)) continue;
      seen.add(tagId);
      const current = totals.get(tagId) ?? { amount: 0, count: 0 };
      current.amount += amount;
      current.count += 1;
      totals.set(tagId, current);
    }
  }

  const byId = new Map(input.tags.map((tag) => [tag.id, tag]));
  const items = [...totals.entries()]
    .map(([tagId, stat]) => {
      const tag = byId.get(tagId);
      return {
        tagId,
        title: tag?.title ?? tagId,
        color: tag?.color ?? '#94a3b8',
        archived: Boolean(tag?.archivedAt),
        amount: stat.amount,
        count: stat.count,
      };
    })
    .sort((left, right) => right.amount - left.amount || left.title.localeCompare(right.title));

  return { items, coverage };
}

function isReportTransaction(transaction: FinanceTransaction, type: TransactionType): boolean {
  if (transaction.transferId) return false;
  return transaction.type === type;
}

function replaceTag(stored: readonly StoredFinanceTag[], tag: StoredFinanceTag): StoredFinanceTag[] {
  return stored.map((item) => (item.id === tag.id ? tag : item));
}

function parseTagIdList(value: unknown): { ok: true; ids: string[] } | TagMutationFailure {
  if (!Array.isArray(value)) return { ok: false, code: 'TAG_INVALID' };
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !TAG_ID.test(item)) return { ok: false, code: 'TAG_INVALID' };
    if (seen.has(item)) continue;
    seen.add(item);
    ids.push(item);
  }
  if (ids.length > FINANCE_TAG_LIMIT) return { ok: false, code: 'TAG_LIMIT' };
  return { ok: true, ids };
}

function readRequiredTitle(value: unknown): { ok: true; value: string; titleKey: string } | TagMutationFailure {
  if (typeof value !== 'string') return { ok: false, code: 'TAG_TITLE_REQUIRED' };
  const title = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!title) return { ok: false, code: 'TAG_TITLE_REQUIRED' };
  if (title.length > FINANCE_TAG_TITLE_MAX) return { ok: false, code: 'TAG_TITLE_TOO_LONG' };
  return { ok: true, value: title, titleKey: financeTagTitleKey(title) };
}

function readOptionalTitle(
  value: unknown
): { ok: true; value: { title: string; titleKey: string } | null } | TagMutationFailure {
  if (value === undefined) return { ok: true, value: null };
  const title = readRequiredTitle(value);
  if (!title.ok) return title;
  return { ok: true, value: { title: title.value, titleKey: title.titleKey } };
}

function readRequiredColor(value: unknown): { ok: true; value: string } | TagMutationFailure {
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim().toLowerCase())) {
    return { ok: false, code: 'TAG_COLOR_INVALID' };
  }
  return { ok: true, value: value.trim().toLowerCase() };
}

function readOptionalColor(value: unknown): { ok: true; value: string | null } | TagMutationFailure {
  if (value === undefined) return { ok: true, value: null };
  const color = readRequiredColor(value);
  if (!color.ok) return color;
  return { ok: true, value: color.value };
}

function readStoredTag(value: unknown): StoredFinanceTag | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<StoredFinanceTag>;
  if (typeof row.id !== 'string' || !TAG_ID.test(row.id)) return null;
  if (typeof row.title !== 'string' || typeof row.color !== 'string' || !HEX_COLOR.test(row.color)) return null;
  const title = row.title.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!title || title.length > FINANCE_TAG_TITLE_MAX) return null;
  return {
    id: row.id,
    title,
    titleKey: typeof row.titleKey === 'string' && row.titleKey ? row.titleKey : financeTagTitleKey(title),
    color: row.color.toLowerCase(),
    archivedAt: typeof row.archivedAt === 'string' ? row.archivedAt : null,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : new Date(0).toISOString(),
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString(),
  };
}
