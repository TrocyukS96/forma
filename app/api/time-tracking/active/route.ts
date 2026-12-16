import { getActiveTimeEntry } from '@/shared/lib/time-tracking/time-entry-service';
import { timeTrackingError, requireTimeTrackingUser, unauthorized } from '../http';

export async function GET() {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const result = await getActiveTimeEntry(userId);
    return Response.json(result);
  } catch (error) {
    return timeTrackingError(error, 'Failed to load the timer');
  }
}
