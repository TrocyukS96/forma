export const FINANCE_TAG_TITLE_MAX = 50;
export const FINANCE_TAG_LIMIT = 20;

/** A tag that belongs to one user. The id stays stable when the title or color changes. */
export interface StoredFinanceTag {
  id: string;
  title: string;
  titleKey: string;
  color: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceTagRecord extends StoredFinanceTag {
  transactionCount: number;
}

export interface FinanceTagWriteInput {
  title?: unknown;
  color?: unknown;
}
