'use client';

import type { StoredFinanceCategory } from '@/entities/finance/model/finance-category';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import type { FinanceBooks, FinanceTransaction, FinanceTransfer, TransactionType } from '@/entities/finance/model/types';
import { CURRENCY_SYMBOLS } from '@/entities/finance/model/categories';
import { convertCurrency } from '@/entities/finance/lib/currency-converter';
import { useFinanceSync } from '@/features/finance/hooks/use-finance-sync';
import { useExchangeRates } from '@/features/finance/hooks/use-exchange-rates';
import { FinanceDonutChart } from '@/features/finance/ui/FinanceDonutChart';
import { DisplayCurrencySelector } from '@/features/finance/ui/DisplayCurrencySelector';
import { FinanceVoiceButton } from '@/features/finance/ui/FinanceVoiceButton';
import { AccountDeleteButton } from '@/features/finance/ui/AccountDeleteButton';
import { AccountSettingsModal } from '@/features/finance/ui/AccountSettingsModal';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { isRegularAccount } from '@/shared/lib/finance/capital-ledger';
import { FinanceDirectoriesPanel } from '@/features/finance/ui/tags/FinanceDirectoriesPanel';
import { FinanceTagBreakdown } from '@/features/finance/ui/tags/FinanceTagBreakdown';
import { FinanceTagFilter } from '@/features/finance/ui/tags/FinanceTagFilter';
import { TransactionTagList } from '@/features/finance/ui/tags/TransactionTagList';
import { formatTransactionMoment } from '@/features/finance/lib/format-transaction-moment';
import { useFinanceCategories } from '@/features/finance/lib/use-finance-categories';
import { filterByCategoryKey } from '@/shared/lib/finance/finance-category-rules';
import { filterTransactionsByTags, summarizeFinanceTags, type TagFilterMode } from '@/shared/lib/finance/finance-tag-rules';
import { CapitalTab } from '@/features/finance/ui/capital/CapitalTab';
import { TransferDialog } from '@/features/finance/ui/capital/TransferDialog';
import {
  filterTransactionsByPeriod,
  getAccountBalanceConverted,
  getCategoryBreakdown,
  getCategoryBreakdownConverted,
  getDefaultAccountId,
  getPeriodRange,
  getTotalBalanceConverted,
  overviewTransactions,
} from '@/shared/store/slices/finance-slice';
import { useStore } from '@/shared/store/store-config';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { SegmentedControl } from '@/shared/ui/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { cn } from '@/shared/lib/utils';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Trash2,
  Wallet,
  Pencil,
  Settings,
  ArrowLeftRight,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ru, enUS } from 'date-fns/locale';

interface FinancePageProps {
  initialBooks?: FinanceBooks | null;
  initialCategories?: StoredFinanceCategory[] | null;
  initialTags?: StoredFinanceTag[] | null;
}

