import { describe, expect, it } from 'vitest';
import type { FinanceTransaction } from '@/entities/finance/model/types';
import { normalizeParsedFinance } from '@/shared/lib/voice/parsers/finance-parser';
import { createTransfer, emptyFinanceBooks, type TransferInput } from './capital-ledger';
import {
  applyArchiveCategory,
  applyCreateCategory,
  applyRestoreCategory,
  applyUpdateCategory,
  categoryAppearance,
  filterByCategoryKey,
  isolateFinanceCategories,
  resolveFinanceCategories,
  transactionCategoryError,
} from './finance-category-rules';
import { getCategoryBreakdown, overviewTransactions } from '@/shared/store/slices/finance-slice';

const NOW = '2026-12-15T12:00:00.000Z';

function expenseBase() {
  return { title: 'Собака', type: 'expense' as const, color: '#b08968', icon: 'paw-print' };
}

describe('finance category rules', () => {
  it('creates an expense category and an income category', () => {
    const expense = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    const income = applyCreateCategory([], { title: 'Консультации', type: 'income', color: '#22c55e', icon: 'briefcase' }, { id: 'consult', now: NOW });
    expect(expense.ok && expense.category).toMatchObject({ type: 'expense', title: 'Собака', key: 'cat_dog' });
    expect(income.ok && income.category.type).toBe('income');
  });

  it('rejects an empty title and a title made of spaces', () => {
    expect(applyCreateCategory([], { ...expenseBase(), title: '' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_TITLE_REQUIRED' });
    expect(applyCreateCategory([], { ...expenseBase(), title: '   ' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_TITLE_REQUIRED' });
  });

  it('rejects a title longer than 80 characters', () => {
    const result = applyCreateCategory([], { ...expenseBase(), title: 'я'.repeat(81) }, { id: 'a', now: NOW });
    expect(result).toMatchObject({ ok: false, code: 'CATEGORY_TITLE_TOO_LONG' });
  });

  it('rejects duplicate titles ignoring case and keeps the same name for another type or user', () => {
    const first = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!first.ok) throw new Error('expected create');
    expect(applyCreateCategory(first.stored, { ...expenseBase(), title: '  собака ' }, { id: 'dog-2', now: NOW })).toMatchObject({
      ok: false,
      code: 'CATEGORY_TITLE_TAKEN',
    });
    const income = applyCreateCategory(first.stored, { title: 'Собака', type: 'income', color: '#22c55e', icon: 'briefcase' }, { id: 'income-dog', now: NOW });
    expect(income.ok).toBe(true);
    const otherUser = applyCreateCategory([], expenseBase(), { id: 'other', now: NOW });
    expect(otherUser.ok).toBe(true);
  });

  it('rejects an invalid color and an invalid icon', () => {
    expect(applyCreateCategory([], { ...expenseBase(), color: 'brown' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_COLOR_INVALID' });
    expect(applyCreateCategory([], { ...expenseBase(), icon: 'not-a-real-icon' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_ICON_INVALID' });
  });

  it('reserves the localized name of an unmodified standard category', () => {
    expect(applyCreateCategory([], { ...expenseBase(), title: 'Продукты' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_TITLE_TAKEN' });
    expect(applyCreateCategory([], { ...expenseBase(), title: 'groceries' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'CATEGORY_TITLE_TAKEN' });
  });

  it('renames a category without changing its technical key', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const renamed = applyUpdateCategory(created.stored, created.category.id, { title: 'Домашние животные' }, { id: 'unused', now: NOW });
    if (!renamed.ok) throw new Error('expected rename');
    expect(renamed.category.key).toBe(created.category.key);
    expect(renamed.category.title).toBe('Домашние животные');
  });

  it('keeps a standard category key when the visible name changes', () => {
    const renamed = applyUpdateCategory([], 'sys_products', { title: 'Продукты и быт' }, { id: 'override', now: NOW });
    if (!renamed.ok) throw new Error('expected override');
    expect(renamed.category.key).toBe('products');
    expect(renamed.category.systemKey).toBe('products');
    expect(renamed.category.id).toBe('override');
  });

  it('archives and restores a category', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const archived = applyArchiveCategory(created.stored, created.category.id, { id: 'unused', now: NOW });
    if (!archived.ok) throw new Error('expected archive');
    expect(archived.category.archivedAt).toBe(NOW);
    const restored = applyRestoreCategory(archived.stored, archived.category.id, { now: NOW });
    if (!restored.ok) throw new Error('expected restore');
    expect(restored.category.archivedAt).toBeNull();
  });

  it('refuses to rename or archive a technical system category', () => {
    expect(applyUpdateCategory([], 'sys_other_expense', { title: 'Прочее другое' }, { id: 'x', now: NOW })).toMatchObject({
      ok: false,
      code: 'CATEGORY_PROTECTED',
    });
    expect(applyArchiveCategory([], 'sys_services', { id: 'x', now: NOW })).toMatchObject({
      ok: false,
      code: 'CATEGORY_PROTECTED',
    });
  });

  it('does not change the type of an existing category', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    expect(applyUpdateCategory(created.stored, created.category.id, { type: 'income' }, { id: 'x', now: NOW })).toMatchObject({
      ok: false,
      code: 'CATEGORY_TYPE_LOCKED',
    });
  });

  it('accepts a custom category on a new transaction and rejects a mismatch, a missing key, and another user', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const categories = resolveFinanceCategories(created.stored);
    expect(transactionCategoryError({ categories, categoryKey: created.category.key, type: 'expense', mode: 'create' })).toBeNull();
    expect(transactionCategoryError({ categories, categoryKey: created.category.key, type: 'income', mode: 'create' })).toBe('CATEGORY_TYPE_MISMATCH');
    expect(transactionCategoryError({ categories, categoryKey: 'cat_missing', type: 'expense', mode: 'create' })).toBe('CATEGORY_NOT_FOUND');
    expect(transactionCategoryError({ categories: resolveFinanceCategories([]), categoryKey: created.category.key, type: 'expense', mode: 'create' })).toBe('CATEGORY_NOT_FOUND');
    expect(transactionCategoryError({ categories, categoryKey: 'products', type: 'expense', mode: 'create' })).toBeNull();
  });

  it('allows an archived category only on the transaction that already uses it', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const archived = applyArchiveCategory(created.stored, created.category.id, { id: 'x', now: NOW });
    if (!archived.ok) throw new Error('expected archive');
    const categories = resolveFinanceCategories(archived.stored);
    expect(transactionCategoryError({ categories, categoryKey: created.category.key, type: 'expense', mode: 'create' })).toBe('CATEGORY_ARCHIVED');
    expect(transactionCategoryError({
      categories,
      categoryKey: created.category.key,
      type: 'expense',
      mode: 'update',
      previousCategoryKey: created.category.key,
    })).toBeNull();
    expect(transactionCategoryError({
      categories,
      categoryKey: created.category.key,
      type: 'expense',
      mode: 'update',
      previousCategoryKey: 'products',
    })).toBe('CATEGORY_ARCHIVED');
  });

  it('keeps one historical total when a category is renamed or archived', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const transactions = [
      transaction(created.category.key, 85),
      transaction(created.category.key, 25),
    ];
    expect(sumOf(transactions, created.category.key)).toBe(110);
    const renamed = applyUpdateCategory(created.stored, created.category.id, { title: 'Домашние животные', color: '#0ea5e9', icon: 'heart' }, { id: 'x', now: NOW });
    if (!renamed.ok) throw new Error('expected rename');
    expect(sumOf(transactions, renamed.category.key)).toBe(110);
    expect(categoryAppearance(renamed.category.key, renamed.stored)).toMatchObject({ color: '#0ea5e9', icon: 'heart', known: true });
    const archived = applyArchiveCategory(renamed.stored, renamed.category.id, { id: 'y', now: NOW });
    if (!archived.ok) throw new Error('expected archive');
    expect(sumOf(transactions, archived.category.key)).toBe(110);
    expect(filterByCategoryKey(transactions, created.category.key)).toHaveLength(2);
  });

  it('keeps an unknown historical key visible and does not count transfers as income or expense', () => {
    const transactions = [transaction('legacy_custom', 40), transaction('products', 10)];
    expect(sumOf(transactions, 'legacy_custom')).toBe(40);
    expect(categoryAppearance('legacy_custom', [])).toMatchObject({ known: false, title: 'legacy_custom' });
    expect(transactionCategoryError({
      categories: resolveFinanceCategories([]),
      categoryKey: 'legacy_custom',
      type: 'expense',
      mode: 'update',
      previousCategoryKey: 'legacy_custom',
    })).toBeNull();

    let books = emptyFinanceBooks();
    books = {
      ...books,
      accounts: [
        { id: 'card', name: 'Карта', currency: 'BYN', initialBalance: 100, balance: 100, isDefault: true, purpose: 'REGULAR', archivedAt: null, icon: null },
        { id: 'save', name: 'Копилка', currency: 'BYN', initialBalance: 0, balance: 0, isDefault: false, purpose: 'CAPITAL', archivedAt: null, icon: null },
      ],
    };
    const input: TransferInput = {
      fromAccountId: 'card',
      toAccountId: 'save',
      debitAmount: 30,
      creditAmount: 30,
      date: '2026-12-15',
      idempotencyKey: 'move',
    };
    const transferred = createTransfer(books, input);
    const visible = overviewTransactions(transferred.books.transactions, transferred.books.accounts);
    expect(visible.every((item) => item.type === 'income' || item.type === 'expense')).toBe(true);
    expect(visible.reduce((sum, item) => sum + item.amount, 0)).toBe(0);
    expect(transferred.books.transactions.some((item) => item.transferId)).toBe(true);
  });

  it('maps a known custom category from voice and does not invent an unknown one', () => {
    const matched = normalizeParsedFinance(
      { type: 'expense', amount: 85, category: 'Собака' },
      [],
      [{ key: 'cat_dog', title: 'Собака', type: 'expense' }]
    );
    expect(matched.category).toBe('cat_dog');
    const unknown = normalizeParsedFinance({ type: 'expense', amount: 10, category: 'несуществующая' }, []);
    expect(unknown.category).toBe('other_expense');
    expect(normalizeParsedFinance({ type: 'expense', amount: 10, category: 'продукты' }, []).category).toBe('products');
  });

  it('clears categories when the account changes and keeps a failed draft retryable', () => {
    const created = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    if (!created.ok) throw new Error('expected create');
    const switched = isolateFinanceCategories({ ownerId: 'user-a', userId: 'user-b', categories: created.stored });
    expect(switched.categories).toEqual([]);
    expect(switched.ownerId).toBe('user-b');
    const loggedOut = isolateFinanceCategories({ ownerId: 'user-a', userId: null, categories: created.stored });
    expect(loggedOut.categories).toEqual([]);

    const invalid = applyCreateCategory([], { ...expenseBase(), title: ' ' }, { id: 'bad', now: NOW });
    expect(invalid.ok).toBe(false);
    const retried = applyCreateCategory([], expenseBase(), { id: 'dog', now: NOW });
    expect(retried.ok).toBe(true);
  });
});

function transaction(category: string, amount: number): FinanceTransaction {
  return {
    id: `${category}-${amount}`,
    accountId: 'card',
    type: 'expense',
    amount,
    category,
    description: '',
    date: '2026-12-15',
    capitalFlow: null,
    capitalKind: null,
    transferId: null,
    transferLeg: null,
    source: null,
    expenseCategory: null,
    idempotencyKey: null,
    counterpartyAccountId: null,
    tagIds: [],
  };
}

function sumOf(transactions: FinanceTransaction[], category: string): number {
  return getCategoryBreakdown(transactions, 'expense')
    .filter((item) => item.category === category)
    .reduce((sum, item) => sum + item.amount, 0);
}
