import { archiveFinanceTag } from '@/shared/lib/finance/finance-tag-service';
import { isFinanceRuleError } from '@/shared/lib/finance/finance-error';
import { isUserId, jsonError, requireUserId } from '../../../route-helpers';
import { NextResponse } from 'next/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function tagError(error: unknown, fallback: string) {
  if (isFinanceRuleError(error)) return jsonError(error, fallback);
  console.error(error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function POST(_request: Request, context: RouteContext) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;
  const { id } = await context.params;

  try {
    const tag = await archiveFinanceTag(userId, id);
    return NextResponse.json({ tag });
  } catch (error) {
    return tagError(error, 'Failed to archive tag');
  }
}
