import { PlannerApiError } from '@/entities/planner/api/planner-client';
import { browserTimeZone } from '@/shared/lib/planner/calendar-date';
import type { PlanningAnalyticsReport, PlanningCommentsPage } from '@/shared/lib/planner/planning-analytics-rules';

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new PlannerApiError(payload.error ?? 'Request failed', response.status);
  return payload;
}

export async function getPlanningAnalyticsRequest(params: URLSearchParams, signal?: AbortSignal): Promise<PlanningAnalyticsReport> {
  if (!params.get('timeZone')) params.set('timeZone', browserTimeZone());
  const response = await fetch(`/api/tasks/analytics?${params.toString()}`, { signal });
  return parseResponse<PlanningAnalyticsReport>(response);
}

export async function getPlanningCommentsRequest(params: URLSearchParams, signal?: AbortSignal): Promise<PlanningCommentsPage> {
  if (!params.get('timeZone')) params.set('timeZone', browserTimeZone());
  const response = await fetch(`/api/tasks/analytics/comments?${params.toString()}`, { signal });
  return parseResponse<PlanningCommentsPage>(response);
}
