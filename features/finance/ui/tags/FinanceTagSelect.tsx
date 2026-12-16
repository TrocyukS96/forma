'use client';

import { useMemo, useState } from 'react';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { cn } from '@/shared/lib/utils';
import { Check, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface FinanceTagSelectProps {
  tags: readonly StoredFinanceTag[];
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
  onCreate: () => void;
}

export function FinanceTagSelect({ tags, selectedIds, onChange, onCreate }: FinanceTagSelectProps) {
  const t = useTranslations('finance');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const byId = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const selected = selectedIds.map((id) => byId.get(id)).filter((tag): tag is StoredFinanceTag => Boolean(tag));
  const needle = query.trim().toLowerCase();
  const options = tags.filter((tag) => {
    if (tag.archivedAt && !selectedIds.includes(tag.id)) return false;
    if (!needle) return true;
    return tag.title.toLowerCase().includes(needle);
  });

  const toggle = (id: string) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id]);
  };

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((tag) => (
            <span
              key={tag.id}
              className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
              style={{ borderColor: tag.color, backgroundColor: `${tag.color}18` }}
            >
              <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
              <span className="truncate">{tag.title}</span>
              {tag.archivedAt ? <span className="text-muted-foreground">{t('directories.archived')}</span> : null}
              <button
                type="button"
                className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                aria-label={t('tags.remove', { title: tag.title })}
                onClick={() => toggle(tag.id)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onChange([])}>
            {t('tags.clear')}
          </Button>
        </div>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className="w-full justify-start font-normal">
            {t('tags.add')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('tags.search')}
            aria-label={t('tags.search')}
            className="mb-2 h-8"
            autoFocus
          />
          <div className="max-h-52 space-y-0.5 overflow-y-auto" role="listbox" aria-label={t('tags.field')} aria-multiselectable>
            {options.length === 0 ? (
              <p className="px-2 py-3 text-sm text-muted-foreground">{t('tags.noMatches')}</p>
            ) : (
              options.map((tag) => {
                const active = selectedIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => toggle(tag.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
                      active && 'bg-accent'
                    )}
                  >
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{tag.title}</span>
                    {tag.archivedAt ? <span className="text-xs text-muted-foreground">{t('directories.archived')}</span> : null}
                    {active ? <Check size={14} className="shrink-0" /> : null}
                  </button>
                );
              })
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1 w-full justify-start"
            onClick={() => {
              setOpen(false);
              onCreate();
            }}
          >
            <Plus size={14} />
            {t('tags.addInline')}
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
