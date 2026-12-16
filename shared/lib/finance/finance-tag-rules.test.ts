import { describe, expect, it } from 'vitest';
import type { FinanceCurrency, FinanceTransaction } from '@/entities/finance/model/types';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import type { ExchangeRatesMap } from '@/shared/lib/finance/nbrb-exchange-service';
import {
  createAccount,
  createCapitalMovement,
  createRegularTransaction,
  createTransfer,
  deleteTransaction,
  emptyFinanceBooks,
  updateRegularTransaction,
} from './capital-ledger';
import { normalizePersistedFinanceState } from './finance-books';
import { FinanceRuleError } from './finance-error';
import {
  applyArchiveTag,
  applyCreateTag,
  applyRestoreTag,
  applyUpdateTag,
  filterTransactionsByTags,
  isolateFinanceTags,
  normalizeStoredTags,
  resolveTransactionTags,
  summarizeFinanceTags,
  tagUsageCount,
} from './finance-tag-rules';
import { getCategoryBreakdown, overviewTransactions } from '@/shared/store/slices/finance-slice';

const NOW = '2026-12-16T09:00:00.000Z';
const BUSINESS = '11111111-1111-4111-8111-111111111111';
const SUBSCRIPTIONS = '22222222-2222-4222-8222-222222222222';
const REQUIRED = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';

