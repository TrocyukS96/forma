import type { AnalyticsGranularity, AnalyticsPreset } from '@/shared/lib/time-tracking/analytics-period';
import type { TimeAnalyticsResponse } from '@/shared/lib/time-tracking/analytics';
import type { LifeAreaGoalList, LifeAreaGoalView } from '@/shared/lib/time-tracking/life-area-goal-progress';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import type { DailyTimeSummary } from '@/shared/lib/time-tracking/time-entry-stats';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';

export interface TimeTrackingResult {
  entry: TimeEntryView;
  serverNow: string;
}

export interface ActiveTimerResult {
  entry: TimeEntryView | null;
  serverNow: string;
}

export interface TimeEntryListResult {
  entries: TimeEntryView[];
  summary: DailyTimeSummary;
  serverNow: string;
  nextCursor: string | null;
}

export interface StartTimerBody {
  title: string;
  description?: string;
  projectId?: string | null;
  taskId?: string | null;
  weekLocalTaskId?: string | null;
  lifeAreaId?: string | null;
  timeZone: string;
  idempotencyKey?: string;
  expectedActiveId?: string;
}

export class TimeTrackingClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly active: TimeEntryView | null;
  readonly conflicts: TimeEntryView[];
  readonly serverNow: string | null;

  constructor(
    status: number,
    code: string,
    active: TimeEntryView | null = null,
    serverNow: string | null = null,
    conflicts: TimeEntryView[] = []
  ) {
    super(code);
    this.name = 'TimeTrackingClientError';
    this.status = status;
    this.code = code;
    this.active = active;
    this.serverNow = serverNow;
    this.conflicts = conflicts;
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body = (await response.json()) as unknown;
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new TimeTrackingClientError(0, 'NETWORK', null, null);
  }

  const body = await readJson(response);
  if (!response.ok) {
    const code = typeof body.code === 'string' ? body.code : typeof body.error === 'string' ? body.error : 'REQUEST_FAILED';
    const active = body.active && typeof body.active === 'object' ? (body.active as TimeEntryView) : null;
    const conflicts = Array.isArray(body.conflicts) ? (body.conflicts as TimeEntryView[]) : [];
    const serverNow = typeof body.serverNow === 'string' ? body.serverNow : null;
    throw new TimeTrackingClientError(response.status, code, active, serverNow, conflicts);
  }

  return body as T;
}

export function createIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function fetchActiveTimer(): Promise<ActiveTimerResult> {
  return request<ActiveTimerResult>('/api/time-tracking/active');
}

export function fetchLifeAreas(): Promise<{ lifeAreas: LifeAreaView[]; serverNow: string }> {
  return request('/api/time-tracking/life-areas');
}

export function fetchTimeEntries(params: {
  date: string;
  timeZone: string;
  cursor?: string | null;
  limit?: number;
}): Promise<TimeEntryListResult> {
  const query = new URLSearchParams({ date: params.date, timeZone: params.timeZone });
  if (params.cursor) query.set('cursor', params.cursor);
  if (params.limit) query.set('limit', String(params.limit));
  return request(`/api/time-tracking/entries?${query.toString()}`);
}

export interface HistoryParams {
  dateFrom: string;
  dateTo: string;
  timeZone: string;
  lifeAreaIds?: string[];
  projectIds?: string[];
  taskId?: string;
  search?: string;
  source?: '' | 'TIMER' | 'MANUAL';
  cursor?: string | null;
  limit?: number;
}

export function fetchTimeHistory(params: HistoryParams): Promise<TimeEntryListResult> {
  const query = new URLSearchParams({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    timeZone: params.timeZone,
  });
  if (params.lifeAreaIds?.length) query.set('lifeAreaIds', params.lifeAreaIds.join(','));
  if (params.projectIds?.length) query.set('projectIds', params.projectIds.join(','));
  if (params.taskId) query.set('taskId', params.taskId);
  if (params.search) query.set('search', params.search);
  if (params.source) query.set('source', params.source);
  if (params.cursor) query.set('cursor', params.cursor);
  if (params.limit) query.set('limit', String(params.limit));
  return request(`/api/time-tracking/entries?${query.toString()}`);
}

