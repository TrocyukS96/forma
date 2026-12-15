import { updateFinanceCategory } from '@/shared/lib/finance/finance-category-service';
import { isFinanceRuleError } from '@/shared/lib/finance/finance-error';
import { isUserId, jsonError, requireUserId } from '../../route-helpers';
import { NextResponse } from 'next/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function categoryError(error: unknown, fallback: string) {
  if (isFinanceRuleError(error)) return jsonError(error, fallback);
  console.error(error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
  }

  try {
    const category = await updateFinanceCategory(userId, id, body);
    return NextResponse.json({ category });
  } catch (error) {
    return categoryError(error, 'Failed to save category');
  }
}