export function FinancePage({ initialBooks = null, initialCategories = null, initialTags = null }: FinancePageProps) {
  const hydrated = useStoreHydrated();
  useFinanceSync({ initialBooks, initialCategories, initialTags });
  const { categories, appearance } = useFinanceCategories();
  const { rates, loading: ratesLoading, error: ratesError } = useExchangeRates();

  const {
    financeAccounts,
    financeTransactions,
    selectedAccountId,
    setSelectedAccountId,
    financePeriod,
    setFinancePeriod,
    financeViewType,
    setFinanceViewType,
    displayCurrency,
    setDisplayCurrency,
    financeTags,
    openAccountForm,
    openAccountFormForEdit,
    openTransactionForm,
    openTransactionFormForEdit,
    deleteFinanceTransaction,
  } = useStore();

  const t = useTranslations('finance');
  const locale = useLocale();
  const dateLocale = locale === 'ru' ? ru : enUS;

  const [referenceDate, setReferenceDate] = useState(new Date());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'capital' | 'directories'>('overview');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<TagFilterMode>('any');
  const [tagAnalyticsType, setTagAnalyticsType] = useState<TransactionType>('expense');
  const [transfer, setTransfer] = useState<FinanceTransfer | null | false>(false);

  const regularAccounts = useMemo(
    () => financeAccounts.filter((account) => isRegularAccount(account)),
    [financeAccounts]
  );
  const activeAccounts = financeAccounts.filter((account) => !account.archivedAt);

  useEffect(() => {
    if (!selectedAccountId) return;
    const selected = financeAccounts.find((account) => account.id === selectedAccountId);
    if (selected && isRegularAccount(selected)) return;
    setSelectedAccountId(getDefaultAccountId(financeAccounts));
  }, [financeAccounts, selectedAccountId, setSelectedAccountId]);

  const selectedAccount = regularAccounts.find((a) => a.id === selectedAccountId) ?? null;
  const displaySymbol = CURRENCY_SYMBOLS[displayCurrency] ?? displayCurrency;

  const scopedTransactions = useMemo(() => {
    const overview = overviewTransactions(financeTransactions, financeAccounts);
    return selectedAccountId
      ? overview.filter((tx) => tx.accountId === selectedAccountId)
      : overview;
  }, [financeTransactions, financeAccounts, selectedAccountId]);

  const periodTransactions = useMemo(
    () => filterTransactionsByPeriod(scopedTransactions, financePeriod, referenceDate),
    [scopedTransactions, financePeriod, referenceDate]
  );

  const categoryScopedTransactions = useMemo(
    () => filterByCategoryKey(periodTransactions, categoryFilter),
    [periodTransactions, categoryFilter]
  );

  const filteredPeriodTransactions = useMemo(
    () => filterTransactionsByTags(categoryScopedTransactions, tagMode === 'untagged' || tagIds.length > 0 ? { tagIds, mode: tagMode } : null),
    [categoryScopedTransactions, tagIds, tagMode]
  );

  const categoryFilterOptions = useMemo(() => {
    const keys = new Set<string>();
    for (const category of categories) {
      if (category.type === financeViewType && !category.archivedAt) keys.add(category.key);
    }
    for (const transaction of periodTransactions) {
      if (transaction.type === financeViewType) keys.add(transaction.category);
    }
    return [...keys];
  }, [categories, financeViewType, periodTransactions]);

  const breakdown = useMemo(() => {
    if (!rates) {
      return getCategoryBreakdown(filteredPeriodTransactions, financeViewType);
    }

    const accountsForConversion = selectedAccount ? [selectedAccount] : regularAccounts;

    return getCategoryBreakdownConverted(
      filteredPeriodTransactions,
      accountsForConversion,
      financeViewType,
      displayCurrency,
      rates
    );
  }, [
    filteredPeriodTransactions,
    financeViewType,
    rates,
    selectedAccount,
    regularAccounts,
    displayCurrency,
  ]);

  const tagReport = useMemo(
    () =>
      summarizeFinanceTags({
        transactions: categoryScopedTransactions,
        accounts: financeAccounts,
        tags: financeTags,
        type: tagAnalyticsType,
        currency: displayCurrency,
        rates,
      }),
    [categoryScopedTransactions, financeAccounts, financeTags, tagAnalyticsType, displayCurrency, rates]
  );

  const formatReportAmount = (amount: number) =>
    `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${displaySymbol}`;

  const periodTotal = useMemo(
    () => breakdown.reduce((sum, item) => sum + item.amount, 0),
    [breakdown]
  );

  const totalBalance = useMemo(() => {
    if (!rates) {
      if (selectedAccount) return selectedAccount.balance;
      const currencies = new Set(regularAccounts.map((a) => a.currency));
      if (currencies.size > 1) return null;
      return regularAccounts.reduce((sum, a) => sum + a.balance, 0);
    }

    if (selectedAccount) {
      return getAccountBalanceConverted(selectedAccount, displayCurrency, rates);
    }

    return getTotalBalanceConverted(regularAccounts, displayCurrency, rates);
  }, [regularAccounts, selectedAccount, displayCurrency, rates]);

  const totalFunds = useMemo(() => {
    if (!rates) return null;
    return getTotalBalanceConverted(activeAccounts, displayCurrency, rates);
  }, [activeAccounts, displayCurrency, rates]);

  const { start, end } = getPeriodRange(financePeriod, referenceDate);
  const periodLabel =
    financePeriod === 'day'
      ? format(referenceDate, 'd MMM yyyy', { locale: dateLocale })
      : `${format(start, 'd MMM', { locale: dateLocale })} – ${format(end, 'd MMM', { locale: dateLocale })}`;

  const shiftPeriod = (direction: -1 | 1) => {
    const next = new Date(referenceDate);
    switch (financePeriod) {
      case 'day':
        next.setDate(next.getDate() + direction);
        break;
      case 'week':
        next.setDate(next.getDate() + direction * 7);
        break;
      case 'month':
        next.setMonth(next.getMonth() + direction);
        break;
      case 'year':
        next.setFullYear(next.getFullYear() + direction);
        break;
    }
    setReferenceDate(next);
  };

  const getTransactionDisplayAmount = (tx: FinanceTransaction) => {
    const account = financeAccounts.find((a) => a.id === tx.accountId);
    const accountCurrency = account?.currency ?? 'BYN';

    if (!rates || accountCurrency === displayCurrency) {
      return { amount: tx.amount, symbol: CURRENCY_SYMBOLS[accountCurrency] ?? accountCurrency };
    }

    return {
      amount: convertCurrency(tx.amount, accountCurrency, displayCurrency, rates),
      symbol: displaySymbol,
    };
  };

  const visibleTransactions = useMemo(
    () => filteredPeriodTransactions.filter((tx) => tx.type === financeViewType),
    [filteredPeriodTransactions, financeViewType]
  );

  const hiddenOnOtherAccounts = useMemo(() => {
    if (!selectedAccountId) return false;

    const otherTransactions = financeTransactions.filter(
      (tx) => tx.accountId !== selectedAccountId && tx.type === financeViewType
    );

    return filterTransactionsByPeriod(otherTransactions, financePeriod, referenceDate).length > 0;
  }, [financeTransactions, selectedAccountId, financeViewType, financePeriod, referenceDate]);

  const recentTransactions = useMemo(
    () =>
      [...visibleTransactions]
        .filter((transaction) => !transaction.capitalFlow)
        .sort((left, right) => {
          if (left.date !== right.date) return left.date < right.date ? 1 : -1;
          const leftCreated = left.createdAt ?? '';
          const rightCreated = right.createdAt ?? '';
          if (leftCreated !== rightCreated) return leftCreated < rightCreated ? 1 : -1;
          return left.id < right.id ? 1 : -1;
        })
        .slice(0, 10),
    [visibleTransactions]
  );

  if (!hydrated) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-10 w-64 rounded bg-muted" />
        <div className="h-48 rounded bg-muted" />
        <div className="h-64 rounded bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1>{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FinanceVoiceButton />
          <Button variant="outline" onClick={() => setSettingsOpen(true)}>
            <Settings size={18} />
            {t('accountSettings')}
          </Button>
          <Button variant="outline" onClick={() => openAccountForm()}>
            <Wallet size={18} />
            {t('newAccount')}
          </Button>
          <Button variant="outline" onClick={() => setTransfer(null)}>
            <ArrowLeftRight size={18} />
            {t('capital.transfer')}
          </Button>
          <Button
            variant="default"
            onClick={() => openTransactionForm('expense')}
            className="bg-destructive hover:bg-destructive/90"
          >
            <Minus size={18} />
            {t('expense')}
          </Button>
          <Button onClick={() => openTransactionForm('income')}>
            <Plus size={18} />
            {t('income')}
          </Button>
        </div>
      </div>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('tabs.overview') },
          { value: 'capital', label: t('tabs.capital') },
          { value: 'directories', label: t('tabs.directories') },
        ]}
      />

      {tab === 'directories' ? (
        <FinanceDirectoriesPanel />
      ) : tab === 'capital' ? (
        <CapitalTab onOpenTransfer={(next) => setTransfer(next ?? null)} />
      ) : regularAccounts.length === 0 ? (
        <EmptyState title={t('noAccounts')} description={t('noAccountsDescription')}>
          <Button onClick={() => openAccountForm()} className="mt-2">
            <Plus size={20} />
            {t('createAccount')}
          </Button>
        </EmptyState>
      ) : (
      <>

      <Card className="overflow-hidden border-0 bg-gradient-to-br from-emerald-700 to-emerald-900 text-white">
        <CardContent className="p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm opacity-80">{t('totalBalance')}</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">
                {totalBalance === null ? (
                  <span className="inline-flex items-center gap-2 text-lg font-medium">
                    {ratesLoading ? <Spinner className="size-5" /> : null}
                    {t('ratesLoading')}
                  </span>
                ) : (
                  `${totalBalance.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })} ${displaySymbol}`
                )}
              </p>
              {!selectedAccountId && regularAccounts.length > 1 && rates && (
                <p className="mt-1 text-xs opacity-70">{t('balanceConvertedHint')}</p>
              )}
              {!selectedAccountId && totalFunds != null && activeAccounts.length > regularAccounts.length && (
                <p className="mt-1 text-xs opacity-80">
                  {t('totalFunds')}: {totalFunds.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {displaySymbol}
                </p>
              )}
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[14rem]">
              <p className="text-sm opacity-80">{t('account')}</p>
              <div className="flex items-center gap-2">
                <Select
                  value={selectedAccountId ?? 'all'}
                  onValueChange={(value) =>
                    setSelectedAccountId(value === 'all' ? null : value)
                  }
                >
                  <SelectTrigger
                    className="w-full border-white/30 bg-white/10 text-white hover:bg-white/20 focus-visible:ring-white/30 data-[placeholder]:text-white/70 [&_svg]:text-white/70"
                    aria-label={t('selectAccount')}
                  >
                    <SelectValue placeholder={t('selectAccount')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('allAccounts')}</SelectItem>
                    {regularAccounts.map((account) => {
                      const symbol = CURRENCY_SYMBOLS[account.currency] ?? account.currency;
                      return (
                        <SelectItem key={account.id} value={account.id}>
                          {account.name} ({account.currency}) ·{' '}
                          {account.balance.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          {symbol}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {selectedAccount && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openAccountFormForEdit(selectedAccount.id)}
                      className="shrink-0 text-white hover:bg-white/20 hover:text-white"
                      aria-label={t('editAccount')}
                    >
                      <Pencil size={18} />
                    </Button>
                    <AccountDeleteButton
                      account={selectedAccount}
                      className="text-white hover:bg-white/20 hover:text-white"
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          options={[
            { value: 'expense' as const, label: t('expenses') },
            { value: 'income' as const, label: t('incomes') },
          ]}
          value={financeViewType}
          onChange={(value) => {
            setFinanceViewType(value);
            setCategoryFilter(null);
            setTagAnalyticsType(value);
          }}
        />

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Select
          value={categoryFilter ?? 'all'}
          onValueChange={(value) => setCategoryFilter(value === 'all' ? null : value)}
        >
          <SelectTrigger className="w-full sm:w-64" aria-label={t('directories.filterCategory')}>
            <SelectValue placeholder={t('directories.allCategories')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('directories.allCategories')}</SelectItem>
            {categoryFilterOptions.map((key) => (
              <SelectItem key={key} value={key}>
                {appearance(key).label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FinanceTagFilter
          tags={financeTags}
          tagIds={tagIds}
          mode={tagMode}
          onChange={(next) => {
            setTagIds(next.tagIds);
            setTagMode(next.mode);
          }}
        />
        </div>
      </div>

      <Card>
        <CardContent className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              options={[
                { value: 'day' as const, label: t('periods.day') },
                { value: 'week' as const, label: t('periods.week') },
                { value: 'month' as const, label: t('periods.month') },
                { value: 'year' as const, label: t('periods.year') },
              ]}
              value={financePeriod}
              onChange={setFinancePeriod}
              className="text-xs"
            />
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                className="rounded p-1 hover:bg-accent"
                aria-label={t('previousPeriod')}
              >
                <ChevronLeft size={18} />
              </button>
              <span className="min-w-[8rem] text-center">{periodLabel}</span>
              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                className="rounded p-1 hover:bg-accent"
                aria-label={t('nextPeriod')}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <FinanceDonutChart
            data={breakdown}
            total={periodTotal}
            currencySymbol={displaySymbol}
            className="mb-2 mt-1"
          />

          <DisplayCurrencySelector
            value={displayCurrency}
            onChange={setDisplayCurrency}
            rates={rates}
            className="mb-4 border-t pt-4"
          />

          {ratesError && (
            <p className="mb-3 text-sm text-destructive">{t('ratesError')}</p>
          )}
          {ratesLoading && !rates && (
            <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" />
              {t('ratesLoading')}
            </p>
          )}

          <FinanceTagBreakdown
            type={tagAnalyticsType}
            onTypeChange={setTagAnalyticsType}
            report={tagReport}
            formatAmount={formatReportAmount}
          />

          {breakdown.length === 0 && !hiddenOnOtherAccounts && (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('noDataForPeriod')}</p>
          )}

          {breakdown.length === 0 && hiddenOnOtherAccounts && (
            <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-dashed px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {financeViewType === 'expense'
                  ? t('expensesOnOtherAccounts')
                  : t('incomesOnOtherAccounts')}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedAccountId(null)}
              >
                {t('showAllAccounts')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {recentTransactions.length > 0 && (
        <div>
          <h2 className="mb-3 text-lg font-medium">
            {financeViewType === 'expense' ? t('recentExpenses') : t('recentIncomes')}
          </h2>
          <ul className="space-y-2">
            {recentTransactions.map((tx) => {
              const view = appearance(tx.category);
              const Icon = view.icon;
              const isExpense = tx.type === 'expense';
              const { amount, symbol } = getTransactionDisplayAmount(tx);
              const account = financeAccounts.find((a) => a.id === tx.accountId);

              return (
                <li
                  key={tx.id}
                  className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3"
                >
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: `${view.color}24` }}
                  >
                    <Icon size={20} style={{ color: view.color }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{view.label}</p>
                    {tx.description && (
                      <p className="truncate text-sm text-muted-foreground">{tx.description}</p>
                    )}
                    <TransactionTagList
                      tagIds={tx.tagIds}
                      tags={financeTags}
                      onSelect={(tagId) => {
                        setTagIds([tagId]);
                        setTagMode('any');
                      }}
                    />
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {formatTransactionMoment(tx, dateLocale)}
                      {account ? ` · ${account.name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <p
                      className={cn(
                        'font-medium tabular-nums',
                        isExpense ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                      )}
                    >
                      {isExpense ? '−' : '+'}
                      {amount.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      {symbol}
                    </p>
                    <button
                      type="button"
                      onClick={() => openTransactionFormForEdit(tx.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      aria-label={t('editTransaction')}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === tx.id}
                      onClick={() => {
                        if (deletingId) return;
                        setDeletingId(tx.id);
                        void Promise.resolve(deleteFinanceTransaction(tx.id)).finally(() => setDeletingId(null));
                      }}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-70"
                      aria-label={t('deleteTransaction')}
                    >
                      {deletingId === tx.id ? <Spinner className="size-4" /> : <Trash2 size={16} />}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      </>
      )}

      <AccountSettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
      <TransferDialog
        open={transfer !== false}
        transfer={transfer || null}
        onOpenChange={(open) => {
          if (!open) setTransfer(false);
        }}
      />
    </div>
  );
}
