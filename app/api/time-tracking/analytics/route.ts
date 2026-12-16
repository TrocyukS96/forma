import { getTimeAnalytics } from '@/shared/lib/time-tracking/analytics-service';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

export async function GET(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  const url = new URL(request.url);
  try {
    const analytics = await getTimeAnalytics(userId, {
      preset: url.searchParams.get('preset'),
      dateFrom: url.searchParams.get('dateFrom'),
      dateTo: url.searchParams.get('dateTo'),
      timeZone: url.searchParams.get('timeZone'),
      granularity: url.searchParams.get('granularity'),
    });
    return Response.json(analytics);
  } catch (error) {
    return timeTrackingError(error, 'Failed to build time analytics');
  }
}
