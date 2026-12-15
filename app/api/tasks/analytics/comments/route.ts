import { listPlanningComments } from '@/shared/lib/planner/planning-analytics-service';
import { plannerError, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  try {
    const page = await listPlanningComments(userId, {
      dateFrom: url.searchParams.get('dateFrom'),
      dateTo: url.searchParams.get('dateTo'),
      timeZone: url.searchParams.get('timeZone'),
      search: url.searchParams.get('search'),
      reasons: url.searchParams.get('reasons'),
      cursor: url.searchParams.get('cursor'),
      limit: url.searchParams.get('limit'),
    });
    return NextResponse.json(page);
  } catch (error) {
    return plannerError(error, 'Failed to load planning notes');
  }
}
