import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({ getWeekDailyReviews: vi.fn() }));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));
vi.mock('@/shared/lib/planner/planner-http', () => ({
  requirePlannerUser: async () => auth.userId,
  plannerError: (error: unknown, fallback: string) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: unknown }).status : null;
    if (error instanceof Error && typeof status === 'number') return NextResponse.json({ error: error.message }, { status });
    return NextResponse.json({ error: fallback }, { status: 500 });
  },
}));
vi.mock('@/shared/lib/planner/daily-review-service', () => ({
  getWeekDailyReviews: service.getWeekDailyReviews,
}));

const { GET } = await import('./route');

describe('GET /api/task-columns/:id/daily-reviews', () => {
  beforeEach(() => {
    auth.userId = null;
    service.getWeekDailyReviews.mockReset();
  });

  it('rejects an anonymous request', async () => {
    const response = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews'), {
      params: Promise.resolve({ id: 'week-1' }),
    });
    expect(response.status).toBe(401);
    expect(service.getWeekDailyReviews).not.toHaveBeenCalled();
  });

  it('returns the signed-in user week and forwards the timezone', async () => {
    auth.userId = 'user-a';
    service.getWeekDailyReviews.mockResolvedValue({ days: [], week: { plannedCount: 0 } });
    const response = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews?timeZone=Asia%2FTokyo'), {
      params: Promise.resolve({ id: 'week-1' }),
    });
    expect(response.status).toBe(200);
    expect(service.getWeekDailyReviews).toHaveBeenCalledWith('user-a', 'week-1', { timeZone: 'Asia/Tokyo' });
  });

  it('does not leak a missing week as a server error', async () => {
    auth.userId = 'user-b';
    service.getWeekDailyReviews.mockRejectedValue(new PlannerHttpError('Week not found', 404));
    const response = await GET(new Request('http://localhost/api/task-columns/week-1/daily-reviews'), {
      params: Promise.resolve({ id: 'week-1' }),
    });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'Week not found' });
  });
});
