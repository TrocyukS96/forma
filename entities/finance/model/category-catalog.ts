import type { TransactionType } from './types';

export const CATEGORY_TITLE_MAX = 80;

export const UNKNOWN_CATEGORY_COLOR = '#94a3b8';
export const UNKNOWN_CATEGORY_ICON = 'more';

/** Suggested palette. Any #RRGGBB value is also accepted. */
export const CATEGORY_COLOR_PALETTE = [
  '#22c55e',
  '#3b82f6',
  '#f97316',
  '#a855f7',
  '#ec4899',
  '#eab308',
  '#ef4444',
  '#14b8a6',
  '#6366f1',
  '#d4a574',
  '#b08968',
  '#0ea5e9',
  '#84cc16',
  '#f43f5e',
  '#64748b',
  '#94a3b8',
] as const;

/** Icons a person can pick. Legacy system icons stay in the registry but are not offered for new categories. */
export const SELECTABLE_CATEGORY_ICONS = [
  'shopping-basket',
  'home',
  'car',
  'bus',
  'paw-print',
  'heart',
  'dumbbell',
  'utensils',
  'graduation-cap',
  'briefcase',
  'laptop',
  'users',
  'gift',
  'plane',
  'banknote',
  'landmark',
  'more',
] as const;

export const CATEGORY_ICON_IDS = [
  ...SELECTABLE_CATEGORY_ICONS,
  'shirt',
  'scissors',
  'film',
  'hand-coins',
  'trending-up',
] as const;

export type CategoryIconId = (typeof CATEGORY_ICON_IDS)[number];

const ICON_SET = new Set<string>(CATEGORY_ICON_IDS);

export function isCategoryIconId(value: string): value is CategoryIconId {
  return ICON_SET.has(value);
}

export interface SystemFinanceCategory {
  key: string;
  type: TransactionType;
  color: string;
  icon: CategoryIconId;
  titles: { ru: string; en: string };
  /**
   * Written automatically by transfers or capital movements.
   * The key stays selectable, but the title cannot be renamed and the category cannot be archived.
   */
  protected: boolean;
  sortOrder: number;
}

export const SYSTEM_FINANCE_CATEGORIES: readonly SystemFinanceCategory[] = [
  { key: 'products', type: 'expense', color: '#22c55e', icon: 'shopping-basket', titles: { ru: 'Продукты', en: 'Groceries' }, protected: false, sortOrder: 0 },
  { key: 'gifts', type: 'expense', color: '#ec4899', icon: 'gift', titles: { ru: 'Подарки', en: 'Gifts' }, protected: false, sortOrder: 1 },
  { key: 'home', type: 'expense', color: '#f97316', icon: 'home', titles: { ru: 'Дом', en: 'Home' }, protected: false, sortOrder: 2 },
  { key: 'cafe', type: 'expense', color: '#a855f7', icon: 'utensils', titles: { ru: 'Кафе', en: 'Cafe' }, protected: false, sortOrder: 3 },
  { key: 'purchases', type: 'expense', color: '#d4a574', icon: 'shirt', titles: { ru: 'Покупки', en: 'Shopping' }, protected: false, sortOrder: 4 },
  { key: 'services', type: 'expense', color: '#eab308', icon: 'scissors', titles: { ru: 'Услуги', en: 'Services' }, protected: true, sortOrder: 5 },
  { key: 'transport', type: 'expense', color: '#3b82f6', icon: 'car', titles: { ru: 'Транспорт', en: 'Transport' }, protected: false, sortOrder: 6 },
  { key: 'health', type: 'expense', color: '#ef4444', icon: 'heart', titles: { ru: 'Здоровье', en: 'Health' }, protected: false, sortOrder: 7 },
  { key: 'entertainment', type: 'expense', color: '#6366f1', icon: 'film', titles: { ru: 'Развлечения', en: 'Entertainment' }, protected: false, sortOrder: 8 },
  { key: 'other_expense', type: 'expense', color: '#94a3b8', icon: 'more', titles: { ru: 'Прочее', en: 'Other' }, protected: true, sortOrder: 9 },
  { key: 'salary', type: 'income', color: '#22c55e', icon: 'banknote', titles: { ru: 'Зарплата', en: 'Salary' }, protected: false, sortOrder: 10 },
  { key: 'benefit', type: 'income', color: '#3b82f6', icon: 'hand-coins', titles: { ru: 'Пособие', en: 'Benefits' }, protected: false, sortOrder: 11 },
  { key: 'pension', type: 'income', color: '#f97316', icon: 'landmark', titles: { ru: 'Пенсия', en: 'Pension' }, protected: false, sortOrder: 12 },
  { key: 'freelance', type: 'income', color: '#a855f7', icon: 'laptop', titles: { ru: 'Фриланс', en: 'Freelance' }, protected: false, sortOrder: 13 },
  { key: 'investment', type: 'income', color: '#14b8a6', icon: 'trending-up', titles: { ru: 'Инвестиции', en: 'Investments' }, protected: true, sortOrder: 14 },
  { key: 'gift_income', type: 'income', color: '#ec4899', icon: 'gift', titles: { ru: 'Подарок', en: 'Gift' }, protected: false, sortOrder: 15 },
  { key: 'other_income', type: 'income', color: '#94a3b8', icon: 'more', titles: { ru: 'Другие доходы', en: 'Other income' }, protected: true, sortOrder: 16 },
];

const SYSTEM_BY_KEY = new Map(SYSTEM_FINANCE_CATEGORIES.map((category) => [category.key, category]));

export function systemFinanceCategory(key: string): SystemFinanceCategory | null {
  return SYSTEM_BY_KEY.get(key) ?? null;
}

export function isSystemFinanceCategoryKey(key: string): boolean {
  return SYSTEM_BY_KEY.has(key);
}

export function systemCategoryId(key: string): string {
  return `sys_${key}`;
}

export function systemKeyFromCategoryId(id: string): string | null {
  if (!id.startsWith('sys_')) return null;
  const key = id.slice(4);
  return SYSTEM_BY_KEY.has(key) ? key : null;
}
