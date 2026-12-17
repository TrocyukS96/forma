'use client';

import { TrackerSelect } from '@/features/time-tracking/ui/tracker-controls';

import { useServerPlannerOptions } from '@/features/time-tracking/model/use-server-planner-options';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { isLifeAreaKey } from '@/shared/lib/time-tracking/life-areas';
import { Input } from '@/shared/ui/input';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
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
  entry,
  localTaskTitle,
}: {
  value: TimeEntryDraft;
  onChange: (value: TimeEntryDraft) => void;
  lifeAreas: LifeAreaView[];
  idPrefix: string;
  entry?: TimeEntryView | null;
  localTaskTitle?: string;
}) {
  const t = useTranslations('timeTracker');
  const { projects, folders, tasks } = useServerPlannerOptions(true);
  const visibleTasks = value.projectId
    ? tasks.filter((task) => task.projectId === value.projectId)
    : tasks;
  const option = (row: { id: string; title: string }) => ({ value: row.id, label: row.title });
  const projectOptions = projects.filter((project) => !folders.some((folder) => folder.id === project.folderId)).map(option);
  const taskOptions = visibleTasks.map(option);
  if (entry?.projectId && !projects.some((project) => project.id === entry.projectId)) {
    projectOptions.unshift({ value: entry.projectId, label: entry.projectTitleSnapshot || entry.projectId });
  }
  if (entry?.taskId && !tasks.some((task) => task.id === entry.taskId)) {
    taskOptions.unshift({ value: entry.taskId, label: entry.taskTitleSnapshot || entry.taskId });
  }
  const areas = lifeAreas.map((area) => ({
    value: area.id,
    label: lifeAreaName(area, t) + (area.archivedAt ? ` · ${t('archived')}` : ''),
    color: area.color,
  }));
  if (entry?.lifeAreaId && !areas.some((area) => area.value === entry.lifeAreaId)) {
    areas.unshift({
      value: entry.lifeAreaId,
      label: lifeAreaName({ key: entry.lifeAreaKey ?? '', title: entry.lifeAreaTitle, titleOverridden: entry.lifeAreaTitleOverridden }, t),
      color: entry.lifeAreaColor ?? '#9299A4',
    });
  }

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
      title: task && (!value.title.trim() || value.title === tasks.find((item) => item.id === value.taskId)?.title) ? task.title : value.title,
    });
  };

  return (
    <div className="@container space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-title`} className="text-xs font-medium text-muted-foreground">
          {t('activity')}
        </label>
        <Input
          id={`${idPrefix}-title`}
          required
          value={value.title}
          maxLength={200}
          placeholder={t('activityPlaceholder')}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('lifeArea')}</p>
          <TrackerSelect label={t('lifeArea')} value={value.lifeAreaId || lifeAreas.find((area) => area.key === 'OTHER')?.id || ''}
            options={areas} onChange={(lifeAreaId) => onChange({ ...value, lifeAreaId })} />
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('project')}</p>
          <TrackerSelect label={t('project')} value={value.projectId} onChange={setProject}
            options={[{ value: '', label: t('noProject') }, ...projectOptions]}
            groups={folders.map((folder) => ({
              label: folder.title,
              items: projects.filter((project) => project.folderId === folder.id).map(option),
            }))} />
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('task')}</p>
          <TrackerSelect label={t('task')} value={value.taskId} onChange={setTask}
            options={[{ value: '', label: localTaskTitle || t('noTask') }, ...taskOptions]} />
        </div>
      </div>
    </div>
  );
}
