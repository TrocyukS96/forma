import { getPlanningAnalytics } from '@/shared/lib/planner/planning-analytics-service';
import { plannerError, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  try {
    const report = await getPlanningAnalytics(userId, {
      preset: url.searchParams.get('preset'),
      dateFrom: url.searchParams.get('dateFrom'),
      dateTo: url.searchParams.get('dateTo'),
      timeZone: url.searchParams.get('timeZone'),
    });
    return NextResponse.json(report);
  } catch (error) {
    return plannerError(error, 'Failed to load planning analytics');
  }
}
