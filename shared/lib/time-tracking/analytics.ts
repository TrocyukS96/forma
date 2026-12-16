import {
  addCalendarDays,
  calendarDateOfInstant,
  calendarDaysBetween,
  mondayOfCalendarWeek,
} from '@/shared/lib/planner/calendar-date';
import type { AnalyticsGranularity, AnalyticsPreset, ComparisonRange } from '@/shared/lib/time-tracking/analytics-period';
import { changePercent } from '@/shared/lib/time-tracking/duration-format';
import { overlapMs, rangeBounds } from '@/shared/lib/time-tracking/time-entry-stats';

export interface AnalyticsSourceEntry {
  id: string;
  startedAt: Date;
  endedAt: Date | null;
  lifeAreaId: string | null;
  lifeAreaKey: string | null;
  lifeAreaColor: string | null;
  lifeAreaIcon: string | null;
  lifeAreaTitle: string;
  lifeAreaTitleOverridden: boolean;
  lifeAreaArchived: boolean;
  projectId: string | null;
  projectTitle: string;
  projectFolderTitle: string | null;
  taskId: string | null;
  weekLocalTaskId: string | null;
  taskTitle: string;
}

export interface AnalyticsArea {
  lifeAreaId: string | null;
  key: string | null;
  color: string | null;
  icon: string | null;
  title: string;
  titleOverridden: boolean;
  archived: boolean;
  ms: number;
  previousMs: number;
  deltaMs: number;
  percent: number | null;
  share: number | null;
  entryCount: number;
  averagePerDayMs: number;
}

export interface AnalyticsBucketArea {
  lifeAreaId: string | null;
  key: string | null;
  color: string | null;
  ms: number;
}

export interface AnalyticsBucket {
  key: string;
  dateFrom: string;
  dateTo: string;
  totalMs: number;
  areas: AnalyticsBucketArea[];
}

export interface AnalyticsTask {
  key: string;
  taskId: string | null;
  weekLocalTaskId: string | null;
  title: string;
  ms: number;
  entryCount: number;
}

export interface AnalyticsProject {
  key: string;
  projectId: string | null;
  title: string;
  folderTitle: string | null;
  ms: number;
  share: number | null;
  entryCount: number;
  tasks: AnalyticsTask[];
}

export interface MetricComparison {
  current: number;
  previous: number;
  delta: number;
  percent: number | null;
}

export interface ActiveTimerAnalytics {
  entryId: string;
  lifeAreaId: string | null;
  areaKey: string;
  projectKey: string;
  taskKey: string;
  bucketKey: string | null;
  overlapMs: number;
  dayAlreadyCounted: boolean;
}

export interface TimeAnalytics {
  granularity: AnalyticsGranularity;
  period: {
    dateFrom: string;
    dateTo: string;
    calendarDays: number;
    start: string;
    end: string;
  };
  comparisonPeriod: {
    dateFrom: string;
    dateTo: string;
    calendarDays: number;
    lengthsDiffer: boolean;
  };
  totals: {
    totalMs: number;
    completedMs: number;
    activeMs: number;
    entryCount: number;
    daysWithTime: number;
    calendarDays: number;
  };
  comparison: {
    total: MetricComparison;
    averageMs: MetricComparison;
    entryCount: MetricComparison;
    daysWithTime: MetricComparison;
    previousEmpty: boolean;
  };
  areas: AnalyticsArea[];
  buckets: AnalyticsBucket[];
  projects: AnalyticsProject[];
  activeTimer: ActiveTimerAnalytics | null;
}

export interface TimeAnalyticsResponse extends TimeAnalytics {
  serverNow: string;
  timeZone: string;
  preset: AnalyticsPreset;
}

interface AreaAccum {
  lifeAreaId: string | null;
  key: string | null;
  color: string | null;
  icon: string | null;
  title: string;
  titleOverridden: boolean;
  archived: boolean;
  ms: number;
  entryIds: Set<string>;
}

interface TaskAccum {
  key: string;
  taskId: string | null;
  weekLocalTaskId: string | null;
  title: string;
  ms: number;
  entryIds: Set<string>;
}

interface ProjectAccum {
  key: string;
  projectId: string | null;
  title: string;
  folderTitle: string | null;
  ms: number;
  entryIds: Set<string>;
  tasks: Map<string, TaskAccum>;
}

interface DaySlot {
  date: string;
  start: Date;
  end: Date;
}

