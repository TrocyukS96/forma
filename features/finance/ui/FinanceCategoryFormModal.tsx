'use client';

import { useEffect, useState } from 'react';
import { getCategoryIcon } from '@/entities/finance/model/category-icons';
import {
  CATEGORY_COLOR_PALETTE,
  CATEGORY_TITLE_MAX,
  SELECTABLE_CATEGORY_ICONS,
  isCategoryIconId,
} from '@/entities/finance/model/category-catalog';
import type { FinanceCategoryRecord } from '@/entities/finance/model/finance-category';
import type { TransactionType } from '@/entities/finance/model/types';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { useStore } from '@/shared/store/store-config';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';
import { toast } from 'react-toastify';

interface FinanceCategoryFormModalProps {
  open: boolean;
  category?: FinanceCategoryRecord | null;
  defaultType?: TransactionType;
  lockType?: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (category: FinanceCategoryRecord) => void;
}

export function FinanceCategoryFormModal({
  open,
  category = null,
  defaultType = 'expense',
  lockType = false,
  onOpenChange,
  onSaved,
}: FinanceCategoryFormModalProps) {
  const t = useTranslations('finance');
  const { createFinanceCategory, updateFinanceCategory } = useStore();
  const isEditing = Boolean(category);
  const typeLocked = isEditing || lockType;
  const [title, setTitle] = useState('');
  const [type, setType] = useState<TransactionType>(defaultType);
  const [color, setColor] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [customColor, setCustomColor] = useState('');
  const [icon, setIcon] = useState<string>(SELECTABLE_CATEGORY_ICONS[0]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextType = category?.type ?? defaultType;
    const nextColor = category?.color ?? CATEGORY_COLOR_PALETTE[0];
    const nextIcon = category?.icon ?? SELECTABLE_CATEGORY_ICONS[nextType === 'income' ? 14 : 0];
    setType(nextType);
    setColor(nextColor);
    setCustomColor(/^#[0-9a-fA-F]{6}$/.test(nextColor) ? nextColor : '');
    setIcon(nextIcon);
    setTitle(
      category
        ? category.systemKey && !category.titleOverridden
          ? t(`categories.${category.key}`)
          : category.title
        : ''
    );
    setLoading(false);
  }, [open, category, defaultType, t]);

  const selectableIcons: readonly string[] = SELECTABLE_CATEGORY_ICONS;
  const icons =
    isCategoryIconId(icon) && !selectableIcons.includes(icon)
      ? [icon, ...selectableIcons]
      : [...selectableIcons];
  const PreviewIcon = getCategoryIcon(icon);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (loading) return;
    setLoading(true);
    const payload = {
      title,
      type,
      color,
      icon,
    };
    try {
      const saved = isEditing && category
        ? await updateFinanceCategory(category.id, payload)
        : await createFinanceCategory(payload);
      toast.success(isEditing ? t('directories.categoryUpdated') : t('directories.categoryCreated'));
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      toast.error(financeErrorText(error, t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100vh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b px-6 py-5 text-left">
          <DialogTitle>
            {isEditing ? t('directories.editCategory') : t('directories.newCategory')}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="flex items-center gap-3 rounded-xl border px-3 py-2">
            <span
              className="flex size-10 items-center justify-center rounded-full"
              style={{ backgroundColor: `${color}24` }}
            >
              <PreviewIcon size={18} style={{ color }} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{title.trim() || t('directories.titlePlaceholder')}</p>
              <p className="text-xs text-muted-foreground">
                {type === 'expense' ? t('expenses') : t('incomes')}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="category-title">{t('directories.categoryName')}</Label>
            <Input
              id="category-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('directories.titlePlaceholder')}
              maxLength={CATEGORY_TITLE_MAX}
              autoFocus
              required
              disabled={Boolean(category?.protected)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t('directories.categoryType')}</Label>
            <div className="grid grid-cols-2 gap-2">
              {(['expense', 'income'] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={type === option ? 'default' : 'outline'}
                  disabled={typeLocked}
                  onClick={() => setType(option)}
                >
                  {option === 'expense' ? t('expenses') : t('incomes')}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t('directories.icon')}</Label>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {icons.map((item) => {
                const Icon = getCategoryIcon(item);
                const selected = icon === item;
                return (
                  <button
                    key={item}
                    type="button"
                    aria-label={t(`categoryIcons.${item}`)}
                    aria-pressed={selected}
                    onClick={() => setIcon(item)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-lg border',
                      selected ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-accent'
                    )}
                  >
                    <Icon size={18} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t('directories.color')}</Label>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_PALETTE.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={swatch}
                  onClick={() => {
                    setColor(swatch);
                    setCustomColor(swatch);
                  }}
                  className={cn(
                    'size-7 rounded-full border',
                    color.toLowerCase() === swatch ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
            <Input
              value={customColor}
              onChange={(event) => {
                const next = event.target.value;
                setCustomColor(next);
                if (/^#[0-9a-fA-F]{6}$/.test(next)) setColor(next.toLowerCase());
              }}
              placeholder="#B08968"
              spellCheck={false}
              aria-label={t('directories.customColor')}
            />
          </div>

          <Button type="submit" className="w-full" loading={loading}>
            {isEditing ? t('directories.saveCategory') : t('directories.createCategory')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
