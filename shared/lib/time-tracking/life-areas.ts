export const LIFE_AREA_KEYS = [
  'WORK',
  'LEARNING',
  'SPORT',
  'FAMILY',
  'HOUSEHOLD',
  'REST',
  'PERSONAL_PROJECTS',
  'OTHER',
] as const;

export type LifeAreaKey = (typeof LIFE_AREA_KEYS)[number];

export interface DefaultLifeArea {
  key: LifeAreaKey;
  color: string;
  icon: string;
  sortOrder: number;
}

export const DEFAULT_LIFE_AREAS: readonly DefaultLifeArea[] = [
  { key: 'WORK', color: '#5188D5', icon: 'briefcase', sortOrder: 0 },
  { key: 'LEARNING', color: '#9272CC', icon: 'graduation-cap', sortOrder: 1 },
  { key: 'SPORT', color: '#519D78', icon: 'dumbbell', sortOrder: 2 },
  { key: 'FAMILY', color: '#D99455', icon: 'users', sortOrder: 3 },
  { key: 'HOUSEHOLD', color: '#B6A34D', icon: 'house', sortOrder: 4 },
  { key: 'REST', color: '#55B4BE', icon: 'coffee', sortOrder: 5 },
  { key: 'PERSONAL_PROJECTS', color: '#C779AB', icon: 'folder-kanban', sortOrder: 6 },
  { key: 'OTHER', color: '#9299A4', icon: 'circle', sortOrder: 7 },
];

export function isLifeAreaKey(value: string): value is LifeAreaKey {
  return (LIFE_AREA_KEYS as readonly string[]).includes(value);
}

export const LIFE_AREA_TITLES: Record<LifeAreaKey, { ru: string; en: string }> = {
  WORK: { ru: 'Работа', en: 'Work' },
  LEARNING: { ru: 'Обучение', en: 'Learning' },
  SPORT: { ru: 'Спорт', en: 'Sport' },
  FAMILY: { ru: 'Семья', en: 'Family' },
  HOUSEHOLD: { ru: 'Быт', en: 'Household' },
  REST: { ru: 'Отдых', en: 'Rest' },
  PERSONAL_PROJECTS: { ru: 'Личные проекты', en: 'Personal projects' },
  OTHER: { ru: 'Другое', en: 'Other' },
};

/** Compact Lucide set. System spheres already use the first eight ids. */
export const LIFE_AREA_ICONS = [
  'briefcase',
  'graduation-cap',
  'dumbbell',
  'users',
  'house',
  'coffee',
  'folder-kanban',
  'circle',
  'heart',
  'book-open',
  'palette',
  'music',
  'leaf',
  'baby',
  'shopping-bag',
  'laptop',
  'sun',
  'moon',
] as const;

export type LifeAreaIcon = (typeof LIFE_AREA_ICONS)[number];

const LIFE_AREA_ICON_SET = new Set<string>(LIFE_AREA_ICONS);

export function isLifeAreaIcon(value: string): value is LifeAreaIcon {
  return LIFE_AREA_ICON_SET.has(value);
}

export const LIFE_AREA_COLOR_PALETTE = [
  '#5188D5',
  '#9272CC',
  '#519D78',
  '#D99455',
  '#B6A34D',
  '#55B4BE',
  '#C779AB',
  '#9299A4',
  '#E06C75',
  '#3B82F6',
  '#14B8A6',
  '#F59E0B',
] as const;

export const LIFE_AREA_TITLE_MAX = 80;
export const LIFE_AREA_COLOR = /^#[0-9a-fA-F]{6}$/;

export interface LifeAreaView {
  id: string;
  key: string;
  title: string;
  titleOverridden: boolean;
  color: string;
  icon: string;
  sortOrder: number;
  isSystem: boolean;
  archivedAt: string | null;
}
