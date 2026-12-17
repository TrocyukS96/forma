'use client';

import { getDateLocale } from '@/shared/lib/date-locale';
import { Button } from '@/shared/ui/button';
import { Calendar } from '@/shared/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { format, isValid, parseISO } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useState } from 'react';

type Option = { value: string; label: string; color?: string };
type Group = { label: string; items: Option[] };

// Radix reserves the empty string for resetting the selection.
const empty = '__empty__';

function item(option: Option) {
  return (
    <SelectItem key={option.value} value={option.value || empty} textValue={option.label}>
      {option.color && <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: option.color }} />}
      <span className="truncate">{option.label}</span>
    </SelectItem>
  );
}

export function TrackerSelect({ label, value, onChange, options, groups, compact }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  groups?: Group[];
  compact?: boolean;
}) {
  return (
    <Select value={value || empty} onValueChange={(next) => onChange(next === empty ? '' : next)}>
      <SelectTrigger aria-label={label} className={`${compact ? 'w-fit' : 'w-full'} min-w-0 bg-background text-foreground shadow-none [&_[data-slot=select-value]]:flex [&_[data-slot=select-value]]:items-center [&_[data-slot=select-value]]:gap-2`}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent align="start" className="max-h-72 max-w-[calc(100vw-2rem)]">
        {options.map(item)}
        {groups?.map((group, index) => group.items.length > 0 && (
          <SelectGroup key={index}>
            <SelectLabel>{group.label}</SelectLabel>
            {group.items.map(item)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

export function TrackerDate({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const locale = getDateLocale(useLocale());
  // Calendar dates are local wall dates, not UTC timestamps.
  const parsed = parseISO(value);
  const date = isValid(parsed) ? parsed : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" aria-label={label} className="min-w-0 justify-start font-normal text-foreground shadow-none">
          <CalendarDays className="text-muted-foreground" />
          {date ? format(date, 'd MMM yyyy', { locale }) : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar mode="single" locale={locale} selected={date} defaultMonth={date} onSelect={(next) => {
          if (!next) return;
          onChange(format(next, 'yyyy-MM-dd'));
          setOpen(false);
        }} />
      </PopoverContent>
    </Popover>
  );
}
