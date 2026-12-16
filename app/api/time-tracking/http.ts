import { auth } from '@/shared/lib/auth/auth';
import {
  isTimeTrackingRuleError,
  timeTrackingStatus,
  type TimeEntryView,
} from '@/shared/lib/time-tracking/time-tracking-error';
import { NextResponse } from 'next/server';

export async function requireTimeTrackingUser(): Promise<string | null> {
  const session = await auth();
  const userId = session?.user?.id;
  return typeof userId === 'string' && userId ? userId : null;
}

export function timeTrackingError(error: unknown, fallback: string) {
  if (isTimeTrackingRuleError(error)) {
    const body: { error: string; code: string; active?: TimeEntryView | null; conflicts?: TimeEntryView[]; serverNow: string } = {
      error: error.code,
      code: error.code,
      serverNow: new Date().toISOString(),
    };
    if (error.active) body.active = error.active;
    if (error.conflicts?.length) body.conflicts = error.conflicts;
    return NextResponse.json(body, { status: timeTrackingStatus(error.code) });
  }

  console.error(error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
