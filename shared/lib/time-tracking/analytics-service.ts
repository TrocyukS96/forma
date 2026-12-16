import 'server-only';

import type { Prisma } from '@prisma/client';
import { calendarDateOfInstant } from '@/shared/lib/planner/calendar-date';
import {
  calculateTimeAnalytics,
  type AnalyticsSourceEntry,
  type TimeAnalyticsResponse,
} from '@/shared/lib/time-tracking/analytics';
import {
  comparisonRange,
  defaultGranularity,
  isAnalyticsGranularity,
  isAnalyticsPreset,
  resolveAnalyticsPeriod,
  type AnalyticsGranularity,
  type AnalyticsPreset,
} from '@/shared/lib/time-tracking/analytics-period';
import { prisma } from '@/shared/lib/db';
import { parseTimeZone } from '@/shared/lib/time-tracking/time-entry-rules';
import { rangeBounds } from '@/shared/lib/time-tracking/time-entry-stats';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

const entrySelect = {
  id: true,
  startedAt: true,
  endedAt: true,
  lifeAreaId: true,
  projectId: true,
  taskId: true,
  weekLocalTaskId: true,
  projectTitleSnapshot: true,
  taskTitleSnapshot: true,
  lifeArea: {
    select: { key: true, color: true, icon: true, title: true, titleOverridden: true, archivedAt: true },
  },
  project: { select: { title: true, folder: { select: { title: true } } } },
  task: { select: { title: true } },
  weekLocalTask: { select: { title: true } },
} satisfies Prisma.TimeEntrySelect;

type AnalyticsRow = Prisma.TimeEntryGetPayload<{ select: typeof entrySelect }>;

export interface AnalyticsRequest {
  preset?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  timeZone?: unknown;
  granularity?: unknown;
}

function overlapWhere(userId: string, bounds: { start: Date; end: Date }): Prisma.TimeEntryWhereInput {
  return {
    userId,
    deletedAt: null,
    startedAt: { lt: bounds.end },
    OR: [{ endedAt: null }, { endedAt: { gt: bounds.start } }],
  };
}

function toSource(row: AnalyticsRow): AnalyticsSourceEntry {
  return {
    id: row.id,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    lifeAreaId: row.lifeAreaId,
    lifeAreaKey: row.lifeArea?.key ?? null,
    lifeAreaColor: row.lifeArea?.color ?? null,
    lifeAreaIcon: row.lifeArea?.icon ?? null,
    lifeAreaTitle: row.lifeArea?.title ?? '',
    lifeAreaTitleOverridden: row.lifeArea?.titleOverridden ?? false,
    lifeAreaArchived: row.lifeArea?.archivedAt != null,
    projectId: row.projectId,
    projectTitle: row.project?.title || row.projectTitleSnapshot || '',
    projectFolderTitle: row.project?.folder?.title ?? null,
    taskId: row.taskId,
    weekLocalTaskId: row.weekLocalTaskId,
    taskTitle: row.task?.title || row.weekLocalTask?.title || row.taskTitleSnapshot || '',
  };
}

async function loadSources(userId: string, bounds: { start: Date; end: Date }): Promise<AnalyticsSourceEntry[]> {
  const rows = await prisma.timeEntry.findMany({
    where: overlapWhere(userId, bounds),
    select: entrySelect,
  });
  return rows.map(toSource);
}

function parseGranularity(value: unknown, dateFrom: string, dateTo: string): AnalyticsGranularity {
  if (value == null || value === '' || value === 'auto') return defaultGranularity(dateFrom, dateTo);
  if (typeof value === 'string' && isAnalyticsGranularity(value)) return value;
  throw new TimeTrackingRuleError('INVALID_RANGE');
}

export async function getTimeAnalytics(
  userId: string,
  query: AnalyticsRequest,
  now = new Date()
): Promise<TimeAnalyticsResponse> {
  const timeZone = parseTimeZone(query.timeZone);
  if (typeof query.preset !== 'string' || !isAnalyticsPreset(query.preset)) {
    throw new TimeTrackingRuleError('INVALID_RANGE');
  }
  const preset: AnalyticsPreset = query.preset;
  const today = calendarDateOfInstant(now, timeZone);
  if (!today) throw new TimeTrackingRuleError('INVALID_TIME_ZONE');

  let period: { dateFrom: string; dateTo: string };
  try {
    period = resolveAnalyticsPeriod(preset, today, {
      dateFrom: typeof query.dateFrom === 'string' ? query.dateFrom : '',
      dateTo: typeof query.dateTo === 'string' ? query.dateTo : '',
    });
  } catch {
    throw new TimeTrackingRuleError('INVALID_RANGE');
  }

  const granularity = parseGranularity(query.granularity, period.dateFrom, period.dateTo);
  const comparison = comparisonRange(preset, period.dateFrom, period.dateTo);
  const [entries, previousEntries] = await Promise.all([
    loadSources(userId, rangeBounds(period.dateFrom, period.dateTo, timeZone)),
    loadSources(userId, rangeBounds(comparison.dateFrom, comparison.dateTo, timeZone)),
  ]);
  const analytics = calculateTimeAnalytics({
    entries,
    previousEntries,
    dateFrom: period.dateFrom,
    dateTo: period.dateTo,
    comparison,
    timeZone,
    now,
    granularity,
  });

  return { ...analytics, serverNow: now.toISOString(), timeZone, preset };
}

/** Tracked milliseconds per life area for one calendar range. Used by weekly goals. */
export async function trackedLifeAreaMs(
  userId: string,
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  now = new Date()
): Promise<Map<string, number>> {
  const entries = await loadSources(userId, rangeBounds(dateFrom, dateTo, timeZone));
  const analytics = calculateTimeAnalytics({
    entries,
    previousEntries: [],
    dateFrom,
    dateTo,
    comparison: comparisonRange('custom', dateFrom, dateTo),
    timeZone,
    now,
    granularity: 'day',
  });
  return new Map(analytics.areas.map((area) => [area.lifeAreaId ?? 'none', area.ms]));
}
