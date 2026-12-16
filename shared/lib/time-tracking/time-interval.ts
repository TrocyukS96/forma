import { resolveZonedDateTime } from '@/shared/lib/planner/calendar-date';
import { durationSecondsFrom } from '@/shared/lib/time-tracking/time-entry-stats';
import { parseTimeZone } from '@/shared/lib/time-tracking/time-entry-rules';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

const FUTURE_TOLERANCE_MS = 5_000;

export interface CompletedInterval {
  startedAt: Date;
  endedAt: Date;
}

function parseInstant(value: unknown): Date {
  if (typeof value !== 'string' || !value.trim()) throw new TimeTrackingRuleError('INVALID_INTERVAL');
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime()) || !Number.isFinite(instant.getTime())) {
    throw new TimeTrackingRuleError('INVALID_INTERVAL');
  }
  return instant;
}

function readChoice(value: unknown): 'earlier' | 'later' | null {
  if (value == null || value === '') return null;
  if (value === 'earlier' || value === 'later') return value;
  throw new TimeTrackingRuleError('AMBIGUOUS_LOCAL_TIME');
}

function readWhole(value: unknown, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new TimeTrackingRuleError('INVALID_INTERVAL');
  }
  return parsed;
}

export function instantFromWallClock(
  date: string,
  time: string,
  timeZone: string,
  choice: 'earlier' | 'later' | null
): Date {
  const resolved = resolveZonedDateTime(date, time, timeZone);
  if (resolved.status === 'invalid') throw new TimeTrackingRuleError('INVALID_INTERVAL');
  if (resolved.status === 'nonexistent') throw new TimeTrackingRuleError('NONEXISTENT_LOCAL_TIME');
  if (resolved.status === 'ambiguous') {
    if (!choice) throw new TimeTrackingRuleError('AMBIGUOUS_LOCAL_TIME');
    return choice === 'earlier' ? resolved.options[0] : resolved.options[resolved.options.length - 1];
  }
  return resolved.instant;
}

export function assertCompletedInterval(startedAt: Date, endedAt: Date, now: Date): CompletedInterval {
  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) {
    throw new TimeTrackingRuleError('INVALID_INTERVAL');
  }
  if (startedAt.getTime() >= endedAt.getTime()) throw new TimeTrackingRuleError('INVALID_INTERVAL');
  if (durationSecondsFrom(startedAt, endedAt) < 1) throw new TimeTrackingRuleError('INVALID_INTERVAL');
  if (endedAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw new TimeTrackingRuleError('ENDED_IN_FUTURE');
  }
  return { startedAt, endedAt };
}

/** Half-open ranges [start, end) overlap when each begins before the other ends. Touching endpoints do not overlap. */
export function rangesOverlap(startA: Date, endA: Date, startB: Date, endB: Date): boolean {
  return startA.getTime() < endB.getTime() && startB.getTime() < endA.getTime();
}

/**
 * Reads a completed interval. Absolute `startedAt`/`endedAt` win when both are present.
 * Otherwise the local wall clock (and optional duration) is resolved in `timeZone`.
 * `durationSeconds` from the client is never trusted.
 */
export function parseCompletedInterval(body: Record<string, unknown>, now: Date): CompletedInterval {
  const timeZone = parseTimeZone(body.timeZone);
  let startedAt: Date;
  let endedAt: Date;

  if (typeof body.startedAt === 'string' && typeof body.endedAt === 'string') {
    startedAt = parseInstant(body.startedAt);
    endedAt = parseInstant(body.endedAt);
  } else if (typeof body.startDate === 'string' && typeof body.startTime === 'string') {
    startedAt = instantFromWallClock(body.startDate, body.startTime, timeZone, readChoice(body.startChoice));
    const hasDuration = body.durationHours != null || body.durationMinutes != null;
    if (hasDuration) {
      const hours = readWhole(body.durationHours ?? 0, 0, 168);
      const minutes = readWhole(body.durationMinutes ?? 0, 0, 59);
      if (hours === 0 && minutes === 0) throw new TimeTrackingRuleError('INVALID_INTERVAL');
      endedAt = new Date(startedAt.getTime() + (hours * 60 + minutes) * 60_000);
    } else if (typeof body.endDate === 'string' && typeof body.endTime === 'string') {
      endedAt = instantFromWallClock(body.endDate, body.endTime, timeZone, readChoice(body.endChoice));
    } else {
      throw new TimeTrackingRuleError('INVALID_INTERVAL');
    }
  } else {
    throw new TimeTrackingRuleError('INVALID_INTERVAL');
  }

  return assertCompletedInterval(startedAt, endedAt, now);
}
