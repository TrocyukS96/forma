import { plannerError, readJsonObject, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { getDailyReview, updateDailyReviewNotes } from '@/shared/lib/planner/daily-review-service';
import { NextResponse } from 'next/server';

function timeZoneOf(request: Request): string | undefined {
  return new URL(request.url).searchParams.get('timeZone') ?? undefined;
}

export async function GET(request: Request, context: { params: Promise<{ id: string; date: string }> }) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id, date } = await context.params;

  try {
    const review = await getDailyReview(userId, id, date, { timeZone: timeZoneOf(request) });
    return NextResponse.json(review);
  } catch (error) {
    return plannerError(error, 'Failed to load daily review');
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string; date: string }> }) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id, date } = await context.params;

  try {
    const body = await readJsonObject(request);
    const review = await updateDailyReviewNotes(
      userId,
      id,
      date,
      { comment: body.comment, reasons: body.reasons },
      { timeZone: typeof body.timeZone === 'string' ? body.timeZone : timeZoneOf(request) }
    );
    return NextResponse.json(review);
  } catch (error) {
    return plannerError(error, 'Failed to save daily review');
  }
}
