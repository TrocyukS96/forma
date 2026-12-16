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

export interface LifeAreaView {
  id: string;
  key: string;
  title: string;
  color: string;
  icon: string;
  sortOrder: number;
  isSystem: boolean;
  archivedAt: string | null;
}
