import { deleteTimeEntry, updateTimeEntry } from '@/shared/lib/time-tracking/time-entry-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../../http';

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  return JSON.parse(text) as unknown;
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();
  const { id } = await context.params;

  try {
    const entry = await updateTimeEntry(userId, id, await readBody(request));
    return NextResponse.json({ entry, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to update the time entry');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();
  const { id } = await context.params;

  try {
    const result = await deleteTimeEntry(userId, id, await readBody(request));
    return NextResponse.json({ ...result, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to delete the time entry');
  }
}
