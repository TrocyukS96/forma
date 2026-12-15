import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({
  getDailyReview: vi.fn(),
  updateDailyReviewNotes: vi.fn(),
}));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));
vi.mock('@/shared/lib/planner/planner-http', () => ({
  requirePlannerUser: async () => auth.userId,
  readJsonObject: async (request: Request) => {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('INVALID_INPUT');
    }
    return body as Record<string, unknown>;
  },
  plannerError: (error: unknown, fallback: string) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: unknown }).status : null;
    if (error instanceof Error && typeof status === 'number') return NextResponse.json({ error: error.message }, { status });
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return NextResponse.json({ error: fallback }, { status: 500 });
    }
    return NextResponse.json({ error: fallback }, { status: 500 });
  },
}));
vi.mock('@/shared/lib/planner/daily-review-service', () => service);

const { GET, PATCH } = await import('./route');
const params = Promise.resolve({ id: 'week-1', date: '2026-12-07' });

describe('daily review detail routes', () => {
  beforeEach(() => {
    auth.userId = null;
    service.getDailyReview.mockReset();
    service.updateDailyReviewNotes.mockReset();
  });

  it('rejects anonymous reads and writes', async () => {
    const read = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-12-07'), { params });
    const write = await PATCH(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-12-07', {
      method: 'PATCH',
      body: JSON.stringify({ comment: 'note' }),
    }), { params });
    expect(read.status).toBe(401);
    expect(write.status).toBe(401);
    expect(service.getDailyReview).not.toHaveBeenCalled();
    expect(service.updateDailyReviewNotes).not.toHaveBeenCalled();
  });

  it('passes only the comment and reasons to the service', async () => {
    auth.userId = 'user-a';
    service.updateDailyReviewNotes.mockResolvedValue({ comment: 'note', completionPercentage: 40 });
    const response = await PATCH(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-12-07', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        comment: 'note',
        reasons: ['OVERPLANNING', 'OVERPLANNING'],
        plannedCount: 100,
        completedCount: 100,
        completionPercentage: 100,
        closedAt: '2000-01-01T00:00:00.000Z',
        userId: 'user-b',
      }),
    }), { params });

    expect(response.status).toBe(200);
    expect(service.updateDailyReviewNotes).toHaveBeenCalledWith(
      'user-a',
      'week-1',
      '2026-12-07',
      { comment: 'note', reasons: ['OVERPLANNING', 'OVERPLANNING'] },
      { timeZone: undefined }
    );
  });

  it('rejects a date outside the week and an invalid comment without exposing storage errors', async () => {
    auth.userId = 'user-a';
    service.getDailyReview.mockRejectedValue(new PlannerHttpError('DATE_OUTSIDE_WEEK', 400));
    service.updateDailyReviewNotes.mockRejectedValue(new PlannerHttpError('COMMENT_TOO_LONG', 400));

    const read = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-01-01'), { params: Promise.resolve({ id: 'week-1', date: '2026-01-01' }) });
    const write = await PATCH(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-12-07', {
      method: 'PATCH',
      body: JSON.stringify({ comment: 'too long' }),
    }), { params });

    expect(read.status).toBe(400);
    expect(write.status).toBe(400);
    await expect(read.json()).resolves.toEqual({ error: 'DATE_OUTSIDE_WEEK' });
    await expect(write.json()).resolves.toEqual({ error: 'COMMENT_TOO_LONG' });
  });

  it('hides unexpected storage failures', async () => {
    auth.userId = 'user-a';
    service.getDailyReview.mockRejectedValue(Object.assign(new Error('secret sql'), { code: 'P2021' }));
    const response = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews/2026-12-07'), { params });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Failed to load daily review' });
  });
});
