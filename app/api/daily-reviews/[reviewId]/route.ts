import { getDailyReviewById, updateDailyReviewNotesById } from '@/shared/lib/planner/daily-review-service';
import { plannerError, readJsonObject, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { NextResponse } from 'next/server';

function timeZoneOf(request: Request): string | undefined {
  return new URL(request.url).searchParams.get('timeZone') ?? undefined;
}

export async function GET(request: Request, context: { params: Promise<{ reviewId: string }> }) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { reviewId } = await context.params;
  try {
    const review = await getDailyReviewById(userId, reviewId, { timeZone: timeZoneOf(request) });
    return NextResponse.json(review);
  } catch (error) {
    return plannerError(error, 'Failed to load daily review');
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ reviewId: string }> }) {
  const userId = await requirePlannerUser();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { reviewId } = await context.params;
  try {
    const body = await readJsonObject(request);
    const review = await updateDailyReviewNotesById(
      userId,
      reviewId,
      { comment: body.comment, reasons: body.reasons },
      { timeZone: typeof body.timeZone === 'string' ? body.timeZone : timeZoneOf(request) }
    );
    return NextResponse.json(review);
  } catch (error) {
    return plannerError(error, 'Failed to save daily review');
  }
}
