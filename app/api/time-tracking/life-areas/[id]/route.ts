import { updateLifeArea } from '@/shared/lib/time-tracking/life-area-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../../http';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();
  const { id } = await context.params;

  try {
    const lifeArea = await updateLifeArea(userId, id, await request.json());
    return NextResponse.json({ lifeArea, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to update the life area');
  }
}
