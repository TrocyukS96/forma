import { createFinanceTag, listFinanceTags } from '@/shared/lib/finance/finance-tag-service';
import { isFinanceRuleError } from '@/shared/lib/finance/finance-error';
import { isUserId, jsonError, requireUserId } from '../route-helpers';
import { NextResponse } from 'next/server';

function tagError(error: unknown, fallback: string) {
  if (isFinanceRuleError(error)) return jsonError(error, fallback);
  console.error(error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function GET(request: Request) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;

  const url = new URL(request.url);
  try {
    const tags = await listFinanceTags(userId, {
      includeArchived: url.searchParams.get('includeArchived') === 'true',
      search: url.searchParams.get('search'),
    });
    return NextResponse.json({ tags });
  } catch (error) {
    return tagError(error, 'Failed to load tags');
  }
}

export async function POST(request: Request) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
  }

  try {
    const tag = await createFinanceTag(userId, body);
    return NextResponse.json({ tag }, { status: 201 });
  } catch (error) {
    return tagError(error, 'Failed to save tag');
  }
}
