import { listTimeEntries } from '@/shared/lib/time-tracking/time-entry-service';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

export async function GET(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  const url = new URL(request.url);
  try {
    const result = await listTimeEntries(userId, {
      date: url.searchParams.get('date'),
      dateFrom: url.searchParams.get('dateFrom'),
      dateTo: url.searchParams.get('dateTo'),
      timeZone: url.searchParams.get('timeZone'),
      limit: url.searchParams.get('limit'),
      cursor: url.searchParams.get('cursor'),
    });
    return Response.json(result);
  } catch (error) {
    return timeTrackingError(error, 'Failed to load time entries');
  }
}
