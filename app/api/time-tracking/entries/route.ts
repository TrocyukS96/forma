import { createManualTimeEntry, listTimeEntries } from '@/shared/lib/time-tracking/time-entry-service';
import { NextResponse } from 'next/server';
import { requireTimeTrackingUser, timeTrackingError, unauthorized } from '../http';

function historyQuery(url: URL) {
  return {
    date: url.searchParams.get('date'),
    dateFrom: url.searchParams.get('dateFrom'),
    dateTo: url.searchParams.get('dateTo'),
    timeZone: url.searchParams.get('timeZone'),
    limit: url.searchParams.get('limit'),
    cursor: url.searchParams.get('cursor'),
    lifeAreaIds: url.searchParams.get('lifeAreaIds'),
    projectIds: url.searchParams.get('projectIds'),
    taskId: url.searchParams.get('taskId'),
    search: url.searchParams.get('search'),
    source: url.searchParams.get('source'),
  };
}

export async function GET(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const result = await listTimeEntries(userId, historyQuery(new URL(request.url)));
    return Response.json(result);
  } catch (error) {
    return timeTrackingError(error, 'Failed to load time entries');
  }
}

export async function POST(request: Request) {
  const userId = await requireTimeTrackingUser();
  if (!userId) return unauthorized();

  try {
    const body = (await request.json()) as unknown;
    const entry = await createManualTimeEntry(userId, body);
    return NextResponse.json({ entry, serverNow: new Date().toISOString() }, { status: 201 });
  } catch (error) {
    return timeTrackingError(error, 'Failed to save the time entry');
  }
}
