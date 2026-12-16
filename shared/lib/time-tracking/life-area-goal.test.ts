import { describe, expect, it } from 'vitest';
import { MAX_WEEK_GOAL_SECONDS, parseGoalBounds } from '@/shared/lib/time-tracking/life-area-goal-rules';
import { weeklyGoalStatus } from '@/shared/lib/time-tracking/life-area-goal-progress';
import { formatAnalyticsDuration } from '@/shared/lib/time-tracking/duration-format';

const HOUR = 60 * 60 * 1000;

describe('weekly time goals', () => {
  it('accepts a minimum, a maximum, and a range inside one week', () => {
    expect(parseGoalBounds(5 * 3600, null)).toEqual({ minSeconds: 5 * 3600, maxSeconds: null });
    expect(parseGoalBounds(null, 35 * 3600)).toEqual({ minSeconds: null, maxSeconds: 35 * 3600 });
    expect(parseGoalBounds(20 * 3600, 35 * 3600)).toEqual({ minSeconds: 20 * 3600, maxSeconds: 35 * 3600 });
    expect(parseGoalBounds(0, MAX_WEEK_GOAL_SECONDS).maxSeconds).toBe(168 * 3600);
  });

  it('rejects empty, negative, reversed, fractional, and oversized bounds', () => {
    expect(() => parseGoalBounds(null, null)).toThrow('GOAL_BOUNDS_REQUIRED');
    expect(() => parseGoalBounds(-1, null)).toThrow('GOAL_BOUNDS_INVALID');
    expect(() => parseGoalBounds(10, 9)).toThrow('GOAL_BOUNDS_INVALID');
    expect(() => parseGoalBounds(1.5, null)).toThrow('GOAL_BOUNDS_INVALID');
    expect(() => parseGoalBounds(MAX_WEEK_GOAL_SECONDS + 1, null)).toThrow('GOAL_BOUNDS_INVALID');
  });

  it('describes progress without treating an open week below the minimum as a miss', () => {
    expect(weeklyGoalStatus({ trackedMs: 0, minMs: 5 * HOUR, maxMs: null, weekFinished: false })).toBe('no-time');
    expect(weeklyGoalStatus({ trackedMs: 3 * HOUR, minMs: 5 * HOUR, maxMs: null, weekFinished: false })).toBe('in-progress');
    expect(weeklyGoalStatus({ trackedMs: 5 * HOUR, minMs: 5 * HOUR, maxMs: null, weekFinished: false })).toBe('min-reached');
    expect(weeklyGoalStatus({ trackedMs: 26 * HOUR, minMs: 20 * HOUR, maxMs: 35 * HOUR, weekFinished: false })).toBe('within-range');
    expect(weeklyGoalStatus({ trackedMs: 35 * HOUR, minMs: 20 * HOUR, maxMs: 35 * HOUR, weekFinished: false })).toBe('max-reached');
    expect(weeklyGoalStatus({ trackedMs: 36 * HOUR, minMs: 20 * HOUR, maxMs: 35 * HOUR, weekFinished: false })).toBe('max-exceeded');
    expect(weeklyGoalStatus({ trackedMs: 3 * HOUR, minMs: 5 * HOUR, maxMs: null, weekFinished: true })).toBe('below-minimum');
  });

  it('formats durations in hours and minutes without showing seconds', () => {
    expect(formatAnalyticsDuration(45 * 60 * 1000, 'ru')).toBe('45 мин.');
    expect(formatAnalyticsDuration((2 * 60 + 30) * 60 * 1000, 'ru')).toBe('2 ч 30 мин.');
    expect(formatAnalyticsDuration((105 * 60 + 40) * 60 * 1000 + 59_000, 'ru')).toBe('105 ч 40 мин.');
    expect(formatAnalyticsDuration((20 * HOUR) / 7, 'ru')).toBe('2 ч 51 мин.');
    expect(formatAnalyticsDuration(2 * HOUR, 'en')).toBe('2 h');
  });
});
