'use client';

import { useMemo, useState } from 'react';
import type { FinanceCategoryRecord } from '@/entities/finance/model/finance-category';
import type { TransactionType } from '@/entities/finance/model/types';
import { FinanceCategoryFormModal } from '@/features/finance/ui/FinanceCategoryFormModal';
import { useFinanceCategories } from '@/features/finance/lib/use-finance-categories';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { categoryUsageCount } from '@/shared/lib/finance/finance-category-rules';
import { useStore } from '@/shared/store/store-config';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { EmptyState } from '@/shared/ui/empty-state';
import { Input } from '@/shared/ui/input';
import { SegmentedControl } from '@/shared/ui/segmented-control';
import { MoreHorizontal, Plus, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-toastify';

export function FinanceCategoriesPanel() {
  const t = useTranslations('finance');
  const { categories, appearance } = useFinanceCategories();
  const financeTransactions = useStore((state) => state.financeTransactions);
  const archiveFinanceCategory = useStore((state) => state.archiveFinanceCategory);
  const restoreFinanceCategory = useStore((state) => state.restoreFinanceCategory);
  const [type, setType] = useState<TransactionType>('expense');
  const [query, setQuery] = useState('');
  const [showArchive, setShowArchive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceCategoryRecord | null>(null);
  const [pendingArchive, setPendingArchive] = useState<FinanceCategoryRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return categories.filter((category) => {
      if (category.type !== type) return false;
      if (showArchive ? !category.archivedAt : Boolean(category.archivedAt)) return false;
      if (!needle) return true;
      return appearance(category.key).label.toLowerCase().includes(needle);
    });
  }, [appearance, categories, query, showArchive, type]);

  const confirmArchive = async () => {
    if (!pendingArchive || busyId) return;
    setBusyId(pendingArchive.id);
    try {
      await archiveFinanceCategory(pendingArchive.id);
      toast.success(t('directories.categoryArchived'));
      setPendingArchive(null);
    } catch (error) {
      toast.error(financeErrorText(error, t));
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (category: FinanceCategoryRecord) => {
    if (busyId) return;
    setBusyId(category.id);
    try {
      await restoreFinanceCategory(category.id);
      toast.success(t('directories.categoryRestored'));
    } catch (error) {
      toast.error(financeErrorText(error, t));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium">{t('directories.categoriesTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('directories.categoriesHint')}</p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus size={16} />
          {t('directories.newCategory')}
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SegmentedControl
          value={type}
          onChange={setType}
          options={[
            { value: 'expense', label: t('expenses') },
            { value: 'income', label: t('incomes') },
          ]}
        />
        <Button
          type="button"
          variant={showArchive ? 'default' : 'outline'}
          size="sm"
          onClick={() => setShowArchive((current) => !current)}
        >
          {t('directories.archive')}
        </Button>
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('directories.search')}
            className="pl-9"
            aria-label={t('directories.search')}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title={query ? t('directories.nothingFound') : showArchive ? t('directories.archiveEmpty') : t('directories.empty')}
          description={query ? t('directories.nothingFoundHint') : t('directories.emptyHint')}
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {visible.map((category) => {
            const view = appearance(category.key);
            const Icon = view.icon;
            const count = categoryUsageCount(financeTransactions, category.key);
            return (
              <li key={category.id} className="flex items-center gap-3 bg-card px-3 py-2.5">
                <span
                  className="flex size-9 shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${view.color}24` }}
                >
                  <Icon size={16} style={{ color: view.color }} />
                </span>
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: view.color }} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{view.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count}</span>
                {category.archivedAt ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyId === category.id}
                    onClick={() => void restore(category)}
                  >
                    {t('directories.restore')}
                  </Button>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" aria-label={t('directories.actions')}>
                        <MoreHorizontal size={16} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          setEditing(category);
                          setFormOpen(true);
                        }}
                      >
                        {t('directories.edit')}
                      </DropdownMenuItem>
                      {!category.protected && (
                        <DropdownMenuItem onClick={() => setPendingArchive(category)}>
                          {t('directories.archiveAction')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <FinanceCategoryFormModal
        open={formOpen}
        category={editing}
        defaultType={type}
        onOpenChange={setFormOpen}
      />

      <AlertDialog open={Boolean(pendingArchive)} onOpenChange={(open) => !open && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('directories.archiveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('directories.archiveConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('directories.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmArchive()} disabled={Boolean(busyId)}>
              {t('directories.archiveAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
