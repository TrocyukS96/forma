import { createHash } from 'node:crypto';
import { requireTimeZone } from '@/shared/lib/planner/calendar-date';
import { TimeTrackingRuleError, type TimeTrackingErrorCode } from '@/shared/lib/time-tracking/time-tracking-error';

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 4000;

const FORBIDDEN_CLIENT_FIELDS = [
  'startedAt',
  'endedAt',
  'userId',
  'durationSeconds',
  'durationMs',
  'now',
  'serverNow',
  'status',
] as const;

const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_-]{8,80}$/;

export function assertNoClientClock(body: Record<string, unknown>): void {
  for (const field of FORBIDDEN_CLIENT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      throw new TimeTrackingRuleError('CLIENT_TIME_FORBIDDEN');
    }
  }
}

export function parseTitle(value: unknown): string {
  if (typeof value !== 'string') throw new TimeTrackingRuleError('TITLE_REQUIRED');
  const title = value.trim();
  if (!title) throw new TimeTrackingRuleError('TITLE_REQUIRED');
  if (title.length > TITLE_MAX) throw new TimeTrackingRuleError('TITLE_TOO_LONG');
  return title;
}

export function parseDescription(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string') throw new TimeTrackingRuleError('DESCRIPTION_INVALID');
  const description = value.trim();
  if (description.length > DESCRIPTION_MAX) throw new TimeTrackingRuleError('DESCRIPTION_TOO_LONG');
  return description;
}

export function parseTimeZone(value: unknown): string {
  if (typeof value !== 'string') throw new TimeTrackingRuleError('INVALID_TIME_ZONE');
  try {
    return requireTimeZone(value);
  } catch {
    throw new TimeTrackingRuleError('INVALID_TIME_ZONE');
  }
}

export function parseIdempotencyKey(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !IDEMPOTENCY_KEY.test(value.trim())) {
    throw new TimeTrackingRuleError('INVALID_IDEMPOTENCY_KEY');
  }
  return value.trim();
}

export function optionalRelationId(value: unknown, code: TimeTrackingErrorCode): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !value.trim()) throw new TimeTrackingRuleError(code);
  return value.trim();
}

export function assertLinkCombination(input: {
  taskId: string | null;
  weekLocalTaskId: string | null;
  projectId: string | null;
  taskProjectId?: string | null;
}): { projectId: string | null } {
  if (input.taskId && input.weekLocalTaskId) {
    throw new TimeTrackingRuleError('CONFLICTING_LINKS');
  }

  if (input.taskId) {
    const taskProjectId = input.taskProjectId ?? null;
    if (taskProjectId) {
      if (input.projectId && input.projectId !== taskProjectId) {
        throw new TimeTrackingRuleError('CONFLICTING_PROJECT');
      }
      return { projectId: taskProjectId };
    }
    if (input.projectId) throw new TimeTrackingRuleError('CONFLICTING_PROJECT');
    return { projectId: null };
  }

  if (input.weekLocalTaskId && input.projectId) {
    throw new TimeTrackingRuleError('CONFLICTING_PROJECT');
  }

  return { projectId: input.projectId };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left.localeCompare(right)
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashTimeTrackingPayload(operation: string, payload: Record<string, unknown>): string {
  return createHash('sha256').update(stableStringify({ operation, payload })).digest('hex');
}
