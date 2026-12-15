import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({
  getDailyReviewById: vi.fn(),
  updateDailyReviewNotesById: vi.fn(),
}));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));
vi.mock('@/shared/lib/planner/planner-http', () => ({
  requirePlannerUser: async () => auth.userId,
  readJsonObject: async (request: Request) => request.json(),
  plannerError: (error: unknown, fallback: string) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: unknown }).status : null;
    if (error instanceof Error && typeof status === 'number') return NextResponse.json({ error: error.message }, { status });
    return NextResponse.json({ error: fallback }, { status: 500 });
  },
}));
vi.mock('@/shared/lib/planner/daily-review-service', () => service);

const { GET, PATCH } = await import('./route');

describe('daily review by id', () => {
  beforeEach(() => {
    auth.userId = null;
    service.getDailyReviewById.mockReset();
    service.updateDailyReviewNotesById.mockReset();
  });

  it('rejects an anonymous read and an anonymous update', async () => {
    const params = Promise.resolve({ reviewId: 'review-1' });
    expect((await GET(new Request('http://localhost/api/daily-reviews/review-1'), { params })).status).toBe(401);
    expect((await PATCH(new Request('http://localhost/api/daily-reviews/review-1', {
      method: 'PATCH',
      body: JSON.stringify({ comment: 'note' }),
    }), { params })).status).toBe(401);
    expect(service.getDailyReviewById).not.toHaveBeenCalled();
    expect(service.updateDailyReviewNotesById).not.toHaveBeenCalled();
  });

  it('does not reveal another user review', async () => {
    auth.userId = 'user-b';
    service.getDailyReviewById.mockRejectedValue(new PlannerHttpError('Review not found', 404));
    const response = await GET(new Request('http://localhost/api/daily-reviews/review-1'), {
      params: Promise.resolve({ reviewId: 'review-1' }),
    });
    expect(response.status).toBe(404);
    expect(service.getDailyReviewById).toHaveBeenCalledWith('user-b', 'review-1', { timeZone: undefined });
  });
});
