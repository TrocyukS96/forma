import { rolloverWeekPlans } from './week-rollover';
import type { DailyReviewReason } from '@prisma/client';
import { prisma } from '@/shared/lib/db';
import { calendarDateToDb, dbDateToCalendar } from '@/shared/lib/planner/daily-review-rules';
import { finalizeOpenReviewsInRange, resolveDailyReviewClock, type DailyReviewClock } from '@/shared/lib/planner/daily-review-service';
import {
  buildPlanningAnalytics,
  parseAnalyticsCommentsQuery,
  resolveAnalyticsPeriod,
  type AnalyticsReviewInput,
  type PlanningAnalyticsReport,
  type PlanningCommentItem,
  type PlanningCommentsPage,
} from '@/shared/lib/planner/planning-analytics-rules';

const REASON_SET = new Set<string>([
  'OVERPLANNING',
  'UNPLANNED_EVENTS',
  'UNDERESTIMATED_COMPLEXITY',
  'LOW_ENERGY',
  'DISTRACTIONS',
  'PRIORITY_CHANGED',
  'EXTERNAL_DEPENDENCY',
  'OTHER',
]);

export interface PlanningAnalyticsQuery {
  preset?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  timeZone?: string | null;
  now?: Date;
}

function clockOf(query: { timeZone?: string | null; now?: Date }): DailyReviewClock {
  return { timeZone: query.timeZone ?? undefined, now: query.now };
}

function earlier(left: string, right: string): string {
  return left < right ? left : right;
}

function later(left: string, right: string): string {
  return left > right ? left : right;
}

export async function getPlanningAnalytics(userId: string, query: PlanningAnalyticsQuery = {}): Promise<PlanningAnalyticsReport> {
  const clock = resolveDailyReviewClock(clockOf(query));
  const period = resolveAnalyticsPeriod({
    today: clock.today,
    preset: query.preset,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
  });
  const rangeFrom = period.comparisonEmpty ? period.dateFrom : earlier(period.dateFrom, period.comparisonFrom);
  const rangeTo = period.comparisonEmpty ? period.dateTo : later(period.dateTo, period.comparisonTo);
  await rolloverWeekPlans(userId, clock);
  await finalizeOpenReviewsInRange(userId, rangeFrom, rangeTo, clock);

  const rows = await prisma.dailyReview.findMany({
    where: {
      userId,
      date: { gte: calendarDateToDb(rangeFrom), lte: calendarDateToDb(rangeTo) },
    },
    select: {
      id: true,
      date: true,
      status: true,
      historyAvailable: true,
      plannedCount: true,
      completedCount: true,
      incompleteCount: true,
      transferredCount: true,
      removedCount: true,
      completionPercentage: true,
      comment: true,
      reasons: true,
      weekTitleSnapshot: true,
      weekColumnId: true,
      weekColumn: { select: { archivedAt: true } },
      closedAt: true,
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });

  const reviews: AnalyticsReviewInput[] = rows.map((row) => ({
    id: row.id,
    date: dbDateToCalendar(row.date),
    status: row.status,
    historyAvailable: row.historyAvailable,
    plannedCount: row.plannedCount,
    completedCount: row.completedCount,
    incompleteCount: row.incompleteCount,
    transferredCount: row.transferredCount,
    removedCount: row.removedCount,
    completionPercentage: row.completionPercentage,
    comment: row.comment,
    reasons: row.reasons,
    weekTitle: row.weekTitleSnapshot,
    weekColumnId: row.weekColumn && row.weekColumn.archivedAt === null ? row.weekColumnId : null,
    closedAt: row.closedAt?.toISOString() ?? null,
  }));

  return buildPlanningAnalytics({
    preset: period.preset,
    today: clock.today,
    timeZone: clock.timeZone,
    dateFrom: period.dateFrom,
    dateTo: period.dateTo,
    comparisonFrom: period.comparisonFrom,
    comparisonTo: period.comparisonTo,
    comparisonMode: period.comparisonMode,
    comparisonClamped: period.comparisonClamped,
    comparisonEmpty: period.comparisonEmpty,
    reviews,
  });
}

export async function listPlanningComments(
  userId: string,
  query: PlanningAnalyticsQuery & {
    search?: string | null;
    reasons?: string | null;
    cursor?: string | null;
    limit?: string | null;
  } = {}
): Promise<PlanningCommentsPage> {
  const clock = resolveDailyReviewClock(clockOf(query));
  const parsed = parseAnalyticsCommentsQuery({
    today: clock.today,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    search: query.search,
    reasons: query.reasons,
    cursor: query.cursor,
    limit: query.limit,
  });
  const cappedTo = parsed.dateTo < clock.today ? parsed.dateTo : clock.today;
  if (parsed.dateFrom > cappedTo) return { items: [], nextCursor: null };
  await finalizeOpenReviewsInRange(userId, parsed.dateFrom, cappedTo, clock);

  const rows = await prisma.dailyReview.findMany({
    where: {
      userId,
      date: { gte: calendarDateToDb(parsed.dateFrom), lte: calendarDateToDb(cappedTo) },
      AND: [
        { OR: [{ comment: { not: '' } }, { reasons: { isEmpty: false } }] },
        ...(parsed.search ? [{ comment: { contains: parsed.search, mode: 'insensitive' as const } }] : []),
        ...(parsed.reasons.length ? [{ reasons: { hasSome: parsed.reasons as DailyReviewReason[] } }] : []),
        ...(parsed.cursor
          ? [{
              OR: [
                { date: { lt: calendarDateToDb(parsed.cursor.date) } },
                { date: calendarDateToDb(parsed.cursor.date), id: { lt: parsed.cursor.id } },
              ],
            }]
          : []),
      ],
    },
    select: {
      id: true,
      date: true,
      completionPercentage: true,
      plannedCount: true,
      completedCount: true,
      comment: true,
      reasons: true,
      weekTitleSnapshot: true,
      historyAvailable: true,
      weekColumn: { select: { archivedAt: true } },
    },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    take: parsed.limit + 1,
  });

  const page = rows.slice(0, parsed.limit);
  const last = page.at(-1);
  const items: PlanningCommentItem[] = page.map((row) => ({
    reviewId: row.id,
    date: dbDateToCalendar(row.date),
    completionPercentage: row.historyAvailable ? row.completionPercentage : null,
    plannedCount: row.historyAvailable ? row.plannedCount : null,
    completedCount: row.historyAvailable ? row.completedCount : null,
    comment: row.comment,
    reasons: row.reasons.filter((reason): reason is PlanningCommentItem['reasons'][number] => REASON_SET.has(reason)),
    weekTitle: row.weekTitleSnapshot,
    weekAvailable: Boolean(row.weekColumn && row.weekColumn.archivedAt === null),
    historyAvailable: row.historyAvailable,
  }));

  return {
    items,
    nextCursor: rows.length > parsed.limit && last ? `${dbDateToCalendar(last.date)}_${last.id}` : null,
  };
}
