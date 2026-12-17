'use client';

import { usePlannerDay } from '@/features/planner/hooks/use-planner-day';
import { useEffect, useRef } from 'react';
import { isAuthenticatedUser } from '@/entities/user';
import { useAccess } from '@/features/access';
import { importPlannerRequest } from '@/entities/planner/api/planner-client';
import {
  collectPlannerTasks,
  cursorFromPlanner,
  EMPTY_PLANNER_SYNC_CURSOR,
  mergePlannerSyncResult,
  preparePlannerSync,
} from '@/shared/lib/planner/planner-merge';
import {
  detachForeignProjectFolders,
  normalizeFolderId,
  preserveChangedFolderMembership,
} from '@/shared/lib/planner/project-folder-rules';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { useStore } from '@/shared/store/store-config';

interface UsePlannerSyncOptions {
  initialPlanner?: Parameters<typeof preparePlannerSync>[0];
}

export function usePlannerSync({ initialPlanner = null }: UsePlannerSyncOptions = {}) {
  const day = usePlannerDay();
  const hydrated = useStoreHydrated();
  const { profile } = useAccess();
  const isAuthenticated = isAuthenticatedUser(profile);
  const userId = isAuthenticated ? profile.id : null;
  const syncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!hydrated || !userId) return;
    const syncKey = `${userId}:${day}`;
    if (syncedFor.current === syncKey) return;

    const state = useStore.getState();
    const isolated = detachForeignProjectFolders({
      ownerId: state.projectFolderOwnerId,
      userId,
      folders: state.projectFolders ?? [],
      projects: state.projects ?? [],
    });
    if (isolated.changed) {
      useStore.setState({
        projectFolders: isolated.folders,
        projects: isolated.projects,
        projectFolderOwnerId: isolated.ownerId,
      });
    } else if (state.projectFolderOwnerId !== userId) {
      useStore.setState({ projectFolderOwnerId: userId });
    }

    const currentState = useStore.getState();
    const prepared = preparePlannerSync(
      syncedFor.current ? null : initialPlanner,
      {
        goals: currentState.goals ?? [],
        tasks: currentState.tasks ?? [],
        projects: currentState.projects ?? [],
        projectFolders: currentState.projectFolders ?? [],
        projectNotes: currentState.projectNotes ?? {},
        taskColumns: currentState.taskColumns ?? [],
        goalsKanbanColumnOrder: currentState.goalsKanbanColumnOrder ?? [],
        tasksKanbanColumnOrder: currentState.tasksKanbanColumnOrder ?? [],
        outbox: currentState.plannerOutbox ?? [],
      },
      { ...EMPTY_PLANNER_SYNC_CURSOR, ...state.plannerSyncCursor }
    );

    if (!currentState.plannerSyncCursor?.ready) {
      currentState.setPlannerSyncCursor(prepared.cursor);
    }

    if (prepared.queued.length > 0) {
      state.appendPlannerOutbox(prepared.queued);
    }

    const outbox = useStore.getState().plannerOutbox ?? [];
    const snapshot = { ...prepared.snapshot, outbox };
    const maxSeq = outbox.reduce((max, item) => Math.max(max, item.seq), 0);
    const started = {
      goalIds: (state.goals ?? []).map((goal) => goal.id),
      taskIds: collectPlannerTasks(state).map((task) => task.id),
      projectIds: (currentState.projects ?? []).map((project) => project.id),
      columnIds: (currentState.taskColumns ?? []).map((column) => column.id),
      noteIds: Object.values(currentState.projectNotes ?? {})
        .flat()
        .map((note) => note.id),
      folderIds: (currentState.projectFolders ?? []).map((folder) => folder.id),
    };

    if (prepared.view) {
      useStore.getState().hydratePlanner(prepared.view);
    }

    const membershipAtStart = new Map(
      (useStore.getState().projects ?? []).map((project) => [project.id, normalizeFolderId(project.folderId)])
    );

    let cancelled = false;

    void importPlannerRequest(snapshot)
      .then((planner) => {
        if (cancelled) return;
        syncedFor.current = syncKey;
        const current = useStore.getState();
        const merged = mergePlannerSyncResult(
          planner,
          {
            goals: current.goals ?? [],
            tasks: current.tasks ?? [],
            projects: current.projects ?? [],
            projectFolders: current.projectFolders ?? [],
            projectNotes: current.projectNotes ?? {},
            taskColumns: current.taskColumns ?? [],
            goalsKanbanColumnOrder: current.goalsKanbanColumnOrder ?? [],
            tasksKanbanColumnOrder: current.tasksKanbanColumnOrder ?? [],
            outbox: (current.plannerOutbox ?? []).filter((item) => item.seq > maxSeq),
          },
          started,
          prepared.blocked,
          prepared.cursor
        );
        current.hydratePlanner({
          ...merged,
          projects: preserveChangedFolderMembership(
            merged.projects ?? [],
            current.projects ?? [],
            membershipAtStart
          ),
        });
        current.setPlannerSyncCursor(cursorFromPlanner(planner, merged));
        current.clearPlannerOutbox(maxSeq);
      })
      .catch(() => {
        if (cancelled) return;
        if (prepared.view) {
          useStore.getState().hydratePlanner(prepared.view);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [day, hydrated, initialPlanner, userId]);
}