interface Aggregate {
  totalMs: number;
  completedMs: number;
  activeMs: number;
  entryCount: number;
  daysWithTime: number;
  calendarDays: number;
  areas: Map<string, AreaAccum>;
  buckets: AnalyticsBucket[];
  projects: ProjectAccum[];
  activeTimer: ActiveTimerAnalytics | null;
  periodStart: Date;
  periodEnd: Date;
  touchedDays: Set<string>;
}

function areaGroupKey(entry: AnalyticsSourceEntry): string {
  return entry.lifeAreaId ?? 'none';
}

function projectGroupKey(entry: AnalyticsSourceEntry): string {
  if (entry.projectId) return `id:${entry.projectId}`;
  const title = entry.projectTitle.trim();
  return title ? `snapshot:${title}` : 'none';
}

function taskGroupKey(entry: AnalyticsSourceEntry): string {
  if (entry.taskId) return `task:${entry.taskId}`;
  if (entry.weekLocalTaskId) return `local:${entry.weekLocalTaskId}`;
  const title = entry.taskTitle.trim();
  return title ? `snapshot:${title}` : 'none';
}

function finiteDate(value: Date | null): number | null {
  if (!(value instanceof Date)) return null;
  const time = value.getTime();
  return Number.isFinite(time) ? time : null;
}

function buildDays(dateFrom: string, dateTo: string, timeZone: string): DaySlot[] {
  const days: DaySlot[] = [];
  let cursor = dateFrom;
  while (true) {
    const next = addCalendarDays(cursor, 1);
    days.push({ date: cursor, start: rangeBounds(cursor, cursor, timeZone).start, end: rangeBounds(cursor, cursor, timeZone).end });
    if (cursor === dateTo) break;
    cursor = next;
  }
  return days;
}

function bucketKeyFor(date: string, granularity: AnalyticsGranularity): string {
  if (granularity === 'day') return date;
  if (granularity === 'week') return mondayOfCalendarWeek(date);
  return date.slice(0, 7);
}

function metric(current: number, previous: number): MetricComparison {
  const delta = current - previous;
  return {
    current,
    previous,
    delta: Number.isFinite(delta) ? delta : 0,
    percent: changePercent(current, previous),
  };
}

function shareOf(part: number, total: number): number | null {
  if (!(total > 0) || !Number.isFinite(part)) return null;
  const value = (part / total) * 100;
  return Number.isFinite(value) ? value : null;
}

function ensureArea(areas: Map<string, AreaAccum>, entry: AnalyticsSourceEntry): AreaAccum {
  const key = areaGroupKey(entry);
  const current = areas.get(key);
  if (current) {
    if (!current.title && entry.lifeAreaTitle) current.title = entry.lifeAreaTitle;
    if (entry.lifeAreaTitleOverridden) current.titleOverridden = true;
    if (entry.lifeAreaColor) current.color = entry.lifeAreaColor;
    if (entry.lifeAreaIcon) current.icon = entry.lifeAreaIcon;
    if (entry.lifeAreaArchived) current.archived = true;
    return current;
  }
  const created: AreaAccum = {
    lifeAreaId: entry.lifeAreaId,
    key: entry.lifeAreaKey,
    color: entry.lifeAreaColor,
    icon: entry.lifeAreaIcon,
    title: entry.lifeAreaTitle,
    titleOverridden: entry.lifeAreaTitleOverridden,
    archived: entry.lifeAreaArchived,
    ms: 0,
    entryIds: new Set(),
  };
  areas.set(key, created);
  return created;
}

