'use client';

import { useMemo, useState } from 'react';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { FinanceTagFormModal } from '@/features/finance/ui/FinanceTagFormModal';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { tagUsageCount } from '@/shared/lib/finance/finance-tag-rules';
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
import { MoreHorizontal, Plus, Search, Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-toastify';

export function FinanceTagsPanel() {
  const t = useTranslations('finance');
  const tags = useStore((state) => state.financeTags);
  const financeTransactions = useStore((state) => state.financeTransactions);
  const archiveFinanceTag = useStore((state) => state.archiveFinanceTag);
  const restoreFinanceTag = useStore((state) => state.restoreFinanceTag);
  const [query, setQuery] = useState('');
  const [showArchive, setShowArchive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StoredFinanceTag | null>(null);
  const [pendingArchive, setPendingArchive] = useState<StoredFinanceTag | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tags
      .filter((tag) => {
        if (showArchive ? !tag.archivedAt : Boolean(tag.archivedAt)) return false;
        if (!needle) return true;
        return tag.title.toLowerCase().includes(needle);
      })
      .slice()
      .sort((left, right) => left.title.localeCompare(right.title));
  }, [query, showArchive, tags]);

  const confirmArchive = async () => {
    if (!pendingArchive || busyId) return;
    setBusyId(pendingArchive.id);
    try {
      await archiveFinanceTag(pendingArchive.id);
      toast.success(t('tags.archived'));
      setPendingArchive(null);
    } catch (error) {
      toast.error(financeErrorText(error, t));
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (tag: StoredFinanceTag) => {
    if (busyId) return;
    setBusyId(tag.id);
    try {
      await restoreFinanceTag(tag.id);
      toast.success(t('tags.restored'));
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
          <h2 className="text-lg font-medium">{t('tags.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('tags.hint')}</p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus size={16} />
          {t('tags.newTag')}
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button
          type="button"
          variant={showArchive ? 'default' : 'outline'}
          size="sm"
          aria-pressed={showArchive}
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
          title={query ? t('directories.nothingFound') : showArchive ? t('tags.archiveEmpty') : t('tags.empty')}
          description={query ? t('directories.nothingFoundHint') : t('tags.emptyHint')}
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {visible.map((tag) => {
            const count = tagUsageCount(financeTransactions, tag.id);
            return (
              <li key={tag.id} className="flex items-center gap-3 bg-card px-3 py-2.5">
                <span
                  className="flex size-9 shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${tag.color}24`, color: tag.color }}
                >
                  <Tag size={16} />
                </span>
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{tag.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={t('tags.operationCount', { count })}>
                  {count}
                </span>
                {tag.archivedAt ? (
                  <Button type="button" variant="outline" size="sm" disabled={busyId === tag.id} onClick={() => void restore(tag)}>
                    {t('directories.restore')}
                  </Button>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" aria-label={t('tags.actions')}>
                        <MoreHorizontal size={16} />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          setEditing(tag);
                          setFormOpen(true);
                        }}
                      >
                        {t('directories.edit')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setPendingArchive(tag)}>{t('directories.archiveAction')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <FinanceTagFormModal open={formOpen} tag={editing} onOpenChange={setFormOpen} />

      <AlertDialog open={Boolean(pendingArchive)} onOpenChange={(open) => !open && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('tags.archiveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('tags.archiveConfirm')}</AlertDialogDescription>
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
