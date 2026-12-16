'use client';

import { useEffect, useState } from 'react';
import { CATEGORY_COLOR_PALETTE } from '@/entities/finance/model/category-catalog';
import { FINANCE_TAG_TITLE_MAX } from '@/entities/finance/model/finance-tag';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import { financeErrorText } from '@/features/finance/lib/finance-error-text';
import { useStore } from '@/shared/store/store-config';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import { Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-toastify';

interface FinanceTagFormModalProps {
  open: boolean;
  tag?: StoredFinanceTag | null;
  onOpenChange: (open: boolean) => void;
  onSaved?: (tag: StoredFinanceTag) => void;
}

export function FinanceTagFormModal({ open, tag = null, onOpenChange, onSaved }: FinanceTagFormModalProps) {
  const t = useTranslations('finance');
  const createFinanceTag = useStore((state) => state.createFinanceTag);
  const updateFinanceTag = useStore((state) => state.updateFinanceTag);
  const isEditing = Boolean(tag);
  const [title, setTitle] = useState('');
  const [color, setColor] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [customColor, setCustomColor] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextColor = tag?.color ?? CATEGORY_COLOR_PALETTE[3];
    setTitle(tag?.title ?? '');
    setColor(nextColor);
    setCustomColor(/^#[0-9a-fA-F]{6}$/.test(nextColor) ? nextColor : '');
    setLoading(false);
  }, [open, tag]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (loading) return;
    setLoading(true);
    const payload = { title, color };
    try {
      const saved = isEditing && tag ? await updateFinanceTag(tag.id, payload) : await createFinanceTag(payload);
      toast.success(isEditing ? t('tags.updated') : t('tags.created'));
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
          <DialogTitle>{isEditing ? t('tags.editTag') : t('tags.newTag')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="flex items-center gap-3 rounded-xl border px-3 py-2">
            <span
              className="flex size-10 items-center justify-center rounded-full"
              style={{ backgroundColor: `${color}24`, color }}
            >
              <Tag size={18} />
            </span>
            <p className="min-w-0 truncate text-sm font-medium">{title.trim() || t('tags.previewEmpty')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="tag-title">{t('tags.name')}</Label>
            <Input
              id="tag-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('tags.placeholder')}
              maxLength={FINANCE_TAG_TITLE_MAX}
              autoFocus
              required
            />
          </div>

          <div className="space-y-2">
            <Label>{t('tags.color')}</Label>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_PALETTE.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={swatch}
                  aria-pressed={color.toLowerCase() === swatch}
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
              placeholder="#8674C5"
              spellCheck={false}
              aria-label={t('directories.customColor')}
            />
          </div>

          <Button type="submit" className="w-full" loading={loading}>
            {isEditing ? t('tags.save') : t('tags.create')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
