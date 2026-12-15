import type { TransactionType } from './types';

/** Row that actually exists for a user: a custom category or a personal override of a standard one. */
export interface StoredFinanceCategory {
  id: string;
  key: string;
  title: string;
  titleKey: string;
  titleOverridden: boolean;
  type: TransactionType;
  color: string;
  icon: string;
  systemKey: string | null;
  archivedAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Standard categories and stored rows, ready for forms, filters, and charts. */
export interface FinanceCategoryRecord {
  id: string;
  key: string;
  title: string;
  titleKey: string;
  titleOverridden: boolean;
  type: TransactionType;
  color: string;
  icon: string;
  systemKey: string | null;
  archivedAt: string | null;
  sortOrder: number;
  protected: boolean;
  persisted: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface FinanceCategoryWriteInput {
  title?: unknown;
  type?: unknown;
  color?: unknown;
  icon?: unknown;
}
