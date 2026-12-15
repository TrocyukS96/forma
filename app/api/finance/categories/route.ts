import { listFinanceCategories, createFinanceCategory } from '@/shared/lib/finance/finance-category-service';
import { isFinanceRuleError } from '@/shared/lib/finance/finance-error';
import type { TransactionType } from '@/entities/finance/model/types';
import { isUserId, jsonError, requireUserId } from '../route-helpers';
import { NextResponse } from 'next/server';

function categoryError(error: unknown, fallback: string) {
  if (isFinanceRuleError(error)) return jsonError(error, fallback);
  console.error(error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function GET(request: Request) {
  const userId = await requireUserId();
  if (!isUserId(userId)) return userId;

  const url = new URL(request.url);
  const typeParam = url.searchParams.get('type');
  const type: TransactionType | null = typeParam === 'income' || typeParam === 'expense' ? typeParam : null;
  if (typeParam && !type) {
    return NextResponse.json({ error: 'CATEGORY_TYPE_INVALID' }, { status: 400 });
  }

  try {
    const categories = await listFinanceCategories(userId, {
      type,
      includeArchived: url.searchParams.get('includeArchived') === 'true',
    });
    return NextResponse.json({ categories });
  } catch (error) {
    return categoryError(error, 'Failed to load categories');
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
    const category = await createFinanceCategory(userId, body);
    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    return categoryError(error, 'Failed to save category');
  }
}
