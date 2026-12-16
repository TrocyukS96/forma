import { describe, expect, it } from 'vitest';
import {
  assertLinkCombination,
  assertNoClientClock,
  hashTimeTrackingPayload,
  parseDescription,
  parseIdempotencyKey,
  parseTimeZone,
  parseTitle,
} from '@/shared/lib/time-tracking/time-entry-rules';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

describe('time entry rules', () => {
  it('requires a trimmed activity title of at most 200 characters', () => {
    expect(parseTitle('  Созвон  ')).toBe('Созвон');
    expect(() => parseTitle('   ')).toThrowError(new TimeTrackingRuleError('TITLE_REQUIRED'));
    expect(() => parseTitle('x'.repeat(201))).toThrowError(new TimeTrackingRuleError('TITLE_TOO_LONG'));
  });

  it('rejects a client-supplied start or end instant', () => {
    expect(() => assertNoClientClock({ title: 'Run', startedAt: '2026-01-01T00:00:00.000Z' })).toThrowError(
      new TimeTrackingRuleError('CLIENT_TIME_FORBIDDEN')
    );
    expect(() => assertNoClientClock({ endedAt: '2026-01-01T01:00:00.000Z' })).toThrowError(
      new TimeTrackingRuleError('CLIENT_TIME_FORBIDDEN')
    );
    expect(() => assertNoClientClock({ userId: 'other-user' })).toThrowError(
      new TimeTrackingRuleError('CLIENT_TIME_FORBIDDEN')
    );
    expect(() => assertNoClientClock({ title: 'Run' })).not.toThrow();
  });

  it('rejects an unknown time zone and keeps a valid one', () => {
    expect(parseTimeZone(' Pacific/Auckland ')).toBe('Pacific/Auckland');
    expect(() => parseTimeZone('Not/AZone')).toThrowError(new TimeTrackingRuleError('INVALID_TIME_ZONE'));
    expect(() => parseTimeZone(3)).toThrowError(new TimeTrackingRuleError('INVALID_TIME_ZONE'));
  });

  it('rejects a global task linked to a different project or to a local task', () => {
    expect(
      assertLinkCombination({
        taskId: 'task',
        weekLocalTaskId: null,
        projectId: null,
        taskProjectId: 'project',
      })
    ).toEqual({ projectId: 'project' });
    expect(() =>
      assertLinkCombination({
        taskId: 'task',
        weekLocalTaskId: null,
        projectId: 'other',
        taskProjectId: 'project',
      })
    ).toThrowError(new TimeTrackingRuleError('CONFLICTING_PROJECT'));
    expect(() =>
      assertLinkCombination({
        taskId: 'task',
        weekLocalTaskId: 'local',
        projectId: null,
        taskProjectId: null,
      })
    ).toThrowError(new TimeTrackingRuleError('CONFLICTING_LINKS'));
    expect(
      assertLinkCombination({ taskId: null, weekLocalTaskId: null, projectId: null })
    ).toEqual({ projectId: null });
  });

  it('treats the same idempotency payload as identical and a different payload as different', () => {
    const left = hashTimeTrackingPayload('start', { title: 'Run', lifeAreaId: null });
    const right = hashTimeTrackingPayload('start', { lifeAreaId: null, title: 'Run' });
    const changed = hashTimeTrackingPayload('start', { title: 'Walk', lifeAreaId: null });
    expect(left).toBe(right);
    expect(left).not.toBe(changed);
    expect(parseIdempotencyKey('request-1')).toBe('request-1');
    expect(parseDescription(undefined)).toBe('');
  });
});
