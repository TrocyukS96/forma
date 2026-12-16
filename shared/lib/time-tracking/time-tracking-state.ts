export interface TrackedEntryRef {
  id: string;
  title: string;
  startedAt: string;
  endedAt: string | null;
  projectTitleSnapshot: string;
  taskTitleSnapshot: string;
  lifeAreaId: string | null;
  lifeAreaKey: string | null;
  lifeAreaColor: string | null;
  taskId: string | null;
  weekLocalTaskId: string | null;
  projectId: string | null;
}

export interface TimeTrackingSnapshot {
  userId: string | null;
  generation: number;
  entry: TrackedEntryRef | null;
  serverNowMs: number | null;
  monotonicOriginMs: number | null;
}

export type TimeTrackingAction =
  | { type: 'fetch-started' }
  | {
      type: 'fetch-finished';
      generation: number;
      entry: TrackedEntryRef | null;
      serverNowMs: number;
      monotonicMs: number;
    }
  | {
      type: 'commit';
      entry: TrackedEntryRef | null;
      serverNowMs: number;
      monotonicMs: number;
    }
  | { type: 'replace-user'; userId: string | null }
  | { type: 'navigate' };

export const emptyTimeTrackingSnapshot: TimeTrackingSnapshot = {
  userId: null,
  generation: 0,
  entry: null,
  serverNowMs: null,
  monotonicOriginMs: null,
};

export function reduceTimeTracking(
  state: TimeTrackingSnapshot,
  action: TimeTrackingAction
): TimeTrackingSnapshot {
  switch (action.type) {
    case 'navigate':
      return state;
    case 'replace-user':
      if (action.userId === state.userId) return state;
      return {
        userId: action.userId,
        generation: state.generation + 1,
        entry: null,
        serverNowMs: null,
        monotonicOriginMs: null,
      };
    case 'fetch-started':
      return { ...state, generation: state.generation + 1 };
    case 'fetch-finished':
      if (action.generation !== state.generation) return state;
      return {
        ...state,
        entry: action.entry,
        serverNowMs: action.serverNowMs,
        monotonicOriginMs: action.monotonicMs,
      };
    case 'commit':
      return {
        ...state,
        generation: state.generation + 1,
        entry: action.entry,
        serverNowMs: action.serverNowMs,
        monotonicOriginMs: action.monotonicMs,
      };
    default:
      return state;
  }
}

export function elapsedMs(input: {
  startedAtMs: number;
  serverNowMs: number;
  monotonicOriginMs: number;
  monotonicNowMs: number;
}): number {
  const estimatedNow = input.serverNowMs + (input.monotonicNowMs - input.monotonicOriginMs);
  return Math.max(0, estimatedNow - input.startedAtMs);
}