function aggregate(
  entries: readonly AnalyticsSourceEntry[],
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  now: Date,
  granularity: AnalyticsGranularity
): Aggregate {
  const bounds = rangeBounds(dateFrom, dateTo, timeZone);
  const days = buildDays(dateFrom, dateTo, timeZone);
  const dayIndex = new Map(days.map((day, index) => [day.date, index]));
  const areas = new Map<string, AreaAccum>();
  const projects = new Map<string, ProjectAccum>();
  const dayAreas = new Map<string, Map<string, number>>();
  const touchedDays = new Set<string>();
  const seen = new Set<string>();
  let totalMs = 0;
  let completedMs = 0;
  let activeMs = 0;
  let entryCount = 0;
  let activeTimer: ActiveTimerAnalytics | null = null;
  const nowMs = now.getTime();
  const nowInside = nowMs >= bounds.start.getTime() && nowMs < bounds.end.getTime();
  const today = calendarDateOfInstant(now, timeZone);

  for (const entry of entries) {
    if (!entry.id || seen.has(entry.id)) continue;
    const startMs = finiteDate(entry.startedAt);
    const endedMs = entry.endedAt == null ? null : finiteDate(entry.endedAt);
    if (startMs == null || (entry.endedAt != null && endedMs == null)) continue;
    seen.add(entry.id);

    const rawEnd = endedMs ?? nowMs;
    const endMs = Math.min(rawEnd, nowMs);
    const todayInPeriod = today && today >= dateFrom && today <= dateTo ? today : null;
    if (!(endMs > startMs)) {
      const runningAtNow = entry.endedAt == null && nowInside && startMs <= nowMs && startMs < bounds.end.getTime() && todayInPeriod != null;
      if (runningAtNow) {
        const area = ensureArea(areas, entry);
        area.entryIds.add(entry.id);
        rememberProject(projects, entry, 0, entry.id);
        entryCount += 1;
        activeTimer = liveTimer(entry, 0, granularity, todayInPeriod, false);
      }
      continue;
    }

    const start = new Date(startMs);
    const end = new Date(endMs);
    const ms = overlapMs(start, end, bounds.start, bounds.end);
    const running = entry.endedAt == null;
    if (ms <= 0) {
      if (running && nowInside && startMs <= nowMs && startMs < bounds.end.getTime() && todayInPeriod) {
        const area = ensureArea(areas, entry);
        area.entryIds.add(entry.id);
        rememberProject(projects, entry, 0, entry.id);
        entryCount += 1;
        activeTimer = liveTimer(entry, 0, granularity, todayInPeriod, touchedDays.has(todayInPeriod));
      }
      continue;
    }

    entryCount += 1;
    totalMs += ms;
    if (running) activeMs += ms;
    else completedMs += ms;

    const area = ensureArea(areas, entry);
    area.ms += ms;
    area.entryIds.add(entry.id);
    rememberProject(projects, entry, ms, entry.id);

    const firstDate = calendarDateOfInstant(startMs < bounds.start.getTime() ? bounds.start : start, timeZone) ?? dateFrom;
    const lastDate = calendarDateOfInstant(new Date(Math.min(endMs, bounds.end.getTime()) - 1), timeZone) ?? dateTo;
    let cursor = firstDate < dateFrom ? dateFrom : firstDate;
    const last = lastDate > dateTo ? dateTo : lastDate;
    while (cursor <= last) {
      const slot = days[dayIndex.get(cursor) ?? -1];
      if (slot) {
        const segment = overlapMs(start, end, slot.start, slot.end);
        if (segment > 0) {
          touchedDays.add(cursor);
          const bucket = dayAreas.get(cursor) ?? new Map<string, number>();
          const group = areaGroupKey(entry);
          bucket.set(group, (bucket.get(group) ?? 0) + segment);
          dayAreas.set(cursor, bucket);
        }
      }
      if (cursor === last) break;
      cursor = addCalendarDays(cursor, 1);
    }

    if (running) {
      activeTimer = liveTimer(entry, ms, granularity, todayInPeriod, Boolean(todayInPeriod && touchedDays.has(todayInPeriod)));
    }
  }

  return {
    totalMs,
    completedMs,
    activeMs,
    entryCount,
    daysWithTime: touchedDays.size,
    calendarDays: days.length,
    areas,
    buckets: buildBuckets(days, dayAreas, areas, granularity),
    projects: [...projects.values()],
    activeTimer,
    periodStart: bounds.start,
    periodEnd: bounds.end,
    touchedDays,
  };
}

function liveTimer(
  entry: AnalyticsSourceEntry,
  overlap: number,
  granularity: AnalyticsGranularity,
  todayInPeriod: string | null,
  dayAlreadyCounted: boolean
): ActiveTimerAnalytics {
  return {
    entryId: entry.id,
    lifeAreaId: entry.lifeAreaId,
    areaKey: areaGroupKey(entry),
    projectKey: projectGroupKey(entry),
    taskKey: taskGroupKey(entry),
    bucketKey: todayInPeriod ? bucketKeyFor(todayInPeriod, granularity) : null,
    overlapMs: overlap,
    dayAlreadyCounted,
  };
}

