import { deleteLifeAreaGoal, updateLifeAreaGoal } from '@/shared/lib/time-tracking/life-area-goal-service';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../../http';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const { id } = await context.params;
    const goal = await updateLifeAreaGoal(userId, id, await request.json());
    return Response.json({ goal, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to update the weekly goal');
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const { id } = await context.params;
    await deleteLifeAreaGoal(userId, id);
    return Response.json({ deleted: true, serverNow: new Date().toISOString() });
  } catch (error) {
    return timeTrackingError(error, 'Failed to delete the weekly goal');
  }
}
