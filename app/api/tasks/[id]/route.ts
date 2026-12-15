import type { Task } from '@/entities/task/model/types';
import { plannerError, requirePlannerUser } from '@/shared/lib/planner/planner-http';
import { deleteTask, updateTask } from '@/shared/lib/planner/planner-service';
import { NextResponse } from 'next/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await requirePlannerUser();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const body = (await request.json()) as Partial<Task> & { timeZone?: unknown };
  const timeZone = typeof body.timeZone === 'string' ? body.timeZone : undefined;
  delete body.timeZone;

  try {
    const task = await updateTask(userId, id, body, { timeZone });
    return NextResponse.json({ task });
  } catch (error) {
    return plannerError(error, 'Failed to update task');
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const userId = await requirePlannerUser();
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const timeZone = new URL(_request.url).searchParams.get('timeZone') ?? undefined;

  try {
    await deleteTask(userId, id, { timeZone });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return plannerError(error, 'Failed to delete task');
  }
}
