'use client';

import { useMemo } from 'react';
import { getCategoryIcon } from '@/entities/finance/model/category-icons';
import {
  UNKNOWN_CATEGORY_COLOR,
  UNKNOWN_CATEGORY_ICON,
} from '@/entities/finance/model/category-catalog';
import { resolveFinanceCategories } from '@/shared/lib/finance/finance-category-rules';
import { useStore } from '@/shared/store/store-config';
import { useTranslations } from 'next-intl';

export function useFinanceCategories() {
  const stored = useStore((state) => state.financeCategories);
  const t = useTranslations('finance');
  const categories = useMemo(() => resolveFinanceCategories(stored), [stored]);

  const appearance = useMemo(() => {
    const byKey = new Map(categories.map((category) => [category.key, category]));
    return (key: string) => {
      const category = byKey.get(key);
      if (!category) {
        return {
          label: key,
          color: UNKNOWN_CATEGORY_COLOR,
          icon: getCategoryIcon(UNKNOWN_CATEGORY_ICON),
          archived: false,
          known: false,
        };
      }
      const label =
        category.systemKey && !category.titleOverridden
          ? t(`categories.${category.key}`)
          : category.title;
      return {
        label,
        color: category.color,
        icon: getCategoryIcon(category.icon),
        archived: Boolean(category.archivedAt),
        known: true,
      };
    };
  }, [categories, t]);

  return { categories, appearance };
}
