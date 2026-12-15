import {
  CATEGORY_TITLE_MAX,
  isCategoryIconId,
  isSystemFinanceCategoryKey,
  SELECTABLE_CATEGORY_ICONS,
  systemCategoryId,
  systemFinanceCategory,
  systemKeyFromCategoryId,
  SYSTEM_FINANCE_CATEGORIES,
  UNKNOWN_CATEGORY_COLOR,
  UNKNOWN_CATEGORY_ICON,
} from '@/entities/finance/model/category-catalog';
import type {
  FinanceCategoryRecord,
  FinanceCategoryWriteInput,
  StoredFinanceCategory,
} from '@/entities/finance/model/finance-category';
import type { TransactionType } from '@/entities/finance/model/types';
import type { FinanceErrorCode } from './finance-error';

const HEX_COLOR = /^#[0-9a-f]{6}$/;

export interface CategoryMutationSuccess {
  ok: true;
  stored: StoredFinanceCategory[];
  category: StoredFinanceCategory;
}

export interface CategoryMutationFailure {
  ok: false;
  code: FinanceErrorCode;
}

export type CategoryMutationResult = CategoryMutationSuccess | CategoryMutationFailure;

export function categoryTitleKey(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function customCategoryKey(id: string): string {
  return `cat_${id.replace(/-/g, '')}`;
}

export function resolveFinanceCategories(stored: readonly StoredFinanceCategory[]): FinanceCategoryRecord[] {
  const storedByKey = new Map(stored.map((row) => [row.key, row]));
  const systemKeys = new Set(SYSTEM_FINANCE_CATEGORIES.map((category) => category.key));
  const systemRecords = SYSTEM_FINANCE_CATEGORIES.map((definition) => {
    const row = storedByKey.get(definition.key);
    if (!row || row.systemKey !== definition.key) return virtualSystemCategory(definition.key);
    return recordFromStored(row);
  });
  const customRecords = stored
    .filter((row) => !row.systemKey && !systemKeys.has(row.key))
    .map(recordFromStored);
  return [...systemRecords, ...customRecords].sort((left, right) => {
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
    return left.title.localeCompare(right.title);
  });
}

export function selectableFinanceCategories(
  categories: readonly FinanceCategoryRecord[],
  type: TransactionType,
  currentKey?: string | null
): FinanceCategoryRecord[] {
  return categories.filter(
    (category) =>
      category.type === type && (!category.archivedAt || (currentKey != null && category.key === currentKey))
  );
}

export function categoryUsageCount(
  transactions: readonly { category: string; expenseCategory?: string | null }[],
  key: string
): number {
  return transactions.filter(
    (transaction) => transaction.category === key || transaction.expenseCategory === key
  ).length;
}

export function filterByCategoryKey<T extends { category: string }>(
  items: readonly T[],
  categoryKey: string | null
): T[] {
  if (!categoryKey) return [...items];
  return items.filter((item) => item.category === categoryKey);
}

export function categoryAppearance(
  key: string,
  stored: readonly StoredFinanceCategory[]
): { color: string; icon: string; archived: boolean; known: boolean; titleOverridden: boolean; systemKey: string | null; title: string } {
  const match = resolveFinanceCategories(stored).find((category) => category.key === key);
  if (!match) {
    return {
      color: UNKNOWN_CATEGORY_COLOR,
      icon: UNKNOWN_CATEGORY_ICON,
      archived: false,
      known: false,
      titleOverridden: false,
      systemKey: null,
      title: key,
    };
  }
  return {
    color: match.color,
    icon: match.icon,
    archived: Boolean(match.archivedAt),
    known: true,
    titleOverridden: match.titleOverridden,
    systemKey: match.systemKey,
    title: match.title,
  };
}

export function transactionCategoryError(input: {
  categories: readonly FinanceCategoryRecord[];
  categoryKey: unknown;
  type: TransactionType;
  mode: 'create' | 'update';
  previousCategoryKey?: string | null;
}): FinanceErrorCode | null {
  if (typeof input.categoryKey !== 'string' || !input.categoryKey.trim()) return 'CATEGORY_REQUIRED';
  const key = input.categoryKey.trim();
  const category = input.categories.find((item) => item.key === key);
  if (!category) {
    if (input.mode === 'update' && input.previousCategoryKey === key) return null;
    return 'CATEGORY_NOT_FOUND';
  }
  if (category.type !== input.type) return 'CATEGORY_TYPE_MISMATCH';
  if (category.archivedAt && !(input.mode === 'update' && input.previousCategoryKey === key)) {
    return 'CATEGORY_ARCHIVED';
  }
  return null;
}

export function applyCreateCategory(
  stored: readonly StoredFinanceCategory[],
  input: FinanceCategoryWriteInput,
  options: { id: string; now: string }
): CategoryMutationResult {
  const parsed = readCreateInput(input);
  if (!parsed.ok) return parsed;
  const taken = reservedTitleKeys(stored, parsed.type);
  if (taken.has(parsed.titleKey)) return { ok: false, code: 'CATEGORY_TITLE_TAKEN' };

  const category: StoredFinanceCategory = {
    id: options.id,
    key: customCategoryKey(options.id),
    title: parsed.title,
    titleKey: parsed.titleKey,
    titleOverridden: true,
    type: parsed.type,
    color: parsed.color,
    icon: parsed.icon,
    systemKey: null,
    archivedAt: null,
    sortOrder: nextSortOrder(stored),
    createdAt: options.now,
    updatedAt: options.now,
  };
  return { ok: true, stored: [...stored, category], category };
}

export function applyUpdateCategory(
  stored: readonly StoredFinanceCategory[],
  id: string,
  input: FinanceCategoryWriteInput,
  options: { id: string; now: string }
): CategoryMutationResult {
  const current = findMutableCategory(stored, id);
  if (!current) return { ok: false, code: 'CATEGORY_NOT_FOUND' };
  if (input.type !== undefined && input.type !== current.type) {
    return { ok: false, code: 'CATEGORY_TYPE_LOCKED' };
  }

  const titleResult = readOptionalTitle(input.title);
  if (!titleResult.ok) return titleResult;
  const colorResult = readOptionalColor(input.color);
  if (!colorResult.ok) return colorResult;
  const iconResult = readOptionalIcon(input.icon);
  if (!iconResult.ok) return iconResult;

  const definition = current.systemKey ? systemFinanceCategory(current.systemKey) : null;
  let title = current.title;
  let titleKey = current.titleKey;
  let titleOverridden = current.titleOverridden;

  if (titleResult.value) {
    if (definition?.protected && !matchesSystemDefault(definition, titleResult.value.title)) {
      return { ok: false, code: 'CATEGORY_PROTECTED' };
    }
    if (definition && matchesSystemDefault(definition, titleResult.value.title)) {
      title = definition.titles.ru;
      titleKey = categoryTitleKey(definition.titles.ru);
      titleOverridden = false;
    } else {
      title = titleResult.value.title;
      titleKey = titleResult.value.titleKey;
      titleOverridden = true;
    }
  }

  if (titleKey !== current.titleKey && reservedTitleKeys(stored, current.type, current.key).has(titleKey)) {
    return { ok: false, code: 'CATEGORY_TITLE_TAKEN' };
  }

  const category = materialize(stored, current, {
    title,
    titleKey,
    titleOverridden,
    color: colorResult.value ?? current.color,
    icon: iconResult.value ?? current.icon,
  }, options);
  return { ok: true, stored: replaceStored(stored, current, category), category };
}

export function applyArchiveCategory(
  stored: readonly StoredFinanceCategory[],
  id: string,
  options: { id: string; now: string }
): CategoryMutationResult {
  const current = findMutableCategory(stored, id);
  if (!current) return { ok: false, code: 'CATEGORY_NOT_FOUND' };
  if (current.systemKey && systemFinanceCategory(current.systemKey)?.protected) {
    return { ok: false, code: 'CATEGORY_PROTECTED' };
  }
  if (current.archivedAt && stored.some((row) => row.key === current.key)) {
    return { ok: true, stored: [...stored], category: current };
  }
  const category = materialize(stored, current, { archivedAt: options.now }, options);
  return { ok: true, stored: replaceStored(stored, current, category), category };
}

export function applyRestoreCategory(
  stored: readonly StoredFinanceCategory[],
  id: string,
  options: { now: string }
): CategoryMutationResult {
  const current = findMutableCategory(stored, id);
  if (!current) return { ok: false, code: 'CATEGORY_NOT_FOUND' };
  if (!current.archivedAt) return { ok: true, stored: [...stored], category: current };
  const category: StoredFinanceCategory = { ...current, archivedAt: null, updatedAt: options.now };
  return { ok: true, stored: replaceStored(stored, current, category), category };
}

export function isolateFinanceCategories(input: {
  ownerId: string | null;
  userId: string | null;
  categories: readonly StoredFinanceCategory[];
}): { ownerId: string | null; categories: StoredFinanceCategory[]; changed: boolean } {
  if (input.ownerId !== input.userId) {
    return { ownerId: input.userId, categories: [], changed: true };
  }
  return { ownerId: input.userId, categories: [...input.categories], changed: false };
}

export function normalizeStoredCategories(value: unknown): StoredFinanceCategory[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const categories: StoredFinanceCategory[] = [];
  for (const item of value) {
    const row = readStoredRow(item);
    if (!row || seen.has(row.key)) continue;
    seen.add(row.key);
    categories.push(row);
  }
  return categories;
}

export function storedFromRecord(record: FinanceCategoryRecord): StoredFinanceCategory | null {
  if (!record.persisted || !record.createdAt || !record.updatedAt) return null;
  return {
    id: record.id,
    key: record.key,
    title: record.title,
    titleKey: record.titleKey,
    titleOverridden: record.titleOverridden,
    type: record.type,
    color: record.color,
    icon: record.icon,
    systemKey: record.systemKey,
    archivedAt: record.archivedAt,
    sortOrder: record.sortOrder,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function upsertStoredCategory(
  stored: readonly StoredFinanceCategory[],
  record: FinanceCategoryRecord
): StoredFinanceCategory[] {
  const row = storedFromRecord(record);
  if (!row) return [...stored];
  const index = stored.findIndex((item) => item.key === row.key);
  if (index === -1) return [...stored, row];
  const next = stored.slice();
  next[index] = row;
  return next;
}

export { SELECTABLE_CATEGORY_ICONS };

function virtualSystemCategory(key: string): FinanceCategoryRecord {
  const definition = systemFinanceCategory(key);
  if (!definition) {
    throw new Error(`Unknown system category ${key}`);
  }
  return {
    id: systemCategoryId(definition.key),
    key: definition.key,
    title: definition.titles.ru,
    titleKey: categoryTitleKey(definition.titles.ru),
    titleOverridden: false,
    type: definition.type,
    color: definition.color,
    icon: definition.icon,
    systemKey: definition.key,
    archivedAt: null,
    sortOrder: definition.sortOrder,
    protected: definition.protected,
    persisted: false,
    createdAt: null,
    updatedAt: null,
  };
}

function recordFromStored(row: StoredFinanceCategory): FinanceCategoryRecord {
  const definition = row.systemKey ? systemFinanceCategory(row.systemKey) : null;
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    titleKey: row.titleKey,
    titleOverridden: row.titleOverridden,
    type: row.type,
    color: row.color,
    icon: row.icon,
    systemKey: row.systemKey,
    archivedAt: row.archivedAt,
    sortOrder: row.sortOrder,
    protected: Boolean(definition?.protected),
    persisted: true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function findMutableCategory(stored: readonly StoredFinanceCategory[], id: string): StoredFinanceCategory | null {
  const systemKey = systemKeyFromCategoryId(id);
  if (systemKey) {
    const existing = stored.find((row) => row.key === systemKey && row.systemKey === systemKey);
    if (existing) return existing;
    const definition = systemFinanceCategory(systemKey);
    if (!definition) return null;
    return {
      id,
      key: definition.key,
      title: definition.titles.ru,
      titleKey: categoryTitleKey(definition.titles.ru),
      titleOverridden: false,
      type: definition.type,
      color: definition.color,
      icon: definition.icon,
      systemKey: definition.key,
      archivedAt: null,
      sortOrder: definition.sortOrder,
      createdAt: '',
      updatedAt: '',
    };
  }
  return stored.find((row) => row.id === id) ?? null;
}

function materialize(
  stored: readonly StoredFinanceCategory[],
  current: StoredFinanceCategory,
  patch: Partial<StoredFinanceCategory>,
  options: { id: string; now: string }
): StoredFinanceCategory {
  const persisted = stored.some((row) => row.key === current.key);
  return {
    ...current,
    ...patch,
    id: persisted ? current.id : options.id,
    key: current.key,
    type: current.type,
    systemKey: current.systemKey,
    createdAt: persisted ? current.createdAt || options.now : options.now,
    updatedAt: options.now,
  };
}

function replaceStored(
  stored: readonly StoredFinanceCategory[],
  previous: StoredFinanceCategory,
  next: StoredFinanceCategory
): StoredFinanceCategory[] {
  const index = stored.findIndex((row) => row.key === previous.key);
  if (index === -1) {
    return [...stored, { ...next, createdAt: next.createdAt || next.updatedAt }];
  }
  const copy = stored.slice();
  copy[index] = { ...next, createdAt: previous.createdAt || next.updatedAt };
  return copy;
}

function nextSortOrder(stored: readonly StoredFinanceCategory[]): number {
  return stored.reduce((max, row) => Math.max(max, row.sortOrder), 99) + 1;
}

function reservedTitleKeys(
  stored: readonly StoredFinanceCategory[],
  type: TransactionType,
  ignoreKey?: string
): Set<string> {
  const keys = new Set<string>();
  for (const category of resolveFinanceCategories(stored)) {
    if (category.type !== type || category.key === ignoreKey) continue;
    if (category.systemKey && !category.titleOverridden) {
      const definition = systemFinanceCategory(category.systemKey);
      if (!definition) continue;
      keys.add(categoryTitleKey(definition.titles.ru));
      keys.add(categoryTitleKey(definition.titles.en));
      continue;
    }
    keys.add(category.titleKey);
  }
  return keys;
}

function matchesSystemDefault(
  definition: NonNullable<ReturnType<typeof systemFinanceCategory>>,
  title: string
): boolean {
  const key = categoryTitleKey(title);
  return key === categoryTitleKey(definition.titles.ru) || key === categoryTitleKey(definition.titles.en);
}

function readCreateInput(
  input: FinanceCategoryWriteInput
):
  | { ok: true; title: string; titleKey: string; type: TransactionType; color: string; icon: string }
  | CategoryMutationFailure {
  const title = readRequiredTitle(input.title);
  if (!title.ok) return title;
  const type = readType(input.type);
  if (!type.ok) return type;
  const color = readRequiredColor(input.color);
  if (!color.ok) return color;
  const icon = readRequiredIcon(input.icon);
  if (!icon.ok) return icon;
  return {
    ok: true,
    title: title.value,
    titleKey: title.titleKey,
    type: type.value,
    color: color.value,
    icon: icon.value,
  };
}

function readRequiredTitle(
  value: unknown
): { ok: true; value: string; titleKey: string } | CategoryMutationFailure {
  if (typeof value !== 'string') return { ok: false, code: 'CATEGORY_TITLE_REQUIRED' };
  const title = value.trim().replace(/\s+/g, ' ');
  if (!title) return { ok: false, code: 'CATEGORY_TITLE_REQUIRED' };
  if (title.length > CATEGORY_TITLE_MAX) return { ok: false, code: 'CATEGORY_TITLE_TOO_LONG' };
  return { ok: true, value: title, titleKey: categoryTitleKey(title) };
}

function readOptionalTitle(
  value: unknown
): { ok: true; value: { title: string; titleKey: string } | null } | CategoryMutationFailure {
  if (value === undefined) return { ok: true, value: null };
  const title = readRequiredTitle(value);
  if (!title.ok) return title;
  return { ok: true, value: { title: title.value, titleKey: title.titleKey } };
}

function readType(value: unknown): { ok: true; value: TransactionType } | CategoryMutationFailure {
  if (value === 'income' || value === 'expense') return { ok: true, value };
  return { ok: false, code: 'CATEGORY_TYPE_INVALID' };
}

function readRequiredColor(value: unknown): { ok: true; value: string } | CategoryMutationFailure {
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim().toLowerCase())) {
    return { ok: false, code: 'CATEGORY_COLOR_INVALID' };
  }
  return { ok: true, value: value.trim().toLowerCase() };
}

function readOptionalColor(
  value: unknown
): { ok: true; value: string | null } | CategoryMutationFailure {
  if (value === undefined) return { ok: true, value: null };
  const color = readRequiredColor(value);
  if (!color.ok) return color;
  return { ok: true, value: color.value };
}

function readRequiredIcon(value: unknown): { ok: true; value: string } | CategoryMutationFailure {
  if (
    typeof value !== 'string' ||
    !isCategoryIconId(value) ||
    !(SELECTABLE_CATEGORY_ICONS as readonly string[]).includes(value)
  ) {
    return { ok: false, code: 'CATEGORY_ICON_INVALID' };
  }
  return { ok: true, value };
}

function readOptionalIcon(
  value: unknown
): { ok: true; value: string | null } | CategoryMutationFailure {
  if (value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string' || !isCategoryIconId(value)) {
    return { ok: false, code: 'CATEGORY_ICON_INVALID' };
  }
  return { ok: true, value };
}

function readStoredRow(value: unknown): StoredFinanceCategory | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<StoredFinanceCategory>;
  if (typeof row.id !== 'string' || typeof row.key !== 'string' || typeof row.title !== 'string') return null;
  if (row.type !== 'income' && row.type !== 'expense') return null;
  if (typeof row.color !== 'string' || !HEX_COLOR.test(row.color)) return null;
  if (typeof row.icon !== 'string' || !isCategoryIconId(row.icon)) return null;
  if (row.systemKey != null && !isSystemFinanceCategoryKey(row.systemKey)) return null;
  if (row.systemKey && row.key !== row.systemKey) return null;
  return {
    id: row.id,
    key: row.key,
    title: row.title.trim().replace(/\s+/g, ' '),
    titleKey: typeof row.titleKey === 'string' ? row.titleKey : categoryTitleKey(row.title),
    titleOverridden: row.systemKey ? Boolean(row.titleOverridden) : true,
    type: row.type,
    color: row.color,
    icon: row.icon,
    systemKey: row.systemKey ?? null,
    archivedAt: typeof row.archivedAt === 'string' ? row.archivedAt : null,
    sortOrder: typeof row.sortOrder === 'number' && Number.isFinite(row.sortOrder) ? row.sortOrder : 100,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : new Date(0).toISOString(),
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString(),
  };
}
