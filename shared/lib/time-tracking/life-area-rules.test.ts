import { describe, expect, it } from 'vitest';
import {
  lifeAreaTitleTaken,
  parseLifeAreaColor,
  parseLifeAreaIcon,
  parseLifeAreaTitle,
} from '@/shared/lib/time-tracking/life-area-rules';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

const areas = [
  { id: 'work', key: 'WORK', title: '', isSystem: true, titleOverridden: false },
  { id: 'custom', key: 'custom_1', title: 'Сад', isSystem: false, titleOverridden: true },
];

describe('life area names', () => {
  it('trims titles and reserves both locales of a standard sphere', () => {
    expect(parseLifeAreaTitle('  Сад  ')).toBe('Сад');
    expect(() => parseLifeAreaTitle('   ')).toThrowError(new TimeTrackingRuleError('LIFE_AREA_TITLE_REQUIRED'));
    expect(() => parseLifeAreaTitle('я'.repeat(81))).toThrowError(new TimeTrackingRuleError('LIFE_AREA_TITLE_TOO_LONG'));
    expect(lifeAreaTitleTaken(areas, 'работа')).toBe(true);
    expect(lifeAreaTitleTaken(areas, 'Work')).toBe(true);
    expect(lifeAreaTitleTaken(areas, 'Музыка')).toBe(false);
    expect(lifeAreaTitleTaken(areas, 'сад')).toBe(true);
    expect(lifeAreaTitleTaken(areas, 'Сад', 'custom')).toBe(false);
  });

  it('accepts a palette hex and a registered icon', () => {
    expect(parseLifeAreaColor('#5188D5')).toBe('#5188d5');
    expect(() => parseLifeAreaColor('blue')).toThrowError(new TimeTrackingRuleError('LIFE_AREA_COLOR_INVALID'));
    expect(parseLifeAreaIcon('coffee')).toBe('coffee');
    expect(() => parseLifeAreaIcon('not-an-icon')).toThrowError(new TimeTrackingRuleError('LIFE_AREA_ICON_INVALID'));
  });
});
