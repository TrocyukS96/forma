import { stopTimeEntry } from '@/shared/lib/time-tracking/time-entry-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../../http';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  const { id } = await context.params;
  let body: unknown = {};
  const text = await request.text();
  if (text.trim()) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
    }
  }

  try {
    const entry = await stopTimeEntry(userId, id, body);
    return NextResponse.json({ entry, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to stop the timer');
  }
}
