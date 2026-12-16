import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

/** 168 hours is the longest week, including a DST fallback day. */
export const MAX_WEEK_GOAL_SECONDS = 168 * 60 * 60;

export interface GoalBounds {
  minSeconds: number | null;
  maxSeconds: number | null;
}

function parseBound(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TimeTrackingRuleError('GOAL_BOUNDS_INVALID');
  }
  return value;
}

function inWeek(value: number): boolean {
  return value >= 0 && value <= MAX_WEEK_GOAL_SECONDS;
}

/** At least one bound is required. Both are whole seconds inside one week, and max is not below min. */
export function parseGoalBounds(minSeconds: unknown, maxSeconds: unknown): GoalBounds {
  const min = parseBound(minSeconds);
  const max = parseBound(maxSeconds);
  if (min == null && max == null) throw new TimeTrackingRuleError('GOAL_BOUNDS_REQUIRED');
  if ((min != null && !inWeek(min)) || (max != null && !inWeek(max)) || (min != null && max != null && max < min)) {
    throw new TimeTrackingRuleError('GOAL_BOUNDS_INVALID');
  }
  return { minSeconds: min, maxSeconds: max };
}

export function parseGoalActive(value: unknown, fallback = true): boolean {
  if (value == null) return fallback;
  if (typeof value !== 'boolean') throw new TimeTrackingRuleError('GOAL_BOUNDS_INVALID');
  return value;
}
