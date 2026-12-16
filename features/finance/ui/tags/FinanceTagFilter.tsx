'use client';

import { useMemo, useState } from 'react';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import type { TagFilterMode } from '@/shared/lib/finance/finance-tag-rules';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { cn } from '@/shared/lib/utils';
import { Check, Tags } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface FinanceTagFilterProps {
  tags: readonly StoredFinanceTag[];
  tagIds: readonly string[];
  mode: TagFilterMode;
  onChange: (next: { tagIds: string[]; mode: TagFilterMode }) => void;
}

export function FinanceTagFilter({ tags, tagIds, mode, onChange }: FinanceTagFilterProps) {
  const t = useTranslations('finance');
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const options = useMemo(
    () =>
      tags
        .filter((tag) => !needle || tag.title.toLowerCase().includes(needle))
        .slice()
        .sort((left, right) => Number(Boolean(left.archivedAt)) - Number(Boolean(right.archivedAt)) || left.title.localeCompare(right.title)),
    [needle, tags]
  );
  const label =
    mode === 'untagged'
      ? t('tags.untagged')
      : tagIds.length === 0
        ? t('tags.allTags')
        : t('tags.selectedCount', { count: tagIds.length });

  const toggle = (id: string) => {
    const nextIds = tagIds.includes(id) ? tagIds.filter((item) => item !== id) : [...tagIds, id];
    onChange({ tagIds: nextIds, mode: nextIds.length > 1 ? (mode === 'untagged' ? 'any' : mode) : 'any' });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start font-normal sm:w-56" aria-label={t('tags.filter')}>
          <Tags size={16} />
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('tags.search')}
          aria-label={t('tags.search')}
          className="mb-2 h-8"
        />
        {tagIds.length > 1 && mode !== 'untagged' && (
          <div className="mb-2 grid grid-cols-2 gap-1">
            {(['any', 'all'] as const).map((option) => (
              <Button
                key={option}
                type="button"
                size="sm"
                variant={mode === option ? 'default' : 'outline'}
                onClick={() => onChange({ tagIds: [...tagIds], mode: option })}
              >
                {option === 'any' ? t('tags.matchAny') : t('tags.matchAll')}
              </Button>
            ))}
          </div>
        )}
        <div className="max-h-56 space-y-0.5 overflow-y-auto">
          <button
            type="button"
            className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent', mode === 'untagged' && 'bg-accent')}
            onClick={() => onChange({ tagIds: [], mode: mode === 'untagged' ? 'any' : 'untagged' })}
          >
            <span className="min-w-0 flex-1">{t('tags.untagged')}</span>
            {mode === 'untagged' ? <Check size={14} /> : null}
          </button>
          {options.map((tag) => {
            const active = mode !== 'untagged' && tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent', active && 'bg-accent')}
                onClick={() => toggle(tag.id)}
              >
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{tag.title}</span>
                {tag.archivedAt ? <span className="text-xs text-muted-foreground">{t('directories.archived')}</span> : null}
                {active ? <Check size={14} className="shrink-0" /> : null}
              </button>
            );
          })}
          {options.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t('tags.noMatches')}</p>}
        </div>
        {(tagIds.length > 0 || mode === 'untagged') && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={() => onChange({ tagIds: [], mode: 'any' })}>
            {t('tags.clear')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
