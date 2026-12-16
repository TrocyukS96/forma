'use client';

import { useServerPlannerOptions } from '@/features/time-tracking/model/use-server-planner-options';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { isLifeAreaKey } from '@/shared/lib/time-tracking/life-areas';
import { Input } from '@/shared/ui/input';
import { cn } from '@/shared/lib/utils';
import { useTranslations } from 'next-intl';

export interface TimeEntryDraft {
  title: string;
  lifeAreaId: string;
  projectId: string;
  taskId: string;
}

export function lifeAreaName(
  area: { key: string; title?: string; titleOverridden?: boolean; isSystem?: boolean },
  t: (key: string) => string
): string {
  const custom = area.titleOverridden === true || (area.isSystem === false && Boolean(area.title?.trim()));
  if (!custom && isLifeAreaKey(area.key)) return t(`lifeAreas.${area.key}`);
  if (area.title?.trim()) return area.title.trim();
  if (isLifeAreaKey(area.key)) return t(`lifeAreas.${area.key}`);
  return area.key;
}

export const timeFieldClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function TimeEntryFields({
  value,
  onChange,
  lifeAreas,
  idPrefix,
}: {
  value: TimeEntryDraft;
  onChange: (value: TimeEntryDraft) => void;
  lifeAreas: LifeAreaView[];
  idPrefix: string;
}) {
  const t = useTranslations('timeTracker');
  const planner = useServerPlannerOptions(true);
  const projects = planner.projects;
  const folders = planner.folders;
  const tasks = planner.tasks;
  const visibleTasks = value.projectId
    ? tasks.filter((task) => task.projectId === value.projectId)
    : tasks;
  const looseProjects = projects.filter((project) => !project.folderId);

  const setProject = (projectId: string) => {
    const task = tasks.find((item) => item.id === value.taskId);
    onChange({
      ...value,
      projectId,
      taskId: task && task.projectId === projectId ? value.taskId : '',
    });
  };

  const setTask = (taskId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    onChange({
      ...value,
      taskId,
      projectId: task?.projectId ?? value.projectId,
      title: value.title.trim() ? value.title : task?.title ?? '',
    });
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-title`} className="text-xs font-medium text-muted-foreground">
          {t('activity')}
        </label>
        <Input
          id={`${idPrefix}-title`}
          value={value.title}
          maxLength={200}
          placeholder={t('activityPlaceholder')}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t('lifeArea')}</p>
        <div className="flex flex-wrap gap-1.5">
          {lifeAreas.map((area) => {
            const selected = value.lifeAreaId === area.id;
            return (
              <button
                key={area.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange({ ...value, lifeAreaId: area.id })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs',
                  selected ? 'border-transparent text-white' : 'border-border text-foreground'
                )}
                style={selected ? { backgroundColor: area.color } : undefined}
              >
                <span className="size-2 rounded-full" style={{ backgroundColor: area.color }} />
                {lifeAreaName(area, t as (key: string) => string)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
          {t('project')}
          <select
            className={timeFieldClass}
            value={value.projectId}
            aria-label={t('project')}
            onChange={(event) => setProject(event.target.value)}
          >
            <option value="">{t('noProject')}</option>
            {looseProjects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
            {folders.map((folder) => {
              const grouped = projects.filter((project) => project.folderId === folder.id);
              if (grouped.length === 0) return null;
              return (
                <optgroup key={folder.id} label={folder.title}>
                  {grouped.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </label>

        <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
          {t('task')}
          <select
            className={timeFieldClass}
            value={value.taskId}
            aria-label={t('task')}
            onChange={(event) => setTask(event.target.value)}
          >
            <option value="">{t('noTask')}</option>
            {visibleTasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
