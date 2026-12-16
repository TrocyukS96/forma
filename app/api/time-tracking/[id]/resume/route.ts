import { resumeTimeEntry } from '@/shared/lib/time-tracking/time-entry-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../../http';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
  }

  try {
    const entry = await resumeTimeEntry(userId, id, body);
    return NextResponse.json({ entry, serverNow: new Date().toISOString() }, { status: 201 });
  } catch (error) {
    return timeTrackingError(error, 'Failed to resume the timer');
  }
}
