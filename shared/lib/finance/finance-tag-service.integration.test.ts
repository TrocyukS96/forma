import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';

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

describe('finance tags on Neon', () => {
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

  async function snapshot() {
    const [accounts, transactions, transfers, categories, tags, links, goals] = await Promise.all([
      prisma.financeAccount.aggregate({ _count: true, _sum: { initialBalance: true } }),
      prisma.financeTransaction.aggregate({ _count: true, _sum: { amount: true } }),
      prisma.financeTransfer.aggregate({ _count: true, _sum: { debitAmount: true, creditAmount: true } }),
      prisma.financeCategory.count(),
      prisma.financeTag.count(),
      prisma.financeTransactionTag.count(),
      prisma.financeCapitalGoal.count(),
    ]);
    return {
      accounts: accounts._count,
      initialBalance: accounts._sum.initialBalance?.toString() ?? '0',
      transactions: transactions._count,
      transactionAmount: transactions._sum.amount?.toString() ?? '0',
      transfers: transfers._count,
      debit: transfers._sum.debitAmount?.toString() ?? '0',
      credit: transfers._sum.creditAmount?.toString() ?? '0',
      categories,
      tags,
      links,
      goals,
    };
  }

  it('keeps owner balances while tags, overlapping totals, and transfers stay consistent', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the finance tag integration test');
    const before = await snapshot();
    const {
      createCapitalMovementRecord,
      createFinanceAccount,
      createFinanceTransaction,
      createFinanceTransfer,
      deleteFinanceTransaction,
      getFinanceBooks,
      updateFinanceTransaction,
    } = await import('@/shared/lib/finance/finance-service');
    const { createFinanceCategory } = await import('@/shared/lib/finance/finance-category-service');
    const {
      archiveFinanceTag,
      createFinanceTag,
      listFinanceTags,
      restoreFinanceTag,
      updateFinanceTag,
    } = await import('@/shared/lib/finance/finance-tag-service');
    const { FinanceRuleError } = await import('@/shared/lib/finance/finance-error');
    const { summarizeFinanceTags, filterTransactionsByTags } = await import('@/shared/lib/finance/finance-tag-rules');
    const { overviewTransactions } = await import('@/shared/store/slices/finance-slice');

    const userA = await prisma.user.create({
      data: { email: `mh006-${randomUUID()}@example.test`, name: 'MH-006 A' },
    });
    const userB = await prisma.user.create({
      data: { email: `mh006-${randomUUID()}@example.test`, name: 'MH-006 B' },
    });
    createdUserIds.push(userA.id, userB.id);

    try {
      const card = await createFinanceAccount(userA.id, {
        name: 'MH006 card',
        currency: 'BYN',
        initialBalance: 500,
      });
      const capital = await createFinanceAccount(userA.id, {
        name: 'MH006 capital',
        currency: 'BYN',
        purpose: 'CAPITAL',
        initialBalance: 0,
      });
      const education = await createFinanceCategory(userA.id, {
        title: 'Образование',
        type: 'expense',
        color: '#6366f1',
        icon: 'graduation-cap',
      });
      const pets = await createFinanceCategory(userA.id, {
        title: 'Домашние животные',
        type: 'expense',
        color: '#b08968',
        icon: 'paw-print',
      });
      const incomeCategory = await createFinanceCategory(userA.id, {
        title: 'Консультации',
        type: 'income',
        color: '#22c55e',
        icon: 'briefcase',
      });
      const required = await createFinanceTag(userA.id, { title: 'Обязательные', color: '#ef4444' });
      const business = await createFinanceTag(userA.id, { title: 'Бизнес', color: '#8674c5' });
      const subscriptions = await createFinanceTag(userA.id, { title: 'Подписки', color: '#0ea5e9' });
      await expect(createFinanceTag(userA.id, { title: 'бизнес', color: '#111111' })).rejects.toBeInstanceOf(FinanceRuleError);
      const foreign = await createFinanceTag(userB.id, { title: 'Бизнес', color: '#22c55e' });

      const first = await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 50,
        category: education.key,
        date: '2026-12-16',
        description: 'Подписка Cursor AI',
        tagIds: [business.id, subscriptions.id, business.id],
      });
      const second = await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 70,
        category: pets.key,
        date: '2026-12-16',
        tagIds: [required.id, subscriptions.id],
      });
      const third = await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 80,
        category: education.key,
        date: '2026-12-16',
      });
      await expect(
        createFinanceTransaction(userA.id, {
          accountId: card.value.id,
          type: 'expense',
          amount: 1,
          category: education.key,
          date: '2026-12-16',
          tagIds: [foreign.id],
        })
      ).rejects.toMatchObject({ code: 'TAG_NOT_FOUND' });
      expect(await prisma.financeTransaction.count({ where: { userId: userA.id } })).toBe(3);

      const income = await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'income',
        amount: 40,
        category: incomeCategory.key,
        date: '2026-12-16',
        tagIds: [business.id],
      });

      let books = await getFinanceBooks(userA.id);
      let overview = overviewTransactions(books.transactions, books.accounts);
      const expenses = summarizeFinanceTags({
        transactions: overview,
        accounts: books.accounts,
        tags: [required, business, subscriptions].map(({ transactionCount: _count, ...tag }) => tag),
        type: 'expense',
        currency: 'BYN',
        rates: null,
      });
      expect(expenses.coverage.taggedAmount + expenses.coverage.untaggedAmount).toBe(200);
      expect(expenses.items.find((item) => item.tagId === business.id)?.amount).toBe(50);
      expect(expenses.items.find((item) => item.tagId === subscriptions.id)?.amount).toBe(120);
      expect(expenses.items.find((item) => item.tagId === required.id)?.amount).toBe(70);
      expect(expenses.coverage).toMatchObject({ taggedCount: 2, taggedAmount: 120, untaggedCount: 1, untaggedAmount: 80 });

      const anyFilter = filterTransactionsByTags(overview.filter((item) => item.type === 'expense'), {
        tagIds: [business.id, required.id],
        mode: 'any',
      });
      expect(anyFilter).toHaveLength(2);
      expect(anyFilter.reduce((sum, item) => sum + item.amount, 0)).toBe(120);
      const allFilter = filterTransactionsByTags(overview.filter((item) => item.type === 'expense'), {
        tagIds: [business.id, subscriptions.id],
        mode: 'all',
      });
      expect(allFilter).toHaveLength(1);
      expect(allFilter[0]?.amount).toBe(50);

      const incomes = summarizeFinanceTags({
        transactions: overview,
        accounts: books.accounts,
        tags: [required, business, subscriptions],
        type: 'income',
        currency: 'BYN',
        rates: null,
      });
      expect(incomes.coverage.taggedAmount).toBe(40);
      expect(incomes.items.find((item) => item.tagId === business.id)?.amount).toBe(40);

      const renamed = await updateFinanceTag(userA.id, business.id, { title: 'PacificVido', color: '#22c55e' });
      expect(renamed.id).toBe(business.id);
      books = await getFinanceBooks(userA.id);
      expect(books.transactions.find((item) => item.id === first.value.id)?.tagIds).toEqual([business.id, subscriptions.id]);
      expect(books.transactions.find((item) => item.id === first.value.id)).toMatchObject({ amount: 50, category: education.key });

      const archived = await archiveFinanceTag(userA.id, subscriptions.id);
      expect(archived.archivedAt).toBeTruthy();
      books = await getFinanceBooks(userA.id);
      overview = overviewTransactions(books.transactions, books.accounts);
      expect(
        summarizeFinanceTags({
          transactions: overview,
          accounts: books.accounts,
          tags: [archived, renamed, required],
          type: 'expense',
          currency: 'BYN',
          rates: null,
        }).items.find((item) => item.tagId === subscriptions.id)?.amount
      ).toBe(120);
      await expect(
        createFinanceTransaction(userA.id, {
          accountId: card.value.id,
          type: 'expense',
          amount: 5,
          category: education.key,
          date: '2026-12-16',
          tagIds: [subscriptions.id],
        })
      ).rejects.toMatchObject({ code: 'TAG_ARCHIVED' });
      await updateFinanceTransaction(userA.id, second.value.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 70,
        category: pets.key,
        date: '2026-12-16',
        tagIds: [required.id],
      });
      await updateFinanceTransaction(userA.id, first.value.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 50,
        category: education.key,
        date: '2026-12-16',
        description: 'Подписка Cursor AI',
      });
      books = await getFinanceBooks(userA.id);
      expect(books.transactions.find((item) => item.id === first.value.id)?.tagIds).toEqual([business.id, subscriptions.id]);
      expect(books.transactions.find((item) => item.id === second.value.id)?.tagIds).toEqual([required.id]);

      const restored = await restoreFinanceTag(userA.id, subscriptions.id);
      expect(restored.archivedAt).toBeNull();

      await deleteFinanceTransaction(userA.id, third.value.id);
      expect(await prisma.financeTag.findFirst({ where: { id: required.id, userId: userA.id } })).toBeTruthy();
      expect(await prisma.financeTransactionTag.count({ where: { transactionId: third.value.id } })).toBe(0);

      await createFinanceTransfer(userA.id, {
        fromAccountId: card.value.id,
        toAccountId: capital.value.id,
        debitAmount: 15,
        creditAmount: 15,
        date: '2026-12-16',
        idempotencyKey: `mh006-capital-${userA.id}`,
      });
      await createCapitalMovementRecord(userA.id, {
        accountId: capital.value.id,
        kind: 'withdrawal',
        amount: 10,
        date: '2026-12-16',
        expenseCategory: education.key,
        idempotencyKey: `mh006-spend-${userA.id}`,
      });
      books = await getFinanceBooks(userA.id);
      overview = overviewTransactions(books.transactions, books.accounts);
      const afterMovements = summarizeFinanceTags({
        transactions: overview,
        accounts: books.accounts,
        tags: [restored, renamed, required],
        type: 'expense',
        currency: 'BYN',
        rates: null,
      });
      expect(afterMovements.coverage.taggedAmount + afterMovements.coverage.untaggedAmount).toBe(130);
      expect(books.transactions.filter((item) => item.transferId).every((item) => item.tagIds.length === 0)).toBe(true);
      expect(books.transactions.find((item) => item.capitalKind === 'withdrawal')?.tagIds).toEqual([]);
      expect(income.value.tagIds).toEqual([business.id]);

      const visibleToB = await listFinanceTags(userB.id, { includeArchived: true });
      expect(visibleToB.some((tag) => tag.id === business.id)).toBe(false);
      expect(visibleToB.some((tag) => tag.title === 'Бизнес')).toBe(true);

      const [raceA, raceB] = await Promise.allSettled([
        createFinanceTag(userA.id, { title: 'Отпуск', color: '#f97316' }),
        createFinanceTag(userA.id, { title: 'отпуск', color: '#eab308' }),
      ]);
      const fulfilled = [raceA, raceB].filter((result) => result.status === 'fulfilled');
      const rejected = [raceA, raceB].filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      createdUserIds.length = 0;
    }

    expect(await snapshot()).toEqual(before);
  }, 300_000);
});
