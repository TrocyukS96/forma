'use client';

import { useState } from 'react';
import type { TransactionType } from '@/entities/finance/model/types';
import type { TagReport } from '@/shared/lib/finance/finance-tag-rules';
import { SegmentedControl } from '@/shared/ui/segmented-control';
import { Button } from '@/shared/ui/button';
import { useTranslations } from 'next-intl';

const PREVIEW = 6;

interface FinanceTagBreakdownProps {
  type: TransactionType;
  onTypeChange: (type: TransactionType) => void;
  report: TagReport;
  formatAmount: (amount: number) => string;
}

export function FinanceTagBreakdown({ type, onTypeChange, report, formatAmount }: FinanceTagBreakdownProps) {
  const t = useTranslations('finance');
  const [expanded, setExpanded] = useState(false);
  const max = report.items.reduce((peak, item) => Math.max(peak, item.amount), 0);
  const visible = expanded ? report.items : report.items.slice(0, PREVIEW);

  return (
    <section className="mt-6 border-t pt-4">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="text-sm font-medium">{t('tags.analyticsTitle')}</h3>
        <SegmentedControl
          value={type}
          onChange={onTypeChange}
          options={[
            { value: 'expense', label: t('expenses') },
            { value: 'income', label: t('incomes') },
          ]}
          className="text-xs"
        />
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{t('tags.overlap')}</p>
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        <Coverage label={t('tags.withTags')} count={report.coverage.taggedCount} amount={formatAmount(report.coverage.taggedAmount)} />
        <Coverage label={t('tags.withoutTags')} count={report.coverage.untaggedCount} amount={formatAmount(report.coverage.untaggedAmount)} />
      </div>
      {visible.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{t('tags.emptyAnalytics')}</p>
      ) : (
        <ul className="space-y-2">
          {visible.map((item) => (
            <li key={item.tagId} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2 text-sm">
              <span className="truncate" title={item.title}>
                <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ backgroundColor: item.color }} aria-hidden />
                {item.title}
                {item.archived ? <span className="ml-1 text-xs text-muted-foreground">{t('directories.archived')}</span> : null}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full"
                  style={{ width: max > 0 ? `${Math.max(4, (item.amount / max) * 100)}%` : '0%', backgroundColor: item.color }}
                />
              </span>
              <span className="text-right tabular-nums">
                {formatAmount(item.amount)}
                <span className="ml-1 text-xs text-muted-foreground">{item.count}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {report.items.length > PREVIEW && (
        <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setExpanded((current) => !current)}>
          {expanded ? t('tags.showLess') : t('tags.showAll')}
        </Button>
      )}
    </section>
  );
}

function Coverage({ label, count, amount }: { label: string; count: number; amount: string }) {
  return (
    <div className="rounded-lg border px-2 py-1.5">
      <p className="text-muted-foreground">{label}</p>
      <p className="font-medium tabular-nums">
        {amount}
        <span className="ml-1 font-normal text-muted-foreground">{count}</span>
      </p>
    </div>
  );
}
