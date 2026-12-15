import { plannerError, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { createNextWeekColumn, taskColumnErrorStatus } from '@/shared/lib/planner/task-column-service';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const userId = await requirePlannerUser();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { timeZone?: unknown; today?: unknown } = {};
  try {
    const parsed = (await request.json()) as { timeZone?: unknown; today?: unknown };
    if (parsed && typeof parsed === 'object') body = parsed;
  } catch {
    body = {};
  }

  try {
    const column = await createNextWeekColumn(userId, {
      timeZone: typeof body.timeZone === 'string' ? body.timeZone : undefined,
      today: typeof body.today === 'string' ? body.today : undefined,
    });
    return NextResponse.json({ column }, { status: 201 });
  } catch (error) {
    const known = taskColumnErrorStatus(error);
    if (known) return NextResponse.json({ error: known.message }, { status: known.status });
    return plannerError(error, 'Failed to create week column');
  }
}
