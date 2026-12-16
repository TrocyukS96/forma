import {
  LIFE_AREA_COLOR,
  LIFE_AREA_TITLE_MAX,
  LIFE_AREA_TITLES,
  isLifeAreaIcon,
  isLifeAreaKey,
  type LifeAreaKey,
} from '@/shared/lib/time-tracking/life-areas';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

export interface LifeAreaNameSource {
  id: string;
  key: string;
  title: string;
  isSystem: boolean;
  titleOverridden: boolean;
}

export function normalizeLifeAreaTitle(value: string): string {
  return value.normalize('NFC').trim().toLocaleLowerCase();
}

export function displayedLifeAreaTitles(area: LifeAreaNameSource): string[] {
  if (area.titleOverridden || !area.isSystem || !isLifeAreaKey(area.key)) {
    return area.title.trim() ? [area.title.trim()] : [];
  }
  const titles = LIFE_AREA_TITLES[area.key as LifeAreaKey];
  return [titles.ru, titles.en];
}

export function lifeAreaTitleTaken(areas: readonly LifeAreaNameSource[], title: string, exceptId?: string): boolean {
  const key = normalizeLifeAreaTitle(title);
  if (!key) return false;
  return areas.some((area) => {
    if (area.id === exceptId) return false;
    return displayedLifeAreaTitles(area).some((name) => normalizeLifeAreaTitle(name) === key);
  });
}

export function parseLifeAreaTitle(value: unknown): string {
  if (typeof value !== 'string') throw new TimeTrackingRuleError('LIFE_AREA_TITLE_REQUIRED');
  const title = value.normalize('NFC').trim();
  if (!title) throw new TimeTrackingRuleError('LIFE_AREA_TITLE_REQUIRED');
  if (title.length > LIFE_AREA_TITLE_MAX) throw new TimeTrackingRuleError('LIFE_AREA_TITLE_TOO_LONG');
  return title;
}

export function parseLifeAreaColor(value: unknown): string {
  if (typeof value !== 'string' || !LIFE_AREA_COLOR.test(value.trim())) {
    throw new TimeTrackingRuleError('LIFE_AREA_COLOR_INVALID');
  }
  return value.trim().toLowerCase();
}

export function parseLifeAreaIcon(value: unknown): string {
  if (typeof value !== 'string' || !isLifeAreaIcon(value)) {
    throw new TimeTrackingRuleError('LIFE_AREA_ICON_INVALID');
  }
  return value;
}
