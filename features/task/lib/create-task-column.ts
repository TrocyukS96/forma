import {
  createNextWeekColumnRequest,
  createTaskColumnRequest,
  listTaskColumnsRequest,
} from '@/entities/task-column/api/task-column-client';
import type { TaskColumn } from '@/entities/task-column/model/types';
import { isPlannerApiEnabled } from '@/entities/planner/lib/resolve-planner-api';
import { browserTimeZone, calendarDateOfInstant } from '@/shared/lib/planner/calendar-date';
import {
  computeNextWeekRange,
  findOverlappingWeek,
  formatWeekTitleFromCalendar,
} from '@/shared/lib/planner/week-column-range';
import type { AppStore } from '@/shared/store/store-config';

let weekCreateTail: Promise<void> = Promise.resolve();

function enqueueWeekCreate<T>(action: () => Promise<T>): Promise<T> {
  const run = weekCreateTail.then(action, action);
  weekCreateTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function publishColumn(getState: () => AppStore, saved: TaskColumn): Promise<TaskColumn> {
  try {
    const listed = await listTaskColumnsRequest();
    getState().replaceTaskColumns(listed, 'active');
  } catch {
    getState().addTaskColumn(saved.title, saved.kind, saved.dateFrom, saved.dateTo, saved);
  }

  if (!getState().taskColumns.some((column) => column.id === saved.id)) {
    getState().addTaskColumn(saved.title, saved.kind, saved.dateFrom, saved.dateTo, saved);
  }

  return getState().taskColumns.find((column) => column.id === saved.id) ?? saved;
}

export function createWeekColumn(
  getState: () => AppStore,
  input?: { dateFrom?: string; dateTo?: string; now?: Date; timeZone?: string }
): Promise<TaskColumn> {
  return enqueueWeekCreate(() => createWeekColumnNow(getState, input));
}

async function createWeekColumnNow(
  getState: () => AppStore,
  input?: { dateFrom?: string; dateTo?: string; now?: Date; timeZone?: string }
): Promise<TaskColumn> {
  const timeZone = input?.timeZone?.trim() || browserTimeZone();
  const now = input?.now ?? new Date();
  const hasCustomRange = Boolean(input?.dateFrom || input?.dateTo);

  if (!hasCustomRange && isPlannerApiEnabled()) {
    const today = calendarDateOfInstant(now, timeZone);
    if (!today) throw new Error('INVALID_RANGE');
    const saved = await createNextWeekColumnRequest({ timeZone, today });
    return publishColumn(getState, saved);
  }

  const columns = getState().taskColumns;
  const range =
    input?.dateFrom && input?.dateTo
      ? { dateFrom: new Date(input.dateFrom), dateTo: new Date(input.dateTo) }
      : computeNextWeekRange(columns, { now, timeZone });

  if (
    !input?.dateFrom !== !input?.dateTo ||
    Number.isNaN(range.dateFrom.getTime()) ||
    Number.isNaN(range.dateTo.getTime()) ||
    range.dateFrom > range.dateTo
  ) {
    throw new Error('INVALID_RANGE');
  }
  if (findOverlappingWeek(columns, range.dateFrom, range.dateTo, undefined, timeZone)) {
    throw new Error('WEEK_RANGE_OVERLAP');
  }

  const fromIso = calendarDateOfInstant(range.dateFrom, timeZone);
  const toIso = calendarDateOfInstant(range.dateTo, timeZone);
  if (!fromIso || !toIso) throw new Error('INVALID_RANGE');
  const dateFrom = input?.dateFrom ?? range.dateFrom.toISOString();
  const dateTo = input?.dateTo ?? range.dateTo.toISOString();
  const title = formatWeekTitleFromCalendar(fromIso, toIso);

  if (!isPlannerApiEnabled()) {
    const created = getState().addTaskColumn(title, 'week', dateFrom, dateTo);
    if (!created) throw new Error('Failed to create column');
    return created;
  }

  const saved = await createTaskColumnRequest({ title, kind: 'week', dateFrom, dateTo });
  return publishColumn(getState, saved);
}

export async function createCustomColumn(getState: () => AppStore, title: string): Promise<TaskColumn> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('Column title is required');

  if (!isPlannerApiEnabled()) {
    const created = getState().addTaskColumn(trimmed, 'custom');
    if (!created) throw new Error('Failed to create column');
    return created;
  }

  const saved = await createTaskColumnRequest({ title: trimmed, kind: 'custom' });
  return publishColumn(getState, saved);
}
