import { createLifeAreaGoal, listLifeAreaGoals } from '@/shared/lib/time-tracking/life-area-goal-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

export async function GET(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const goals = await listLifeAreaGoals(userId, new URL(request.url).searchParams.get('timeZone'));
    return Response.json(goals);
  } catch (error) {
    return timeTrackingError(error, 'Failed to load weekly goals');
  }
}

export async function POST(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const goal = await createLifeAreaGoal(userId, await request.json());
    return NextResponse.json({ goal, serverNow: new Date().toISOString() }, { status: 201 });
  } catch (error) {
    return timeTrackingError(error, 'Failed to create the weekly goal');
  }
}
