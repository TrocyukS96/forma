export const TIME_TRACKING_ERROR_CODES = [
  'NOT_FOUND',
  'TITLE_REQUIRED',
  'TITLE_TOO_LONG',
  'DESCRIPTION_INVALID',
  'DESCRIPTION_TOO_LONG',
  'INVALID_TIME_ZONE',
  'CLIENT_TIME_FORBIDDEN',
  'INVALID_IDEMPOTENCY_KEY',
  'PROJECT_NOT_FOUND',
  'TASK_NOT_FOUND',
  'LOCAL_TASK_NOT_FOUND',
  'LIFE_AREA_NOT_FOUND',
  'LIFE_AREA_ARCHIVED',
  'CONFLICTING_LINKS',
  'CONFLICTING_PROJECT',
  'ACTIVE_TIMER_EXISTS',
  'ACTIVE_TIMER_CONFLICT',
  'IDEMPOTENCY_MISMATCH',
  'INVALID_RANGE',
  'INVALID_LIMIT',
  'INVALID_INTERVAL',
  'ENDED_IN_FUTURE',
  'AMBIGUOUS_LOCAL_TIME',
  'NONEXISTENT_LOCAL_TIME',
  'INTERVAL_OVERLAP',
  'ACTIVE_ENTRY_LOCKED',
  'SOURCE_INVALID',
  'LIFE_AREA_TITLE_REQUIRED',
  'LIFE_AREA_TITLE_TOO_LONG',
  'LIFE_AREA_TITLE_TAKEN',
  'LIFE_AREA_COLOR_INVALID',
  'LIFE_AREA_ICON_INVALID',
  'LIFE_AREA_PROTECTED',
  'LIFE_AREA_IN_USE',
  'GOAL_BOUNDS_REQUIRED',
  'GOAL_BOUNDS_INVALID',
  'GOAL_NOT_FOUND',
  'GOAL_ALREADY_EXISTS',
] as const;

export type TimeTrackingErrorCode = (typeof TIME_TRACKING_ERROR_CODES)[number];

export interface TimeEntryView {
  id: string;
  title: string;
  description: string;
  projectId: string | null;
  taskId: string | null;
  weekLocalTaskId: string | null;
  lifeAreaId: string | null;
  lifeAreaKey: string | null;
  lifeAreaColor: string | null;
  lifeAreaIcon: string | null;
  projectTitleSnapshot: string;
  taskTitleSnapshot: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  timeZone: string;
  source: 'TIMER' | 'MANUAL';
  lifeAreaTitle: string;
  lifeAreaTitleOverridden: boolean;
  createdAt: string;
  updatedAt: string;
  overlapMs?: number;
}

export class TimeTrackingRuleError extends Error {
  readonly code: TimeTrackingErrorCode;
  readonly active: TimeEntryView | null;
  readonly conflicts: TimeEntryView[];

  constructor(
    code: TimeTrackingErrorCode,
    active: TimeEntryView | null = null,
    conflicts: TimeEntryView[] = []
  ) {
    super(code);
    this.name = 'TimeTrackingRuleError';
    this.code = code;
    this.active = active;
    this.conflicts = conflicts;
  }
}

export function isTimeTrackingRuleError(error: unknown): error is TimeTrackingRuleError {
  return (
    error instanceof TimeTrackingRuleError ||
    (error instanceof Error &&
      error.name === 'TimeTrackingRuleError' &&
      TIME_TRACKING_ERROR_CODES.includes((error as TimeTrackingRuleError).code))
  );
}

export function timeTrackingStatus(code: TimeTrackingErrorCode): number {
  if (
    code === 'NOT_FOUND' ||
    code === 'PROJECT_NOT_FOUND' ||
    code === 'TASK_NOT_FOUND' ||
    code === 'LOCAL_TASK_NOT_FOUND' ||
    code === 'LIFE_AREA_NOT_FOUND' ||
    code === 'GOAL_NOT_FOUND'
  ) {
    return 404;
  }

  if (
    code === 'ACTIVE_TIMER_EXISTS' ||
    code === 'ACTIVE_TIMER_CONFLICT' ||
    code === 'IDEMPOTENCY_MISMATCH' ||
    code === 'INTERVAL_OVERLAP' ||
    code === 'ACTIVE_ENTRY_LOCKED' ||
    code === 'LIFE_AREA_IN_USE' ||
    code === 'LIFE_AREA_TITLE_TAKEN' ||
    code === 'GOAL_ALREADY_EXISTS'
  ) {
    return 409;
  }

  return 400;
}
