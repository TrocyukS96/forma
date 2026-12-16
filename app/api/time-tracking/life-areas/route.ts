import { createLifeArea, listLifeAreas } from '@/shared/lib/time-tracking/life-area-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

export async function GET(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  const includeArchived = new URL(request.url).searchParams.get('includeArchived') === 'true';
  try {
    const lifeAreas = await listLifeAreas(userId, { includeArchived });
    return Response.json({ lifeAreas, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to load life areas');
  }
}

export async function POST(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const lifeArea = await createLifeArea(userId, await request.json());
    return NextResponse.json({ lifeArea, serverNow: new Date().toISOString() }, { status: 201 });
  } catch (error) {
    return timeTrackingError(error, 'Failed to create the life area');
  }
}
