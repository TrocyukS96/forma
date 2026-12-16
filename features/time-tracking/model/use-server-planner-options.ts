'use client';

import type { Project, ProjectFolder } from '@/entities/project/model/types';
import type { Task } from '@/entities/task/model/types';
import type { PlannerData } from '@/shared/lib/planner/planner-merge';
import { useEffect, useState } from 'react';

export interface ServerPlannerOptions {
  projects: Project[];
  folders: ProjectFolder[];
  tasks: Task[];
  ready: boolean;
}

const empty: ServerPlannerOptions = { projects: [], folders: [], tasks: [], ready: false };

/**
 * Projects and tasks offered by the tracker come from the signed-in user's server planner.
 * Local guest rows stored in the browser are intentionally not included.
 */
export function useServerPlannerOptions(enabled: boolean): ServerPlannerOptions {
  const [options, setOptions] = useState<ServerPlannerOptions>(empty);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetch('/api/planner', { headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { planner?: PlannerData };
      })
      .then((body) => {
        if (cancelled) return;
        setOptions({
          projects: body?.planner?.projects ?? [],
          folders: body?.planner?.projectFolders ?? [],
          tasks: body?.planner?.tasks ?? [],
          ready: true,
        });
      })
      .catch(() => {
        if (!cancelled) setOptions({ projects: [], folders: [], tasks: [], ready: true });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return enabled ? options : empty;
}
