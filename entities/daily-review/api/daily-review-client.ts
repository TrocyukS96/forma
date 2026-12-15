import type { DailyReviewDetail, DailyReviewReasonCode, WeekDailyReviews } from '@/entities/daily-review/model/types';
import { PlannerApiError } from '@/entities/planner/api/planner-client';
import { browserTimeZone } from '@/shared/lib/planner/calendar-date';

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new PlannerApiError(payload.error ?? 'Request failed', response.status);
  }
  return payload;
}

export async function getDailyReviewsRequest(columnId: string, timeZone = browserTimeZone()): Promise<WeekDailyReviews> {
  const response = await fetch(`/api/task-columns/${columnId}/daily-reviews?timeZone=${encodeURIComponent(timeZone)}`);
  return parseResponse<WeekDailyReviews>(response);
}

export async function getDailyReviewRequest(
  columnId: string,
  date: string,
  timeZone = browserTimeZone()
): Promise<DailyReviewDetail> {
  const response = await fetch(
    `/api/task-columns/${columnId}/daily-reviews/${date}?timeZone=${encodeURIComponent(timeZone)}`
  );
  return parseResponse<DailyReviewDetail>(response);
}

export async function getDailyReviewByIdRequest(reviewId: string, timeZone = browserTimeZone()): Promise<DailyReviewDetail> {
  const response = await fetch(`/api/daily-reviews/${reviewId}?timeZone=${encodeURIComponent(timeZone)}`);
  return parseResponse<DailyReviewDetail>(response);
}

export async function updateDailyReviewByIdRequest(
  reviewId: string,
  input: { comment: string; reasons: DailyReviewReasonCode[] },
  timeZone = browserTimeZone()
): Promise<DailyReviewDetail> {
  const response = await fetch(`/api/daily-reviews/${reviewId}?timeZone=${encodeURIComponent(timeZone)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, timeZone }),
  });
  return parseResponse<DailyReviewDetail>(response);
}

export async function updateDailyReviewNotesRequest(
  columnId: string,
  date: string,
  input: { comment: string; reasons: DailyReviewReasonCode[] },
  timeZone = browserTimeZone()
): Promise<DailyReviewDetail> {
  const response = await fetch(
    `/api/task-columns/${columnId}/daily-reviews/${date}?timeZone=${encodeURIComponent(timeZone)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, timeZone }),
    }
  );
  return parseResponse<DailyReviewDetail>(response);
}
