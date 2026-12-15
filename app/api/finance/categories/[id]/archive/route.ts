import { archiveFinanceCategory } from '@/shared/lib/finance/finance-category-service';
import { isFinanceRuleError } from '@/shared/lib/finance/finance-error';
import { isUserId, jsonError, requireUserId } from '../../../route-helpers';
import { NextResponse } from 'next/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;
  const { id } = await context.params;

  try {
    const category = await archiveFinanceCategory(userId, id);
    return NextResponse.json({ category });
  } catch (error) {
    if (isFinanceRuleError(error)) return jsonError(error, 'Failed to archive category');
    console.error(error);
    return NextResponse.json({ error: 'Failed to archive category' }, { status: 500 });
  }
}
