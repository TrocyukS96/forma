import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({ createNextWeekColumn: vi.fn() }));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));

vi.mock('@/shared/lib/planner/planner-http', () => ({
  requirePlannerUser: async () => auth.userId,
  plannerError: (_error: unknown, fallback: string) => NextResponse.json({ error: fallback }, { status: 500 }),
}));

vi.mock('@/shared/lib/planner/task-column-service', () => ({
  createNextWeekColumn: service.createNextWeekColumn,
  taskColumnErrorStatus: (error: unknown) => {
    if (error instanceof Error && error.message === 'WEEK_RANGE_OVERLAP') {
      return { status: 409, message: 'Week range overlaps with existing week' };
    }
    return null;
  },
}));

const { POST } = await import('./route');

describe('POST /api/task-columns/next-week', () => {
  beforeEach(() => {
    auth.userId = null;
    service.createNextWeekColumn.mockReset();
  });

  it('rejects an anonymous request', async () => {
    const response = await POST(new Request('http://localhost/api/task-columns/next-week', { method: 'POST' }));
    expect(response.status).toBe(401);
    expect(service.createNextWeekColumn).not.toHaveBeenCalled();
  });

  it('asks the server to choose the week for the signed-in user', async () => {
    auth.userId = 'user-a';
    service.createNextWeekColumn.mockResolvedValue({ id: 'week-1', title: '07.12–13.12.2026' });
    const response = await POST(
      new Request('http://localhost/api/task-columns/next-week', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timeZone: 'America/New_York',
          today: '2026-12-08',
          dateFrom: '2026-12-14T00:00:00.000Z',
          dateTo: '2026-12-20T00:00:00.000Z',
        }),
      })
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ column: { id: 'week-1', title: '07.12–13.12.2026' } });
    expect(service.createNextWeekColumn).toHaveBeenCalledWith('user-a', {
      timeZone: 'America/New_York',
      today: '2026-12-08',
    });
  });

  it('returns a conflict when the week cannot be saved', async () => {
    auth.userId = 'user-a';
    service.createNextWeekColumn.mockRejectedValue(new Error('WEEK_RANGE_OVERLAP'));
    const response = await POST(
      new Request('http://localhost/api/task-columns/next-week', {
        method: 'POST',
        body: JSON.stringify({ timeZone: 'UTC', today: '2026-12-08' }),
      })
    );
    expect(response.status).toBe(409);
  });

  it('returns an error when saving fails', async () => {
    auth.userId = 'user-a';
    service.createNextWeekColumn.mockRejectedValue(new Error('disk'));
    const response = await POST(new Request('http://localhost/api/task-columns/next-week', { method: 'POST', body: '{}' }));
    expect(response.status).toBe(500);
  });
});
