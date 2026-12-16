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
  overlapMs?: number;
}

export class TimeTrackingRuleError extends Error {
  readonly code: TimeTrackingErrorCode;
  readonly active: TimeEntryView | null;

  constructor(code: TimeTrackingErrorCode, active: TimeEntryView | null = null) {
    super(code);
    this.name = 'TimeTrackingRuleError';
    this.code = code;
    this.active = active;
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
    code === 'LIFE_AREA_NOT_FOUND'
  ) {
    return 404;
  }

  if (code === 'ACTIVE_TIMER_EXISTS' || code === 'ACTIVE_TIMER_CONFLICT' || code === 'IDEMPOTENCY_MISMATCH') {
    return 409;
  }

  return 400;
}
