import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({ getPlanningAnalytics: vi.fn() }));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));
vi.mock('@/shared/lib/planner/planner-http', () => ({
  requirePlannerUser: async () => auth.userId,
  plannerError: (error: unknown, fallback: string) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status?: unknown }).status : null;
    if (error instanceof Error && typeof status === 'number') return NextResponse.json({ error: error.message }, { status });
    return NextResponse.json({ error: fallback }, { status: 500 });
  },
}));
vi.mock('@/shared/lib/planner/planning-analytics-service', () => ({
  getPlanningAnalytics: service.getPlanningAnalytics,
}));

const { GET } = await import('./route');

describe('GET /api/tasks/analytics', () => {
  beforeEach(() => {
    auth.userId = null;
    service.getPlanningAnalytics.mockReset();
  });

  it('rejects an anonymous request', async () => {
    const response = await GET(new Request('http://localhost/api/tasks/analytics'));
    expect(response.status).toBe(401);
    expect(service.getPlanningAnalytics).not.toHaveBeenCalled();
  });

  it('uses the session user and forwards the period', async () => {
    auth.userId = 'user-a';
    service.getPlanningAnalytics.mockResolvedValue({ summary: { plannedCount: 0 } });
    const response = await GET(new Request('http://localhost/api/tasks/analytics?preset=30d&timeZone=Asia%2FTokyo'));
    expect(response.status).toBe(200);
    expect(service.getPlanningAnalytics).toHaveBeenCalledWith('user-a', {
      preset: '30d',
      dateFrom: null,
      dateTo: null,
      timeZone: 'Asia/Tokyo',
    });
  });

  it('rejects an invalid timezone without exposing a database error', async () => {
    auth.userId = 'user-a';
    service.getPlanningAnalytics.mockRejectedValue(new PlannerHttpError('INVALID_TIME_ZONE', 400));
    const response = await GET(new Request('http://localhost/api/tasks/analytics?timeZone=Not%2FA%20Zone'));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'INVALID_TIME_ZONE' });
  });
});
