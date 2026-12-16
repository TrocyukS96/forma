'use client';

import { useEffect, useRef } from 'react';
import type { StoredFinanceCategory } from '@/entities/finance/model/finance-category';
import type { StoredFinanceTag } from '@/entities/finance/model/finance-tag';
import type { FinanceBooks } from '@/entities/finance/model/types';
import { isAuthenticatedUser } from '@/entities/user';
import { useAccess } from '@/features/access';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { isolateFinanceCategories } from '@/shared/lib/finance/finance-category-rules';
import { isolateFinanceTags } from '@/shared/lib/finance/finance-tag-rules';
import { useStore } from '@/shared/store/store-config';

interface UseFinanceSyncOptions {
  initialBooks?: FinanceBooks | null;
  initialCategories?: StoredFinanceCategory[] | null;
  initialTags?: StoredFinanceTag[] | null;
}

export function useFinanceSync({
  initialBooks = null,
  initialCategories = null,
  initialTags = null,
}: UseFinanceSyncOptions = {}) {
  const hydrated = useStoreHydrated();
  const { profile } = useAccess();
  const hydrateFinance = useStore((state) => state.hydrateFinance);
  const replaceFinanceCategories = useStore((state) => state.replaceFinanceCategories);
  const replaceFinanceTags = useStore((state) => state.replaceFinanceTags);
  const isAuthenticated = isAuthenticatedUser(profile);
  const userId = isAuthenticated ? profile.id : null;
  const catalogsSyncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!hydrated || !isAuthenticated || !initialBooks) {
      return;
    }

    hydrateFinance(initialBooks);
  }, [hydrateFinance, hydrated, initialBooks, isAuthenticated]);

  useEffect(() => {
    if (!hydrated) return;

    if (!userId) {
      catalogsSyncedFor.current = null;
      const state = useStore.getState();
      const isolatedCategories = isolateFinanceCategories({
        ownerId: state.financeCategoryOwnerId,
        userId: null,
        categories: state.financeCategories,
      });
      if (isolatedCategories.changed) {
        replaceFinanceCategories(isolatedCategories.categories, isolatedCategories.ownerId);
      }
      const isolatedTags = isolateFinanceTags({
        ownerId: state.financeTagOwnerId,
        userId: null,
        tags: state.financeTags,
      });
      if (isolatedTags.changed) {
        replaceFinanceTags(isolatedTags.tags, isolatedTags.ownerId);
      }
      return;
    }

    if (catalogsSyncedFor.current === userId) return;
    catalogsSyncedFor.current = userId;

    const state = useStore.getState();
    const isolatedCategories = isolateFinanceCategories({
      ownerId: state.financeCategoryOwnerId,
      userId,
      categories: state.financeCategories,
    });
    replaceFinanceCategories(
      initialCategories ?? (isolatedCategories.changed ? [] : isolatedCategories.categories),
      userId
    );
    const isolatedTags = isolateFinanceTags({
      ownerId: state.financeTagOwnerId,
      userId,
      tags: state.financeTags,
    });
    replaceFinanceTags(initialTags ?? (isolatedTags.changed ? [] : isolatedTags.tags), userId);
  }, [hydrated, initialCategories, initialTags, replaceFinanceCategories, replaceFinanceTags, userId]);
}
