import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const auth = vi.hoisted(() => ({ userId: null as string | null }));
const service = vi.hoisted(() => ({
  getActiveTimeEntry: vi.fn(),
  startTimeEntry: vi.fn(),
}));

vi.mock('@/shared/lib/db', () => ({ prisma: {} }));
vi.mock('@/shared/lib/time-tracking/time-entry-service', () => ({
  getActiveTimeEntry: service.getActiveTimeEntry,
  startTimeEntry: service.startTimeEntry,
}));
vi.mock('./http', () => ({
  requireTimeTrackingUser: async () => auth.userId,
  unauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
  timeTrackingError: (error: unknown, fallback: string) =>
    NextResponse.json({ error: error instanceof Error ? error.message : fallback }, { status: 400 }),
}));

const { GET } = await import('./active/route');
const { POST } = await import('./start/route');

describe('time tracking routes', () => {
  beforeEach(() => {
    auth.userId = null;
    service.getActiveTimeEntry.mockReset();
    service.startTimeEntry.mockReset();
  });

  it('does not call the service for an anonymous request', async () => {
    const response = await GET();
    expect(response.status).toBe(401);
    expect(service.getActiveTimeEntry).not.toHaveBeenCalled();
  });

  it('uses the session user and forwards the raw body, including forbidden clock fields', async () => {
    auth.userId = 'user-a';
    service.startTimeEntry.mockResolvedValue({ id: 'entry-1' });
    const response = await POST(
      new Request('http://localhost/api/time-tracking/start', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Созвон',
          timeZone: 'UTC',
          userId: 'user-b',
          startedAt: '2020-01-01T00:00:00.000Z',
        }),
      })
    );
    expect(response.status).toBe(201);
    expect(service.startTimeEntry).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({ userId: 'user-b', startedAt: '2020-01-01T00:00:00.000Z', title: 'Созвон' })
    );
  });
});
