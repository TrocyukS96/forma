export interface LifeAreaGoalView {
  id: string;
  lifeAreaId: string;
  minSeconds: number | null;
  maxSeconds: number | null;
  isActive: boolean;
  participates: boolean;
  trackedMs: number;
  status: WeeklyGoalStatus | null;
  lifeArea: {
    id: string;
    key: string;
    title: string;
    titleOverridden: boolean;
    color: string;
    icon: string;
    archivedAt: string | null;
  };
}

export interface LifeAreaGoalList {
  serverNow: string;
  timeZone: string;
  week: { dateFrom: string; dateTo: string; through: string };
  goals: LifeAreaGoalView[];
}

export type WeeklyGoalStatus =
  | 'no-time'
  | 'in-progress'
  | 'below-minimum'
  | 'min-reached'
  | 'within-range'
  | 'max-reached'
  | 'max-exceeded';

export function weeklyGoalStatus(input: {
  trackedMs: number;
  minMs: number | null;
  maxMs: number | null;
  weekFinished: boolean;
}): WeeklyGoalStatus {
  const tracked = Number.isFinite(input.trackedMs) ? Math.max(0, input.trackedMs) : 0;
  const min = input.minMs;
  const max = input.maxMs;

  if (tracked <= 0) return 'no-time';
  if (max != null && tracked > max) return 'max-exceeded';
  if (max != null && tracked === max) return 'max-reached';
  if (min != null && max != null && tracked >= min && tracked < max) return 'within-range';
  if (min != null && max == null && tracked >= min) return 'min-reached';
  if (input.weekFinished && min != null && tracked < min) return 'below-minimum';
  return 'in-progress';
}