function rememberProject(projects: Map<string, ProjectAccum>, entry: AnalyticsSourceEntry, ms: number, entryId?: string): void {
  const key = projectGroupKey(entry);
  let project = projects.get(key);
  if (!project) {
    project = {
      key,
      projectId: entry.projectId,
      title: entry.projectTitle.trim(),
      folderTitle: entry.projectFolderTitle,
      ms: 0,
      entryIds: new Set(),
      tasks: new Map(),
    };
    projects.set(key, project);
  } else if (!project.folderTitle && entry.projectFolderTitle) {
    project.folderTitle = entry.projectFolderTitle;
  }
  if (!project.title && entry.projectTitle.trim()) project.title = entry.projectTitle.trim();
  project.ms += ms;
  if (entryId) project.entryIds.add(entryId);

  const taskKey = taskGroupKey(entry);
  let task = project.tasks.get(taskKey);
  if (!task) {
    task = {
      key: taskKey,
      taskId: entry.taskId,
      weekLocalTaskId: entry.weekLocalTaskId,
      title: entry.taskTitle.trim(),
      ms: 0,
      entryIds: new Set(),
    };
    project.tasks.set(taskKey, task);
  } else if (!task.title && entry.taskTitle.trim()) {
    task.title = entry.taskTitle.trim();
  }
  task.ms += ms;
  if (entryId) task.entryIds.add(entryId);
}

function buildBuckets(
  days: DaySlot[],
  dayAreas: Map<string, Map<string, number>>,
  areas: Map<string, AreaAccum>,
  granularity: AnalyticsGranularity
): AnalyticsBucket[] {
  const groups = new Map<string, { dateFrom: string; dateTo: string; dates: string[] }>();
  for (const day of days) {
    const key = bucketKeyFor(day.date, granularity);
    const group = groups.get(key);
    if (!group) groups.set(key, { dateFrom: day.date, dateTo: day.date, dates: [day.date] });
    else {
      group.dateTo = day.date;
      group.dates.push(day.date);
    }
  }

  return [...groups.entries()].map(([key, group]) => {
    const combined = new Map<string, number>();
    for (const date of group.dates) {
      const segments = dayAreas.get(date);
      if (!segments) continue;
      for (const [areaKey, ms] of segments) combined.set(areaKey, (combined.get(areaKey) ?? 0) + ms);
    }
    const bucketAreas = [...combined.entries()]
      .filter(([, ms]) => ms > 0)
      .map(([areaKey, ms]) => {
        const meta = areas.get(areaKey);
        return {
          lifeAreaId: meta?.lifeAreaId ?? null,
          key: meta?.key ?? null,
          color: meta?.color ?? null,
          ms,
        };
      });
    return {
      key,
      dateFrom: group.dateFrom,
      dateTo: group.dateTo,
      totalMs: bucketAreas.reduce((sum, area) => sum + area.ms, 0),
      areas: bucketAreas,
    };
  });
}

function toAreas(
  current: Map<string, AreaAccum>,
  previous: Map<string, AreaAccum>,
  totalMs: number,
  calendarDays: number,
  keepKey: string | null
): AnalyticsArea[] {
  const keys = new Set([...current.keys(), ...previous.keys()]);
  const areas: AnalyticsArea[] = [];
  for (const key of keys) {
    const row = current.get(key);
    const earlier = previous.get(key);
    const meta = row ?? earlier;
    if (!meta) continue;
    const ms = row?.ms ?? 0;
    const previousMs = earlier?.ms ?? 0;
    if (ms <= 0 && previousMs <= 0 && key !== keepKey) continue;
    areas.push({
      lifeAreaId: meta.lifeAreaId,
      key: meta.key,
      color: meta.color,
      icon: meta.icon,
      title: meta.title,
      titleOverridden: meta.titleOverridden,
      archived: meta.archived,
      ms,
      previousMs,
      deltaMs: ms - previousMs,
      percent: changePercent(ms, previousMs),
      share: shareOf(ms, totalMs),
      entryCount: row?.entryIds.size ?? 0,
      averagePerDayMs: calendarDays > 0 ? ms / calendarDays : 0,
    });
  }
  areas.sort((left, right) => right.ms - left.ms || right.previousMs - left.previousMs || (left.lifeAreaId ?? '').localeCompare(right.lifeAreaId ?? ''));
  return areas;
}

