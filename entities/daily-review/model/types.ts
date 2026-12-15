export const DAILY_REVIEW_REASONS = [
  'OVERPLANNING',
  'UNPLANNED_EVENTS',
  'UNDERESTIMATED_COMPLEXITY',
  'LOW_ENERGY',
  'DISTRACTIONS',
  'PRIORITY_CHANGED',
  'EXTERNAL_DEPENDENCY',
  'OTHER',
] as const;

export type DailyReviewReasonCode = (typeof DAILY_REVIEW_REASONS)[number];

export type DayPhase = 'future' | 'current' | 'past';

export type DailyReviewTaskSource = 'GLOBAL' | 'LOCAL';

export type DailyReviewTaskOutcome =
  | 'PLANNED'
  | 'COMPLETED'
  | 'INCOMPLETE'
  | 'TRANSFERRED'
  | 'REMOVED';

export interface DailyReviewTaskView {
  id: string;
  sourceType: DailyReviewTaskSource;
  sourceTaskId: string;
  title: string;
  projectId: string | null;
  projectName: string | null;
  priority: string | null;
  status: DailyReviewTaskOutcome;
  completedAt: string | null;
  transferredToDate: string | null;
  completedEarly: boolean;
  preliminary: boolean;
  sourceExists: boolean;
}

export interface DailyReviewDaySummary {
  date: string;
  phase: DayPhase;
  historicalDataAvailable: boolean;
  plannedCount: number | null;
  completedCount: number | null;
  incompleteCount: number | null;
  transferredCount: number | null;
  removedCount: number | null;
  completionPercentage: number | null;
  hasComment: boolean;
  hasReasons: boolean;
  closedAt: string | null;
}

export interface WeekDailyReviewSummary {
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  completionPercentage: number | null;
  historicalDayCount: number;
  unavailableDayCount: number;
  preliminary: boolean;
}

export interface WeekDailyReviews {
  timeZone: string;
  today: string;
  days: DailyReviewDaySummary[];
  week: WeekDailyReviewSummary;
}

export interface DailyReviewDetail extends DailyReviewDaySummary {
  reviewId: string | null;
  weekColumnId: string | null;
  weekTitle: string | null;
  weekDateFrom: string | null;
  weekDateTo: string | null;
  weekAvailable: boolean;
  comment: string;
  reasons: DailyReviewReasonCode[];
  canEditNotes: boolean;
  tasks: DailyReviewTaskView[];
}