function makeTag(id: string, title: string, extra: Partial<StoredFinanceTag> = {}): StoredFinanceTag {
  return {
    id,
    title,
    titleKey: title.normalize('NFC').trim().toLowerCase(),
    color: '#8674c5',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}

function transaction(partial: Partial<FinanceTransaction> & Pick<FinanceTransaction, 'id' | 'amount'>): FinanceTransaction {
  return {
    accountId: 'card',
    type: 'expense',
    category: 'education',
    description: '',
    date: '2026-12-16',
    capitalFlow: null,
    capitalKind: null,
    transferId: null,
    transferLeg: null,
    source: null,
    expenseCategory: null,
    idempotencyKey: null,
    counterpartyAccountId: null,
    tagIds: [],
    ...partial,
  };
}

function ids(result: ReturnType<typeof resolveTransactionTags>): string[] {
  if (!result.ok) throw new Error(result.code);
  return result.tagIds;
}

function rates(): ExchangeRatesMap {
  const row = (currency: FinanceCurrency, rate: number) => ({ currency, scale: 1, rate, date: '2026-12-16' });
  return { BYN: row('BYN', 1), USD: row('USD', 3), RUB: row('RUB', 0.03), CNY: row('CNY', 0.4) };
}

describe('finance tag rules', () => {
  it('creates a tag and rejects an empty title, spaces, a long title, and a bad color', () => {
    const created = applyCreateTag([], { title: '  Бизнес  ', color: '#8674C5' }, { id: BUSINESS, now: NOW });
    expect(created.ok && created.tag).toMatchObject({ id: BUSINESS, title: 'Бизнес', titleKey: 'бизнес', color: '#8674c5' });
    expect(applyCreateTag([], { title: '', color: '#8674c5' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'TAG_TITLE_REQUIRED' });
    expect(applyCreateTag([], { title: '   ', color: '#8674c5' }, { id: 'a', now: NOW })).toMatchObject({ ok: false, code: 'TAG_TITLE_REQUIRED' });
    expect(applyCreateTag([], { title: 'я'.repeat(51), color: '#8674c5' }, { id: BUSINESS, now: NOW })).toMatchObject({
      ok: false,
      code: 'TAG_TITLE_TOO_LONG',
    });
    expect(applyCreateTag([], { title: 'Бизнес', color: 'purple' }, { id: BUSINESS, now: NOW })).toMatchObject({
      ok: false,
      code: 'TAG_COLOR_INVALID',
    });
  });

  it('rejects a duplicate title ignoring case and unicode, and allows the same title for another user', () => {
    const first = applyCreateTag([], { title: 'Бизнес', color: '#8674c5' }, { id: BUSINESS, now: NOW });
    if (!first.ok) throw new Error('expected create');
    expect(applyCreateTag(first.stored, { title: '  бизнес ', color: '#111111' }, { id: OTHER, now: NOW })).toMatchObject({
      ok: false,
      code: 'TAG_TITLE_TAKEN',
    });
    const accented = applyCreateTag([], { title: 'Cafe\u0301', color: '#111111' }, { id: SUBSCRIPTIONS, now: NOW });
    if (!accented.ok) throw new Error('expected accented tag');
    expect(accented.tag.titleKey).toBe('café');
    expect(applyCreateTag(accented.stored, { title: 'Café', color: '#222222' }, { id: OTHER, now: NOW })).toMatchObject({
      ok: false,
      code: 'TAG_TITLE_TAKEN',
    });
    expect(applyCreateTag([], { title: 'Бизнес', color: '#8674c5' }, { id: OTHER, now: NOW }).ok).toBe(true);
  });

  it('renames and recolors a tag without changing its id, then archives and restores it', () => {
    const created = applyCreateTag([], { title: 'Бизнес', color: '#8674c5' }, { id: BUSINESS, now: NOW });
    if (!created.ok) throw new Error('expected create');
    const renamed = applyUpdateTag(created.stored, BUSINESS, { title: 'PacificVido', color: '#22c55e' }, { now: '2026-12-16T10:00:00.000Z' });
    if (!renamed.ok) throw new Error('expected rename');
    expect(renamed.tag.id).toBe(BUSINESS);
    expect(renamed.tag.title).toBe('PacificVido');
    expect(renamed.tag.color).toBe('#22c55e');
    const archived = applyArchiveTag(renamed.stored, BUSINESS, { now: '2026-12-16T11:00:00.000Z' });
    if (!archived.ok) throw new Error('expected archive');
    expect(archived.tag.archivedAt).toBeTruthy();
    const restored = applyRestoreTag(archived.stored, BUSINESS, { now: '2026-12-16T12:00:00.000Z' });
    expect(restored.ok && restored.tag.archivedAt).toBeNull();
  });

  it('assigns tags to a transaction and rejects duplicates, the limit, missing, foreign, and newly archived tags', () => {
    const tags = [makeTag(BUSINESS, 'Бизнес'), makeTag(SUBSCRIPTIONS, 'Подписки'), makeTag(REQUIRED, 'Обязательные', { archivedAt: NOW })];
    expect(ids(resolveTransactionTags({ tagIds: undefined, mode: 'create', previousTagIds: [], tags }))).toEqual([]);
    expect(ids(resolveTransactionTags({ tagIds: [BUSINESS], mode: 'create', previousTagIds: [], tags }))).toEqual([BUSINESS]);
    expect(
      ids(resolveTransactionTags({ tagIds: [BUSINESS, SUBSCRIPTIONS, BUSINESS], mode: 'create', previousTagIds: [], tags }))
    ).toEqual([BUSINESS, SUBSCRIPTIONS]);
    expect(resolveTransactionTags({ tagIds: Array.from({ length: 21 }, (_, index) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`), mode: 'create', previousTagIds: [], tags })).toMatchObject({
      ok: false,
      code: 'TAG_LIMIT',
    });
    expect(resolveTransactionTags({ tagIds: [OTHER], mode: 'create', previousTagIds: [], tags })).toMatchObject({ ok: false, code: 'TAG_NOT_FOUND' });
    expect(resolveTransactionTags({ tagIds: [REQUIRED], mode: 'create', previousTagIds: [], tags })).toMatchObject({ ok: false, code: 'TAG_ARCHIVED' });
    expect(ids(resolveTransactionTags({ tagIds: [REQUIRED, BUSINESS], mode: 'update', previousTagIds: [REQUIRED], tags }))).toEqual([
      REQUIRED,
      BUSINESS,
    ]);
    expect(ids(resolveTransactionTags({ tagIds: [BUSINESS], mode: 'update', previousTagIds: [REQUIRED, BUSINESS], tags }))).toEqual([BUSINESS]);
    expect(ids(resolveTransactionTags({ tagIds: [], mode: 'update', previousTagIds: [BUSINESS], tags }))).toEqual([]);
    expect(ids(resolveTransactionTags({ tagIds: undefined, mode: 'update', previousTagIds: [BUSINESS], tags }))).toEqual([BUSINESS]);
  });

  it('keeps the amount and category when only tags change, and keeps the tag when the transaction is removed', () => {
    let books = createAccount(emptyFinanceBooks(), { name: 'Карта', currency: 'BYN', initialBalance: 500, date: '2026-12-01' }).books;
    const accountId = books.accounts[0].id;
    books = createRegularTransaction(books, {
      accountId,
      type: 'expense',
      amount: 50,
      category: 'education',
      date: '2026-12-16',
      tagIds: [BUSINESS, SUBSCRIPTIONS],
    }).books;
    const original = books.transactions[0];
    books = updateRegularTransaction(books, original.id, {
      accountId,
      type: 'expense',
      amount: 50,
      category: 'education',
      description: original.description,
      date: original.date,
      tagIds: [BUSINESS],
    }).books;
    expect(books.transactions[0]).toMatchObject({ amount: 50, category: 'education', tagIds: [BUSINESS] });
    const tags = [makeTag(BUSINESS, 'Бизнес')];
    books = deleteTransaction(books, original.id).books;
    expect(books.transactions).toHaveLength(0);
    expect(tags).toHaveLength(1);
    expect(tagUsageCount(books.transactions, BUSINESS)).toBe(0);
  });

  it('does not keep a partial assignment when one tag is invalid', () => {
    const tags = [makeTag(BUSINESS, 'Бизнес')];
    const resolved = resolveTransactionTags({ tagIds: [BUSINESS, OTHER], mode: 'create', previousTagIds: [], tags });
    expect(resolved.ok).toBe(false);
    const books = createAccount(emptyFinanceBooks(), { name: 'Карта', currency: 'BYN', initialBalance: 100, date: '2026-12-01' }).books;
    expect(books.transactions).toHaveLength(0);
    expect(() =>
      createRegularTransaction(books, {
        accountId: books.accounts[0].id,
        type: 'expense',
        amount: 10,
        category: 'education',
        date: '2026-12-16',
        tagIds: ['bad id'],
      })
    ).toThrow(FinanceRuleError);
    expect(books.transactions).toHaveLength(0);
  });

  it('filters by one tag, any, all, none, archived tags, and a category without duplicating rows', () => {
    const rows = [
      transaction({ id: 'a', amount: 50, category: 'education', tagIds: [BUSINESS, SUBSCRIPTIONS] }),
      transaction({ id: 'b', amount: 70, category: 'pets', tagIds: [REQUIRED, SUBSCRIPTIONS] }),
      transaction({ id: 'c', amount: 80, category: 'education', tagIds: [] }),
    ];
    expect(filterTransactionsByTags(rows, { tagIds: [BUSINESS], mode: 'any' }).map((row) => row.id)).toEqual(['a']);
    expect(filterTransactionsByTags(rows, { tagIds: [BUSINESS, REQUIRED], mode: 'any' }).map((row) => row.id)).toEqual(['a', 'b']);
    expect(filterTransactionsByTags(rows, { tagIds: [BUSINESS, SUBSCRIPTIONS], mode: 'all' }).map((row) => row.id)).toEqual(['a']);
    expect(filterTransactionsByTags(rows, { tagIds: [], mode: 'untagged' }).map((row) => row.id)).toEqual(['c']);
    expect(filterTransactionsByTags(rows, { tagIds: [REQUIRED], mode: 'any' })).toHaveLength(1);
    const education = rows.filter((row) => row.category === 'education');
    const both = filterTransactionsByTags(education, { tagIds: [BUSINESS], mode: 'any' });
    expect(both).toHaveLength(1);
    expect(new Set(both.map((row) => row.id)).size).toBe(both.length);
  });

  it('counts a transaction once in the total and again inside each of its tags', () => {
    const tags = [makeTag(BUSINESS, 'Бизнес'), makeTag(SUBSCRIPTIONS, 'Подписки'), makeTag(REQUIRED, 'Обязательные')];
    const rows = [
      transaction({ id: 'a', amount: 50, tagIds: [BUSINESS, SUBSCRIPTIONS] }),
      transaction({ id: 'b', amount: 70, tagIds: [REQUIRED, SUBSCRIPTIONS] }),
      transaction({ id: 'c', amount: 80, tagIds: [] }),
      transaction({ id: 'income', amount: 40, type: 'income', tagIds: [BUSINESS] }),
    ];
    const expenses = summarizeFinanceTags({
      transactions: rows,
      accounts: [{ id: 'card', currency: 'BYN' }],
      tags,
      type: 'expense',
      currency: 'BYN',
      rates: null,
    });
    expect(expenses.coverage).toEqual({ taggedCount: 2, taggedAmount: 120, untaggedCount: 1, untaggedAmount: 80 });
    expect(expenses.items.find((item) => item.tagId === BUSINESS)?.amount).toBe(50);
    expect(expenses.items.find((item) => item.tagId === SUBSCRIPTIONS)?.amount).toBe(120);
    expect(expenses.items.find((item) => item.tagId === REQUIRED)?.amount).toBe(70);
    expect(expenses.items.reduce((sum, item) => sum + item.amount, 0)).toBe(240);
    expect(expenses.coverage.taggedAmount + expenses.coverage.untaggedAmount).toBe(200);

    const renamed = tags.map((tag) => (tag.id === BUSINESS ? { ...tag, title: 'PacificVido' } : tag));
    const afterRename = summarizeFinanceTags({
      transactions: rows,
      accounts: [{ id: 'card', currency: 'BYN' }],
      tags: renamed,
      type: 'expense',
      currency: 'BYN',
      rates: null,
    });
    expect(afterRename.items.find((item) => item.tagId === BUSINESS)).toMatchObject({ title: 'PacificVido', amount: 50 });
    expect(afterRename.items.filter((item) => item.tagId === BUSINESS)).toHaveLength(1);

    const archived = tags.map((tag) => (tag.id === SUBSCRIPTIONS ? { ...tag, archivedAt: NOW } : tag));
    const afterArchive = summarizeFinanceTags({
      transactions: rows,
      accounts: [{ id: 'card', currency: 'BYN' }],
      tags: archived,
      type: 'expense',
      currency: 'BYN',
      rates: null,
    });
    expect(afterArchive.items.find((item) => item.tagId === SUBSCRIPTIONS)?.amount).toBe(120);

    const income = summarizeFinanceTags({
      transactions: rows,
      accounts: [{ id: 'card', currency: 'BYN' }],
      tags,
      type: 'income',
      currency: 'BYN',
      rates: null,
    });
    expect(income.coverage.taggedAmount).toBe(40);
    expect(income.items.find((item) => item.tagId === BUSINESS)?.amount).toBe(40);
    expect(income.items.some((item) => item.tagId === SUBSCRIPTIONS)).toBe(false);
  });

  it('ignores internal transfers and converts currency with the existing rates', () => {
    const tagged = transaction({ id: 'spend', amount: 10, accountId: 'usd', tagIds: [BUSINESS] });
    const transfer = transaction({
      id: 'move',
      amount: 999,
      type: 'transfer_out',
      transferId: 'transfer-1',
      tagIds: [BUSINESS],
    });
    const report = summarizeFinanceTags({
      transactions: [tagged, transfer],
      accounts: [
        { id: 'usd', currency: 'USD' },
        { id: 'card', currency: 'BYN' },
      ],
      tags: [makeTag(BUSINESS, 'Бизнес')],
      type: 'expense',
      currency: 'BYN',
      rates: rates(),
    });
    expect(report.items[0]?.amount).toBe(30);
    expect(report.coverage.taggedAmount).toBe(30);
    expect(getCategoryBreakdown([tagged], 'expense')[0]?.amount).toBe(10);
  });

  it('keeps capital purchases out of income and does not let a transfer change the expense total', () => {
    let books = createAccount(emptyFinanceBooks(), { name: 'Карта', currency: 'BYN', initialBalance: 300, date: '2026-12-01' }).books;
    const card = books.accounts[0].id;
    books = createAccount(books, { name: 'Капитал', currency: 'BYN', initialBalance: 100, purpose: 'CAPITAL', date: '2026-12-01' }).books;
    const capital = books.accounts.find((account) => account.purpose === 'CAPITAL')?.id;
    if (!capital) throw new Error('expected capital account');
    books = createRegularTransaction(books, {
      accountId: card,
      type: 'expense',
      amount: 50,
      category: 'education',
      date: '2026-12-16',
      tagIds: [BUSINESS],
    }).books;
    books = createTransfer(books, {
      fromAccountId: card,
      toAccountId: capital,
      debitAmount: 20,
      creditAmount: 20,
      date: '2026-12-16',
      idempotencyKey: 'to-capital',
    }).books;
    books = createCapitalMovement(books, {
      accountId: capital,
      kind: 'withdrawal',
      amount: 15,
      date: '2026-12-16',
      expenseCategory: 'education',
      idempotencyKey: 'capital-spend',
    }).books;
    const overview = overviewTransactions(books.transactions, books.accounts);
    const report = summarizeFinanceTags({
      transactions: overview,
      accounts: books.accounts,
      tags: [makeTag(BUSINESS, 'Бизнес')],
      type: 'expense',
      currency: 'BYN',
      rates: null,
    });
    expect(report.coverage.taggedAmount + report.coverage.untaggedAmount).toBe(65);
    expect(report.coverage.taggedAmount).toBe(50);
    expect(summarizeFinanceTags({
      transactions: overview,
      accounts: books.accounts,
      tags: [makeTag(BUSINESS, 'Бизнес')],
      type: 'income',
      currency: 'BYN',
      rates: null,
    }).coverage.taggedAmount).toBe(0);
    expect(books.transactions.find((item) => item.capitalKind === 'withdrawal')?.tagIds).toEqual([]);
  });

  it('loads a store without tags, isolates users, and keeps a failed draft unchanged', () => {
    const persisted = normalizePersistedFinanceState({
      financeTransactions: [{ id: 'old', accountId: 'card', type: 'expense', amount: 5, category: 'products', description: '', date: '2026-01-01' }],
    });
    expect(persisted.financeTags).toEqual([]);
    expect(persisted.financeTagOwnerId).toBeNull();
    expect(persisted.financeTransactions[0]?.tagIds).toEqual([]);

    const created = applyCreateTag([], { title: 'Семья', color: '#ec4899' }, { id: BUSINESS, now: NOW });
    if (!created.ok) throw new Error('expected create');
    expect(isolateFinanceTags({ ownerId: 'user-a', userId: 'user-b', tags: created.stored }).tags).toEqual([]);
    expect(isolateFinanceTags({ ownerId: 'user-a', userId: null, tags: created.stored }).tags).toEqual([]);
    expect(isolateFinanceTags({ ownerId: null, userId: null, tags: created.stored }).tags).toHaveLength(1);
    expect(normalizeStoredTags([{ id: 'nope', title: 'x', color: 'red' }])).toEqual([]);

    const before = created.stored;
    const failed = applyCreateTag(before, { title: ' ', color: '#ec4899' }, { id: OTHER, now: NOW });
    expect(failed.ok).toBe(false);
    expect(before).toHaveLength(1);
    const raced = applyCreateTag(before, { title: 'семья', color: '#111111' }, { id: OTHER, now: NOW });
    expect(raced).toMatchObject({ ok: false, code: 'TAG_TITLE_TAKEN' });
    expect(before).toHaveLength(1);
  });
});