function toProjects(projects: ProjectAccum[], totalMs: number, keepProjectKey: string | null, keepTaskKey: string | null): AnalyticsProject[] {
  return projects
    .filter((project) => project.ms > 0 || project.key === keepProjectKey)
    .map((project) => ({
      key: project.key,
      projectId: project.projectId,
      title: project.title,
      folderTitle: project.folderTitle,
      ms: project.ms,
      share: shareOf(project.ms, totalMs),
      entryCount: project.entryIds.size,
      tasks: [...project.tasks.values()]
        .filter((task) => task.ms > 0 || (project.key === keepProjectKey && task.key === keepTaskKey))
        .map((task) => ({
          key: task.key,
          taskId: task.taskId,
          weekLocalTaskId: task.weekLocalTaskId,
          title: task.title,
          ms: task.ms,
          entryCount: task.entryIds.size,
        }))
        .sort((left, right) => right.ms - left.ms || left.key.localeCompare(right.key)),
    }))
    .sort((left, right) => right.ms - left.ms || left.key.localeCompare(right.key));
}

export function calculateTimeAnalytics(input: {
  entries: readonly AnalyticsSourceEntry[];
  previousEntries: readonly AnalyticsSourceEntry[];
  dateFrom: string;
  dateTo: string;
  comparison: ComparisonRange;
  timeZone: string;
  now: Date;
  granularity: AnalyticsGranularity;
}): TimeAnalytics {
  const current = aggregate(input.entries, input.dateFrom, input.dateTo, input.timeZone, input.now, input.granularity);
  const previous = aggregate(
    input.previousEntries,
    input.comparison.dateFrom,
    input.comparison.dateTo,
    input.timeZone,
    input.now,
    'day'
  );
  const calendarDays = current.calendarDays;
  const averageMs = calendarDays > 0 ? current.totalMs / calendarDays : 0;
  const previousAverage = previous.calendarDays > 0 ? previous.totalMs / previous.calendarDays : 0;

  return {
    granularity: input.granularity,
    period: {
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      calendarDays,
      start: current.periodStart.toISOString(),
      end: current.periodEnd.toISOString(),
    },
    comparisonPeriod: {
      dateFrom: input.comparison.dateFrom,
      dateTo: input.comparison.dateTo,
      calendarDays: previous.calendarDays,
      lengthsDiffer: input.comparison.lengthsDiffer,
    },
    totals: {
      totalMs: current.totalMs,
      completedMs: current.completedMs,
      activeMs: current.activeMs,
      entryCount: current.entryCount,
      daysWithTime: current.daysWithTime,
      calendarDays,
    },
    comparison: {
      total: metric(current.totalMs, previous.totalMs),
      averageMs: metric(averageMs, previousAverage),
      entryCount: metric(current.entryCount, previous.entryCount),
      daysWithTime: metric(current.daysWithTime, previous.daysWithTime),
      previousEmpty: previous.totalMs <= 0,
    },
    areas: toAreas(current.areas, previous.areas, current.totalMs, calendarDays, current.activeTimer?.areaKey ?? null),
    buckets: current.buckets,
    projects: toProjects(
      current.projects,
      current.totalMs,
      current.activeTimer?.projectKey ?? null,
      current.activeTimer?.taskKey ?? null
    ),
    activeTimer: current.activeTimer,
  };
}

/** Adds elapsed time since `serverNow` for the same running timer. Does not invent time outside the period. */
export function provisionalExtraMs(input: {
  active: { entryId: string } | null;
  currentEntryId: string | null;
  serverNowMs: number;
  clientNowMs: number;
  periodStartMs: number;
  periodEndMs: number;
}): number {
  if (!input.active || input.active.entryId !== input.currentEntryId) return 0;
  if (!Number.isFinite(input.serverNowMs) || !Number.isFinite(input.clientNowMs)) return 0;
  const from = Math.max(input.serverNowMs, input.periodStartMs);
  const to = Math.min(input.clientNowMs, input.periodEndMs);
  if (!(to > from)) return 0;
  return to - from;
}

