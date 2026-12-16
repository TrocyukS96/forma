import { startTimeEntry } from '@/shared/lib/time-tracking/time-entry-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

export async function POST(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
  }

  try {
    const entry = await startTimeEntry(userId, body);
    return NextResponse.json({ entry, serverNow: new Date().toISOString() }, { status: 201 });
  } catch (error) {
    return timeTrackingError(error, 'Failed to start the timer');
  }
}
