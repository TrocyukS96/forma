import { auth } from '@/shared/lib/auth/auth';
import {
  deleteFinanceTransaction,
  updateFinanceTransaction,
} from '@/shared/lib/finance/finance-service';
import type { FinanceTransactionInput } from '@/entities/finance/model/types';
import { jsonError } from '../../route-helpers';
import { NextResponse } from 'next/server';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const body = (await request.json()) as FinanceTransactionInput;

  try {
    const result = await updateFinanceTransaction(session.user.id, id, body);
    return NextResponse.json({ transaction: result.value, books: result.books });
  } catch (error) {
    return jsonError(error, 'Failed to update transaction');
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const result = await deleteFinanceTransaction(session.user.id, id);
    return NextResponse.json({ ok: true, books: result.books });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete transaction';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