export function applyProvisionalExtra(report: TimeAnalytics, extraMs: number): TimeAnalytics {
  if (!(extraMs > 0) || !report.activeTimer || !Number.isFinite(extraMs)) return report;
  const active = report.activeTimer;
  const totalMs = report.totals.totalMs + extraMs;
  const areas = report.areas.map((area) => ({ ...area }));
  let area = areas.find((item) => (item.lifeAreaId ?? 'none') === active.areaKey);
  if (!area) {
    area = {
      lifeAreaId: active.lifeAreaId,
      key: null,
      color: null,
      icon: null,
      title: '',
      titleOverridden: false,
      archived: false,
      ms: 0,
      previousMs: 0,
      deltaMs: 0,
      percent: null,
      share: null,
      entryCount: 0,
      averagePerDayMs: 0,
    };
    areas.push(area);
  }
  area.ms += extraMs;

  const calendarDays = report.totals.calendarDays;
  for (const item of areas) {
    item.deltaMs = item.ms - item.previousMs;
    item.percent = changePercent(item.ms, item.previousMs);
    item.share = shareOf(item.ms, totalMs);
    item.averagePerDayMs = calendarDays > 0 ? item.ms / calendarDays : 0;
  }
  areas.sort((left, right) => right.ms - left.ms || right.previousMs - left.previousMs);

  const buckets = report.buckets.map((bucket) => ({
    ...bucket,
    areas: bucket.areas.map((segment) => ({ ...segment })),
  }));
  const bucket = buckets.find((item) => item.key === active.bucketKey);
  if (bucket) {
    bucket.totalMs += extraMs;
    const segment = bucket.areas.find((item) => (item.lifeAreaId ?? 'none') === active.areaKey);
    if (segment) segment.ms += extraMs;
    else bucket.areas.push({ lifeAreaId: active.lifeAreaId, key: null, color: area.color, ms: extraMs });
  }

  const projects = report.projects.map((project) => ({
    ...project,
    tasks: project.tasks.map((task) => ({ ...task })),
  }));
  let project = projects.find((item) => item.key === active.projectKey);
  if (!project) {
    project = {
      key: active.projectKey,
      projectId: null,
      title: '',
      folderTitle: null,
      ms: 0,
      share: null,
      entryCount: 0,
      tasks: [],
    };
    projects.push(project);
  }
  project.ms += extraMs;
  let task = project.tasks.find((item) => item.key === active.taskKey);
  if (!task) {
    task = { key: active.taskKey, taskId: null, weekLocalTaskId: null, title: '', ms: 0, entryCount: 0 };
    project.tasks.push(task);
  }
  task.ms += extraMs;
  for (const item of projects) item.share = shareOf(item.ms, totalMs);
  projects.sort((left, right) => right.ms - left.ms || left.key.localeCompare(right.key));

  const daysWithTime = report.totals.daysWithTime + (active.dayAlreadyCounted ? 0 : 1);
  const averageMs = calendarDays > 0 ? totalMs / calendarDays : 0;

  return {
    ...report,
    totals: {
      ...report.totals,
      totalMs,
      activeMs: report.totals.activeMs + extraMs,
      daysWithTime,
    },
    comparison: {
      ...report.comparison,
      total: metric(totalMs, report.comparison.total.previous),
      averageMs: metric(averageMs, report.comparison.averageMs.previous),
      daysWithTime: metric(daysWithTime, report.comparison.daysWithTime.previous),
      previousEmpty: report.comparison.previousEmpty,
    },
    areas,
    buckets,
    projects,
    activeTimer: { ...active, overlapMs: active.overlapMs + extraMs, dayAlreadyCounted: true },
  };
}

export function analyticsIsBalanced(report: TimeAnalytics): boolean {
  const areaMs = report.areas.reduce((sum, area) => sum + area.ms, 0);
  const bucketMs = report.buckets.reduce((sum, bucket) => sum + bucket.totalMs, 0);
  const bucketAreaMs = report.buckets.reduce(
    (sum, bucket) => sum + bucket.areas.reduce((inner, area) => inner + area.ms, 0),
    0
  );
  const projectMs = report.projects.reduce((sum, project) => sum + project.ms, 0);
  const taskMs = report.projects.reduce(
    (sum, project) => sum + project.tasks.reduce((inner, task) => inner + task.ms, 0),
    0
  );
  const total = report.totals.totalMs;
  return (
    areaMs === total &&
    bucketMs === total &&
    bucketAreaMs === total &&
    projectMs === total &&
    taskMs === total &&
    report.totals.completedMs + report.totals.activeMs === total &&
    [areaMs, bucketMs, projectMs, taskMs, total].every((value) => Number.isFinite(value) && value >= 0)
  );
}

export function emptyComparison(dateFrom: string, dateTo: string): ComparisonRange {
  const calendarDays = calendarDaysBetween(dateFrom, dateTo) + 1;
  return { dateFrom, dateTo, calendarDays, currentCalendarDays: calendarDays, lengthsDiffer: false };
}
