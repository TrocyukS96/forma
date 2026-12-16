import { describe, expect, it } from 'vitest';
import {
  elapsedMs,
  emptyTimeTrackingSnapshot,
  reduceTimeTracking,
  type TrackedEntryRef,
} from '@/shared/lib/time-tracking/time-tracking-state';

function entry(id: string, startedAt = '2026-05-02T10:00:00.000Z'): TrackedEntryRef {
  return {
    id,
    title: id,
    startedAt,
    endedAt: null,
    projectTitleSnapshot: '',
    taskTitleSnapshot: '',
    lifeAreaId: null,
    lifeAreaKey: 'OTHER',
    lifeAreaColor: '#9299A4',
    taskId: null,
    weekLocalTaskId: null,
    projectId: null,
  };
}

describe('time tracking client state', () => {
  it('restores the active entry from the server clock', () => {
    let state = reduceTimeTracking(emptyTimeTrackingSnapshot, { type: 'replace-user', userId: 'user-a' });
    state = reduceTimeTracking(state, { type: 'fetch-started' });
    const generation = state.generation;
    state = reduceTimeTracking(state, {
      type: 'fetch-finished',
      generation,
      entry: entry('timer-1'),
      serverNowMs: Date.parse('2026-05-02T10:05:00.000Z'),
      monotonicMs: 100,
    });
    expect(state.entry?.id).toBe('timer-1');
    expect(state.userId).toBe('user-a');
  });

  it('ignores a late response after a newer sync', () => {
    let state = reduceTimeTracking(emptyTimeTrackingSnapshot, { type: 'fetch-started' });
    const first = state.generation;
    state = reduceTimeTracking(state, { type: 'fetch-started' });
    const second = state.generation;
    state = reduceTimeTracking(state, {
      type: 'fetch-finished',
      generation: second,
      entry: entry('fresh'),
      serverNowMs: 2_000,
      monotonicMs: 20,
    });
    state = reduceTimeTracking(state, {
      type: 'fetch-finished',
      generation: first,
      entry: entry('stale'),
      serverNowMs: 1_000,
      monotonicMs: 10,
    });
    expect(state.entry?.id).toBe('fresh');
  });

  it('keeps the same entry when the section changes and clears it after stop', () => {
    let state = reduceTimeTracking(emptyTimeTrackingSnapshot, {
      type: 'commit',
      entry: entry('timer-1'),
      serverNowMs: 5_000,
      monotonicMs: 50,
    });
    state = reduceTimeTracking(state, { type: 'navigate' });
    expect(state.entry?.id).toBe('timer-1');
    state = reduceTimeTracking(state, {
      type: 'commit',
      entry: null,
      serverNowMs: 9_000,
      monotonicMs: 90,
    });
    expect(state.entry).toBeNull();
  });

  it('clears the previous user on sign-out and on account switch', () => {
    let state = reduceTimeTracking(emptyTimeTrackingSnapshot, {
      type: 'commit',
      entry: entry('timer-1'),
      serverNowMs: 5_000,
      monotonicMs: 50,
    });
    state = reduceTimeTracking(state, { type: 'replace-user', userId: 'user-a' });
    state = reduceTimeTracking(state, {
      type: 'commit',
      entry: entry('timer-a'),
      serverNowMs: 6_000,
      monotonicMs: 60,
    });
    const switched = reduceTimeTracking(state, { type: 'replace-user', userId: 'user-b' });
    expect(switched.entry).toBeNull();
    expect(switched.userId).toBe('user-b');
    const signedOut = reduceTimeTracking(switched, { type: 'replace-user', userId: null });
    expect(signedOut.entry).toBeNull();
    expect(signedOut.userId).toBeNull();
    const late = reduceTimeTracking(signedOut, {
      type: 'fetch-finished',
      generation: state.generation,
      entry: entry('timer-a'),
      serverNowMs: 6_000,
      monotonicMs: 60,
    });
    expect(late.entry).toBeNull();
  });

  it('advances elapsed time from the server offset instead of adding one second at a time', () => {
    const elapsed = elapsedMs({
      startedAtMs: 1_000,
      serverNowMs: 11_000,
      monotonicOriginMs: 50,
      monotonicNowMs: 5_050,
    });
    expect(elapsed).toBe(15_000);
    expect(elapsed).not.toBe(11_000 - 1_000 + 1_000);
  });
});
