'use client';

import { useEffect, useRef } from 'react';
import type { StoredFinanceCategory } from '@/entities/finance/model/finance-category';
import type { FinanceBooks } from '@/entities/finance/model/types';
import { isAuthenticatedUser } from '@/entities/user';
import { useAccess } from '@/features/access';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { isolateFinanceCategories } from '@/shared/lib/finance/finance-category-rules';
import { useStore } from '@/shared/store/store-config';

interface UseFinanceSyncOptions {
  initialBooks?: FinanceBooks | null;
  initialCategories?: StoredFinanceCategory[] | null;
}

export function useFinanceSync({
  initialBooks = null,
  initialCategories = null,
}: UseFinanceSyncOptions = {}) {
  const hydrated = useStoreHydrated();
  const { profile } = useAccess();
  const hydrateFinance = useStore((state) => state.hydrateFinance);
  const replaceFinanceCategories = useStore((state) => state.replaceFinanceCategories);
  const isAuthenticated = isAuthenticatedUser(profile);
  const userId = isAuthenticated ? profile.id : null;
  const categoriesSyncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!hydrated || !isAuthenticated || !initialBooks) {
      return;
    }

    hydrateFinance(initialBooks);
  }, [hydrateFinance, hydrated, initialBooks, isAuthenticated]);

  useEffect(() => {
    if (!hydrated) return;

    if (!userId) {
      categoriesSyncedFor.current = null;
      const state = useStore.getState();
      const isolated = isolateFinanceCategories({
        ownerId: state.financeCategoryOwnerId,
        userId: null,
        categories: state.financeCategories,
      });
      if (isolated.changed) {
        replaceFinanceCategories(isolated.categories, isolated.ownerId);
      }
      return;
    }

    if (categoriesSyncedFor.current === userId) return;
    categoriesSyncedFor.current = userId;

    const state = useStore.getState();
    const isolated = isolateFinanceCategories({
      ownerId: state.financeCategoryOwnerId,
      userId,
      categories: state.financeCategories,
    });
    replaceFinanceCategories(
      initialCategories ?? (isolated.changed ? [] : isolated.categories),
      userId
    );
  }, [hydrated, initialCategories, replaceFinanceCategories, userId]);
}
