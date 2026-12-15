import { plannerError, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { getWeekDailyReviews } from '@/shared/lib/planner/daily-review-service';
import { NextResponse } from 'next/server';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const timeZone = new URL(request.url).searchParams.get('timeZone') ?? undefined;

  try {
    const reviews = await getWeekDailyReviews(userId, id, { timeZone });
    return NextResponse.json(reviews);
  } catch (error) {
    return plannerError(error, 'Failed to load daily reviews');
  }
}
