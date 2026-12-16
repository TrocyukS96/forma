'use client';

import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { useTranslations } from 'next-intl';

const VISIBLE_TAGS = 3;

interface TransactionTagListProps {
  tagIds: readonly string[];
  tags: readonly StoredFinanceTag[];
  onSelect?: (tagId: string) => void;
}

export function TransactionTagList({ tagIds, tags, onSelect }: TransactionTagListProps) {
  const t = useTranslations('finance');
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const resolved = tagIds.map((id) => byId.get(id) ?? null);
  if (resolved.length === 0) return null;
  const visible = resolved.slice(0, VISIBLE_TAGS);
  const hidden = resolved.slice(VISIBLE_TAGS);

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {visible.map((tag, index) => (
        <TagChip key={tag?.id ?? tagIds[index]} tag={tag} fallbackId={tagIds[index]} onSelect={onSelect} archivedLabel={t('directories.archived')} />
      ))}
      {hidden.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="rounded-full border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent">
              {t('tags.more', { count: hidden.length })}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-56 flex-col gap-1 p-2">
            {resolved.map((tag, index) => (
              <TagChip key={`all-${tag?.id ?? tagIds[index]}`} tag={tag} fallbackId={tagIds[index]} onSelect={onSelect} archivedLabel={t('directories.archived')} />
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

function TagChip({
  tag,
  fallbackId,
  onSelect,
  archivedLabel,
}: {
  tag: StoredFinanceTag | null;
  fallbackId: string;
  onSelect?: (tagId: string) => void;
  archivedLabel: string;
}) {
  const title = tag?.title ?? fallbackId;
  const color = tag?.color ?? '#94a3b8';
  return (
    <button
      type="button"
      onClick={() => tag && onSelect?.(tag.id)}
      className="inline-flex max-w-[9rem] items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] leading-4 hover:bg-accent"
      style={{ borderColor: color }}
      title={title}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      <span className="truncate">{title}</span>
      {tag?.archivedAt ? <span className="shrink-0 text-muted-foreground">{archivedLabel}</span> : null}
    </button>
  );
}
