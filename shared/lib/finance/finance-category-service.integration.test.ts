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

describe('custom finance categories on Neon', () => {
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
    const [accounts, transactions, transfers, categories, goals] = await Promise.all([
      prisma.financeAccount.aggregate({ _count: true, _sum: { initialBalance: true } }),
      prisma.financeTransaction.aggregate({ _count: true, _sum: { amount: true } }),
      prisma.financeTransfer.aggregate({ _count: true, _sum: { debitAmount: true, creditAmount: true } }),
      prisma.financeCategory.count(),
      prisma.financeCapitalGoal.count(),
    ]);
    const categoryKeys = await prisma.financeTransaction.groupBy({
      by: ['category'],
      _count: true,
    });
    return {
      accounts: accounts._count,
      initialBalance: accounts._sum.initialBalance?.toString() ?? '0',
      transactions: transactions._count,
      transactionAmount: transactions._sum.amount?.toString() ?? '0',
      transfers: transfers._count,
      debit: transfers._sum.debitAmount?.toString() ?? '0',
      credit: transfers._sum.creditAmount?.toString() ?? '0',
      categories,
      goals,
      categoryKeys: categoryKeys.map((row) => `${row.category}:${row._count}`).sort(),
    };
  }

  it('keeps owner balances while custom categories, reports, and transfers stay consistent', async () => {
    if (!ready) throw new Error('DATABASE_URL is not available for the finance category integration test');
    const before = await snapshot();
    const {
      createFinanceAccount,
      createFinanceTransaction,
      createFinanceTransfer,
      getFinanceBooks,
    } = await import('@/shared/lib/finance/finance-service');
    const {
      archiveFinanceCategory,
      createFinanceCategory,
      listFinanceCategories,
      restoreFinanceCategory,
      updateFinanceCategory,
    } = await import('@/shared/lib/finance/finance-category-service');
    const { FinanceRuleError } = await import('@/shared/lib/finance/finance-error');
    const { getCategoryBreakdown, overviewTransactions } = await import('@/shared/store/slices/finance-slice');

    const userA = await prisma.user.create({
      data: { email: `mh005-${randomUUID()}@example.test`, name: 'MH-005 A' },
    });
    const userB = await prisma.user.create({
      data: { email: `mh005-${randomUUID()}@example.test`, name: 'MH-005 B' },
    });
    createdUserIds.push(userA.id, userB.id);

    try {
      const card = await createFinanceAccount(userA.id, {
        name: 'MH005 card',
        currency: 'BYN',
        initialBalance: 500,
      });
      const capital = await createFinanceAccount(userA.id, {
        name: 'MH005 capital',
        currency: 'BYN',
        purpose: 'CAPITAL',
        initialBalance: 0,
      });
      const dog = await createFinanceCategory(userA.id, {
        title: 'Собака',
        type: 'expense',
        color: '#b08968',
        icon: 'paw-print',
      });
      const consulting = await createFinanceCategory(userA.id, {
        title: 'Консультации',
        type: 'income',
        color: '#22c55e',
        icon: 'briefcase',
      });
      const duplicate = createFinanceCategory(userA.id, {
        title: 'собака',
        type: 'expense',
        color: '#b08968',
        icon: 'paw-print',
      });
      await expect(duplicate).rejects.toBeInstanceOf(FinanceRuleError);

      await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 85,
        category: dog.key,
        date: '2026-12-15',
      });
      await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 25,
        category: dog.key,
        date: '2026-12-15',
      });
      await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'income',
        amount: 40,
        category: consulting.key,
        date: '2026-12-15',
      });

      const other = await createFinanceCategory(userB.id, {
        title: 'Собака',
        type: 'expense',
        color: '#22c55e',
        icon: 'paw-print',
      });
      await expect(
        createFinanceTransaction(userA.id, {
          accountId: card.value.id,
          type: 'expense',
          amount: 1,
          category: other.key,
          date: '2026-12-15',
        })
      ).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });

      let books = await getFinanceBooks(userA.id);
      let overview = overviewTransactions(books.transactions, books.accounts);
      expect(getCategoryBreakdown(overview, 'expense').find((item) => item.category === dog.key)?.amount).toBe(110);

      const renamed = await updateFinanceCategory(userA.id, dog.id, {
        title: 'Домашние животные',
        color: '#0ea5e9',
        icon: 'heart',
      });
      expect(renamed.key).toBe(dog.key);
      expect(renamed.color).toBe('#0ea5e9');
      books = await getFinanceBooks(userA.id);
      overview = overviewTransactions(books.transactions, books.accounts);
      expect(getCategoryBreakdown(overview, 'expense').find((item) => item.category === dog.key)?.amount).toBe(110);
      expect(books.transactions.filter((item) => item.category === dog.key)).toHaveLength(2);

      const archived = await archiveFinanceCategory(userA.id, dog.id);
      expect(archived.archivedAt).toBeTruthy();
      books = await getFinanceBooks(userA.id);
      overview = overviewTransactions(books.transactions, books.accounts);
      expect(getCategoryBreakdown(overview, 'expense').find((item) => item.category === dog.key)?.amount).toBe(110);
      await expect(
        createFinanceTransaction(userA.id, {
          accountId: card.value.id,
          type: 'expense',
          amount: 5,
          category: dog.key,
          date: '2026-12-15',
        })
      ).rejects.toMatchObject({ code: 'CATEGORY_ARCHIVED' });
      const kept = books.transactions.find((item) => item.category === dog.key);
      if (!kept) throw new Error('expected historical expense');
      await expect(
        (await import('@/shared/lib/finance/finance-service')).updateFinanceTransaction(userA.id, kept.id, {
          accountId: kept.accountId,
          type: 'expense',
          amount: kept.amount,
          category: kept.category,
          date: kept.date,
          description: kept.description,
        })
      ).resolves.toBeTruthy();

      const restored = await restoreFinanceCategory(userA.id, dog.id);
      expect(restored.archivedAt).toBeNull();
      await createFinanceTransaction(userA.id, {
        accountId: card.value.id,
        type: 'expense',
        amount: 1,
        category: dog.key,
        date: '2026-12-15',
      });

      const regular = await createFinanceAccount(userA.id, {
        name: 'MH005 second',
        currency: 'BYN',
        initialBalance: 20,
      });
      await createFinanceTransfer(userA.id, {
        fromAccountId: card.value.id,
        toAccountId: regular.value.id,
        debitAmount: 10,
        creditAmount: 10,
        date: '2026-12-15',
        idempotencyKey: `mh005-transfer-${userA.id}`,
      });
      await createFinanceTransfer(userA.id, {
        fromAccountId: card.value.id,
        toAccountId: capital.value.id,
        debitAmount: 15,
        creditAmount: 15,
        date: '2026-12-15',
        idempotencyKey: `mh005-capital-${userA.id}`,
      });

      books = await getFinanceBooks(userA.id);
      overview = overviewTransactions(books.transactions, books.accounts);
      const expenseTotal = getCategoryBreakdown(overview, 'expense').reduce((sum, item) => sum + item.amount, 0);
      const incomeTotal = getCategoryBreakdown(overview, 'income').reduce((sum, item) => sum + item.amount, 0);
      expect(expenseTotal).toBe(111);
      expect(incomeTotal).toBe(40);
      expect(books.transfers).toHaveLength(2);
      expect(books.transactions.some((item) => item.transferId)).toBe(true);

      const reloaded = await listFinanceCategories(userA.id, { includeArchived: true });
      expect(reloaded.some((category) => category.key === dog.key && category.title === 'Домашние животные')).toBe(true);
      expect(reloaded.some((category) => category.key === 'products')).toBe(true);
      const visibleToB = await listFinanceCategories(userB.id, { includeArchived: true });
      expect(visibleToB.some((category) => category.key === dog.key)).toBe(false);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      createdUserIds.length = 0;
    }

    expect(await snapshot()).toEqual(before);
  }, 180_000);
});
