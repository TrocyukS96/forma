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
  readonly serverNow: string | null;

  constructor(status: number, code: string, active: TimeEntryView | null = null, serverNow: string | null = null) {
    super(code);
    this.name = 'TimeTrackingClientError';
    this.status = status;
    this.code = code;
    this.active = active;
    this.serverNow = serverNow;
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
    const serverNow = typeof body.serverNow === 'string' ? body.serverNow : null;
    throw new TimeTrackingClientError(response.status, code, active, serverNow);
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

export function resumeTimer(
  id: string,
  body: { timeZone: string; idempotencyKey: string; lifeAreaId?: string | null }
): Promise<TimeTrackingResult> {
  return request(`/api/time-tracking/${id}/resume`, { method: 'POST', body: JSON.stringify(body) });
}
