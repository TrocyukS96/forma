'use client';

import type {
  FinanceTransaction,
  TransactionType,
} from '@/entities/finance/model/types';
import { FinanceCategoryFormModal } from '@/features/finance/ui/FinanceCategoryFormModal';
import { FinanceTagFormModal } from '@/features/finance/ui/FinanceTagFormModal';
import { FinanceTagSelect } from '@/features/finance/ui/tags/FinanceTagSelect';
import { useFinanceCategories } from '@/features/finance/lib/use-finance-categories';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { selectableFinanceCategories } from '@/shared/lib/finance/finance-category-rules';
import { formatClockTime } from '@/features/finance/lib/format-transaction-moment';
import {
  buildTransactionFormValues,
  orderAccountsDefaultFirst,
  resolveNewTransactionAccountId,
} from '@/features/finance/lib/transaction-form-initial-values';
import { TransactionDateField } from '@/features/finance/ui/TransactionDateField';
import { isRegularAccount } from '@/shared/lib/finance/capital-ledger';
import { useStore } from '@/shared/store/store-config';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';

interface TransactionFormProps {
  type: TransactionType;
  transaction?: FinanceTransaction | null;
  onSuccess?: () => void;
}

export function TransactionForm({ type, transaction = null, onSuccess }: TransactionFormProps) {
  const t = useTranslations('finance');
  const isEditing = Boolean(transaction);
  const {
    financeAccounts,
    transactionFormDraft,
    addFinanceTransaction,
    updateFinanceTransaction,
  } = useStore();
  const { categories: allCategories, appearance } = useFinanceCategories();
  const financeTags = useStore((state) => state.financeTags);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [tagFormOpen, setTagFormOpen] = useState(false);
  const categories = selectableFinanceCategories(
    allCategories,
    type,
    transaction?.category ?? null
  );
  const selectableAccounts = financeAccounts.filter(
    (account) => isRegularAccount(account) || account.id === transaction?.accountId
  );
  const orderedAccounts = orderAccountsDefaultFirst(selectableAccounts);
  const draftAccountId = isEditing ? null : transactionFormDraft?.accountId;
  const defaultAccountId = resolveNewTransactionAccountId(selectableAccounts, draftAccountId);

  const initialValues = buildTransactionFormValues(
    isEditing ? null : transactionFormDraft,
    transaction?.accountId ?? defaultAccountId,
    type
  );

  const [accountId, setAccountId] = useState(
    transaction?.accountId ?? initialValues.accountId
  );
  const [accountTouched, setAccountTouched] = useState(false);
  const [category, setCategory] = useState(
    transaction?.category ?? initialValues.category
  );
  const [amount, setAmount] = useState(
    transaction ? String(transaction.amount) : initialValues.amount
  );
  const [description, setDescription] = useState(
    transaction?.description ?? initialValues.description
  );
  const [date, setDate] = useState(transaction?.date ?? initialValues.date);
  const [tagIds, setTagIds] = useState<string[]>(transaction?.tagIds ?? []);
  const [loading, setLoading] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    if (isEditing) return;
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [isEditing]);

  const recordedTime = isEditing ? formatClockTime(transaction?.createdAt) : formatClockTime(clock);

  useEffect(() => {
    if (isEditing || accountTouched || draftAccountId) return;
    if (defaultAccountId) setAccountId(defaultAccountId);
  }, [isEditing, accountTouched, draftAccountId, defaultAccountId]);

  useEffect(() => {
    const match = categories.find((item) => item.key === category);
    if (match) return;
    const fallback = categories.find((item) => !item.archivedAt);
    if (fallback) setCategory(fallback.key);
  }, [categories, category]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!accountId) {
      toast.error(financeAccounts.length ? t('selectAccount') : t('noAccountError'));
      return;
    }

    setLoading(true);

    const payload = {
      accountId,
      type,
      amount: parseFloat(amount),
      category,
      description,
      date,
      tagIds,
    };

    try {
      if (isEditing && transaction) {
        await updateFinanceTransaction(transaction.id, payload);
        toast.success(t('transactionUpdated'));
      } else {
        await addFinanceTransaction(payload);
        toast.success(type === 'expense' ? t('expenseAdded') : t('incomeAdded'));
        setAmount('');
        setDescription('');
        setTagIds([]);
      }
      onSuccess?.();
    } catch (error) {
      toast.error(financeErrorText(error, t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label>{t('account')}</Label>
        <Select
          value={accountId || undefined}
          onValueChange={(value) => {
            setAccountTouched(true);
            setAccountId(value);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t('selectAccount')} />
          </SelectTrigger>
          <SelectContent>
            {orderedAccounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name} ({account.currency})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label>{t('category')}</Label>
        <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {categories.map((cat) => {
            const view = appearance(cat.key);
            const Icon = view.icon;
            const isSelected = category === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategory(cat.key)}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-lg border p-3 text-xs transition-all',
                  isSelected
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'border-border hover:bg-accent'
                )}
              >
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${view.color}24` }}
                >
                  <Icon size={18} style={{ color: view.color }} />
                </div>
                <span className="text-center leading-tight">
                  {view.label}
                  {view.archived ? ` · ${t('directories.archived')}` : ''}
                </span>
              </button>
            );
          })}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setCategoryFormOpen(true)}>
          {t('directories.addInline')}
        </Button>
        <FinanceCategoryFormModal
          open={categoryFormOpen}
          defaultType={type}
          lockType
          onOpenChange={setCategoryFormOpen}
          onSaved={(created) => setCategory(created.key)}
        />
      </div>

      <div className="space-y-2">
        <Label>{t('tags.field')}</Label>
        <FinanceTagSelect tags={financeTags} selectedIds={tagIds} onChange={setTagIds} onCreate={() => setTagFormOpen(true)} />
        <FinanceTagFormModal
          open={tagFormOpen}
          onOpenChange={setTagFormOpen}
          onSaved={(created) => setTagIds((current) => (current.includes(created.id) ? current : [...current, created.id]))}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="amount">{t('amount')}</Label>
        <Input
          id="amount"
          type="number"
          min="0.01"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="date">{t('date')}</Label>
        <TransactionDateField id="date" value={date} onChange={setDate} time={recordedTime} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">{t('description')}</Label>
        <Textarea
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('descriptionPlaceholder')}
          rows={2}
        />
      </div>

      <Button type="submit" className="w-full" loading={loading}>
        {isEditing
          ? t('saveTransaction')
          : type === 'expense'
            ? t('addExpense')
            : t('addIncome')}
      </Button>
    </form>
  );
}
