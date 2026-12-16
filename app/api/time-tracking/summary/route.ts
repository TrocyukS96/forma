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
      lifeAreaIds: url.searchParams.get('lifeAreaIds'),
      projectIds: url.searchParams.get('projectIds'),
      taskId: url.searchParams.get('taskId'),
      search: url.searchParams.get('search'),
      source: url.searchParams.get('source'),
      limit: '1',
    });
    return Response.json({ summary: result.summary, serverNow: result.serverNow });
  } catch (error) {
    return timeTrackingError(error, 'Failed to summarize time entries');
  }
}
