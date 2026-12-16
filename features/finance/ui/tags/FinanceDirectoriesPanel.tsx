'use client';

import { useState } from 'react';
import { FinanceCategoriesPanel } from '@/features/finance/ui/categories/FinanceCategoriesPanel';
import { FinanceTagsPanel } from '@/features/finance/ui/tags/FinanceTagsPanel';
import { SegmentedControl } from '@/shared/ui/segmented-control';
import { useTranslations } from 'next-intl';

export function FinanceDirectoriesPanel() {
  const t = useTranslations('finance');
  const [section, setSection] = useState<'categories' | 'tags'>('categories');

  return (
    <div className="space-y-4">
      <SegmentedControl
        value={section}
        onChange={setSection}
        options={[
          { value: 'categories', label: t('tags.sectionCategories') },
          { value: 'tags', label: t('tags.sectionTags') },
        ]}
      />
      {section === 'categories' ? <FinanceCategoriesPanel /> : <FinanceTagsPanel />}
    </div>
  );
}
