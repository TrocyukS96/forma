'use client';

import { FINANCE_CURRENCIES } from '@/entities/finance/model/categories';
import type { AccountPurpose, FinanceAccount, FinanceCurrency } from '@/entities/finance/model/types';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { toLocalIsoDate } from '@/features/finance/lib/transaction-form-initial-values';
import { ACCOUNT_ICONS } from '@/features/finance/ui/capital/account-icons';
import { createFinanceId } from '@/shared/lib/finance/capital-ledger';
import { cn } from '@/shared/lib/utils';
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
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'react-toastify';

interface AccountFormProps {
  account?: FinanceAccount | null;
  onSuccess?: () => void;
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function AccountForm({ account = null, onSuccess }: AccountFormProps) {
  const t = useTranslations('finance');
  const isEditing = Boolean(account);
  const {
    addFinanceAccount,
    updateFinanceAccount,
    addFinanceTransaction,
    addCapitalMovement,
    accountFormPurpose,
  } = useStore();

  const [name, setName] = useState(account?.name ?? '');
  const [currency, setCurrency] = useState<FinanceCurrency>(account?.currency ?? 'BYN');
  const [initialBalance, setInitialBalance] = useState(
    account != null ? String(account.initialBalance) : ''
  );
  const [currentBalance, setCurrentBalance] = useState(
    account != null ? String(account.balance) : ''
  );
  const [purpose, setPurpose] = useState<AccountPurpose>(account?.purpose ?? accountFormPurpose);
  const [icon, setIcon] = useState(account?.icon ?? 'wallet');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const payload = {
      name,
      currency,
      initialBalance:
        isEditing && account
          ? account.initialBalance
          : initialBalance
            ? parseFloat(initialBalance)
            : 0,
      purpose,
      icon,
      purposeDate: toLocalIsoDate(),
    };

    try {
      if (isEditing && account) {
        await updateFinanceAccount(account.id, payload);

        const desired = roundMoney(parseFloat(currentBalance) || 0);
        const actual = roundMoney(account.balance);
        const diff = roundMoney(desired - actual);

        if (Math.abs(diff) >= 0.01) {
          const date = toLocalIsoDate();
          const amount = Math.abs(diff);
          const comment = t('balanceAdjustmentComment');

          if (purpose === 'CAPITAL') {
            await addCapitalMovement({
              accountId: account.id,
              kind: 'adjustment',
              amount,
              direction: diff > 0 ? 'in' : 'out',
              date,
              comment,
              idempotencyKey: createFinanceId(),
            });
          } else {
            await addFinanceTransaction({
              accountId: account.id,
              type: diff > 0 ? 'income' : 'expense',
              amount,
              category: diff > 0 ? 'other_income' : 'other_expense',
              description: comment,
              date,
            });
          }
        }

        toast.success(t('accountUpdated'));
      } else {
        await addFinanceAccount(payload);
        toast.success(t('accountCreated'));
        setName('');
        setInitialBalance('');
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
        <Label htmlFor="account-name">{t('accountName')}</Label>
        <Input
          id="account-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('accountNamePlaceholder')}
          required
        />
      </div>

      <div className="space-y-2">
        <Label>{t('currency')}</Label>
        <Select
          value={currency}
          onValueChange={(v) => setCurrency(v as FinanceCurrency)}
          disabled={isEditing}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FINANCE_CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>
                {t(`currencies.${c}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isEditing && (
          <p className="text-xs text-muted-foreground">{t('currencyLockedHint')}</p>
        )}
      </div>

      {isEditing ? (
        <div className="space-y-2">
          <Label htmlFor="current-balance">{t('currentBalance')}</Label>
          <Input
            id="current-balance"
            type="number"
            step="0.01"
            value={currentBalance}
            onChange={(e) => setCurrentBalance(e.target.value)}
            placeholder="0"
          />
          <p className="text-xs text-muted-foreground">{t('currentBalanceHint')}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="initial-balance">{t('initialBalance')}</Label>
          <Input
            id="initial-balance"
            type="number"
            min="0"
            step="0.01"
            value={initialBalance}
            onChange={(e) => setInitialBalance(e.target.value)}
            placeholder="0"
          />
        </div>
      )}

      <div className="space-y-2">
        <Label>{t('capital.icon')}</Label>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(ACCOUNT_ICONS) as Array<keyof typeof ACCOUNT_ICONS>).map((key) => {
            const Icon = ACCOUNT_ICONS[key];
            return (
              <button
                key={key}
                type="button"
                aria-label={t(`capital.icons.${key}`)}
                title={t(`capital.icons.${key}`)}
                className={cn(
                  'rounded-md border p-2 text-muted-foreground transition-colors hover:text-foreground',
                  icon === key && 'border-primary bg-primary/10 text-foreground'
                )}
                onClick={() => setIcon(key)}
              >
                <Icon className="size-4" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t('capital.purpose')}</Label>
        <Select value={purpose} onValueChange={(value) => setPurpose(value as AccountPurpose)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="REGULAR">{t('capital.purposeRegular')}</SelectItem>
            <SelectItem value="CAPITAL">{t('capital.purposeCapital')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Button type="submit" className="w-full" loading={loading}>
        {isEditing ? t('saveAccount') : t('createAccount')}
      </Button>
    </form>
  );
}