export interface ManualEntryBody {
  title: string;
  description?: string;
  lifeAreaId: string;
  projectId?: string | null;
  taskId?: string | null;
  weekLocalTaskId?: string | null;
  timeZone: string;
  startedAt: string;
  endedAt: string;
  idempotencyKey?: string;
}

export function createManualEntry(body: ManualEntryBody): Promise<TimeTrackingResult> {
  return request('/api/time-tracking/entries', { method: 'POST', body: JSON.stringify(body) });
}

export function updateManualEntry(id: string, body: ManualEntryBody): Promise<TimeTrackingResult> {
  return request(`/api/time-tracking/entries/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteTimeEntry(id: string, idempotencyKey: string): Promise<{ deleted: true; serverNow: string }> {
  return request(`/api/time-tracking/entries/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ idempotencyKey }),
  });
}

export function fetchAllLifeAreas(): Promise<{ lifeAreas: LifeAreaView[]; serverNow: string }> {
  return request('/api/time-tracking/life-areas?includeArchived=true');
}

export function createLifeArea(body: { title: string; color: string; icon: string }): Promise<{ lifeArea: LifeAreaView; serverNow: string }> {
  return request('/api/time-tracking/life-areas', { method: 'POST', body: JSON.stringify(body) });
}

export function updateLifeArea(
  id: string,
  body: { title?: string; color?: string; icon?: string }
): Promise<{ lifeArea: LifeAreaView; serverNow: string }> {
  return request(`/api/time-tracking/life-areas/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function archiveLifeArea(id: string): Promise<{ lifeArea: LifeAreaView; serverNow: string }> {
  return request(`/api/time-tracking/life-areas/${id}/archive`, { method: 'POST' });
}

export function restoreLifeArea(id: string): Promise<{ lifeArea: LifeAreaView; serverNow: string }> {
  return request(`/api/time-tracking/life-areas/${id}/restore`, { method: 'POST' });
}

export function startTimer(body: StartTimerBody): Promise<TimeTrackingResult> {
  return request('/api/time-tracking/start', { method: 'POST', body: JSON.stringify(body) });
}

export function stopTimer(id: string, idempotencyKey: string): Promise<TimeTrackingResult> {
  return request(`/api/time-tracking/${id}/stop`, {
    method: 'POST',
    body: JSON.stringify({ idempotencyKey }),
  });
}

export function switchTimer(body: StartTimerBody & { expectedActiveId: string }): Promise<TimeTrackingResult> {
  return request('/api/time-tracking/switch', { method: 'POST', body: JSON.stringify(body) });
}

export function fetchTimeAnalytics(params: {
  preset: AnalyticsPreset;
  timeZone: string;
  granularity?: AnalyticsGranularity | 'auto';
  dateFrom?: string;
  dateTo?: string;
}): Promise<TimeAnalyticsResponse> {
  const query = new URLSearchParams({ preset: params.preset, timeZone: params.timeZone });
  if (params.granularity) query.set('granularity', params.granularity);
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  return request(`/api/time-tracking/analytics?${query.toString()}`);
}

export interface LifeAreaGoalBody {
  lifeAreaId?: string;
  minSeconds: number | null;
  maxSeconds: number | null;
  isActive?: boolean;
}

export function fetchLifeAreaGoals(timeZone: string): Promise<LifeAreaGoalList> {
  return request(`/api/time-tracking/goals?timeZone=${encodeURIComponent(timeZone)}`);
}

export function createLifeAreaGoal(body: LifeAreaGoalBody & { lifeAreaId: string }): Promise<{ goal: LifeAreaGoalView; serverNow: string }> {
  return request('/api/time-tracking/goals', { method: 'POST', body: JSON.stringify(body) });
}

export function updateLifeAreaGoal(id: string, body: LifeAreaGoalBody): Promise<{ goal: LifeAreaGoalView; serverNow: string }> {
  return request(`/api/time-tracking/goals/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteLifeAreaGoal(id: string): Promise<{ deleted: true; serverNow: string }> {
  return request(`/api/time-tracking/goals/${id}`, { method: 'DELETE' });
}

export function resumeTimer(
  id: string,
  body: { timeZone: string; idempotencyKey: string; lifeAreaId?: string | null }
): Promise<TimeTrackingResult> {
  return request(`/api/time-tracking/${id}/resume`, { method: 'POST', body: JSON.stringify(body) });
}
