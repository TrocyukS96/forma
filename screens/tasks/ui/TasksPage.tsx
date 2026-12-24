'use client';

import { useStore } from '@/shared/store/store-config';
import { Button } from '@/shared/ui/button';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TasksByDayMode } from './TasksByDayMode';
import { TasksCalendarMode } from './TasksCalendarMode';
import { TasksListMode } from './TasksListMode';
import { TasksKanbanMode } from './TasksKanbanMode';
import { TasksSearch } from './TasksSearch';
import { TasksFilter } from './TasksFilter';
import { TaskVoiceButton } from '@/features/task/ui/TaskVoiceButton';
import {
  DEFAULT_TASK_LIST_FILTER,
  isTaskListFilterActive,
  useFilteredTasks,
  type TaskListFilter,
} from '@/features/task/hooks/use-filtered-tasks';
import { useTranslations } from 'next-intl';
import type { DisplayMode } from '@/shared/config/display-modes';
import { PageToolbar } from '@/shared/ui/page-toolbar';
import { DisplayModeTabs } from '@/shared/ui/display-mode-tabs';
import { TasksSectionTabs } from '@/features/task/ui/tasks-section-tabs';
import { useDisplayModeSettings, resolveDisplayMode } from '@/features/display-modes';

const TasksPage = () => {
  const { tasks, taskColumns, openTaskForm } = useStore();
  const { settings, getDefaultMode } = useDisplayModeSettings();
  const [displayMode, setDisplayMode] = useState<DisplayMode>(() => getDefaultMode('tasks'));
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<TaskListFilter>(DEFAULT_TASK_LIST_FILTER);
  const t = useTranslations('tasks');

  useEffect(() => {
    setDisplayMode((current) => resolveDisplayMode('tasks', current, settings));
  }, [settings]);

  const filteredTasks = useFilteredTasks(tasks, searchQuery, filter, taskColumns);
  const isFilterActive = isTaskListFilterActive(filter);

  const renderContent = () => {
    switch (displayMode) {
      case 'kanban':
        return (
          <TasksKanbanMode
            tasks={filteredTasks}
            onlyCurrentWeeks={filter.weeks === 'current'}
            onShowAllWeeks={() => setFilter((current) => ({ ...current, weeks: 'all' }))}
          />
        );
      case 'list':
        return <TasksListMode tasks={filteredTasks} />;
      case 'by-day':
        return <TasksByDayMode tasks={filteredTasks} />;
      case 'calendar':
        return <TasksCalendarMode tasks={filteredTasks} />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      <TasksSectionTabs />
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
          <div className="flex items-center gap-2">
            <TaskVoiceButton size="icon" />
            <Button onClick={() => openTaskForm()} size="lg" className="hidden sm:inline-flex">
              <Plus className="mr-2 h-5 w-5" />
              {t('newTask')}
            </Button>
          </div>
        </div>
        <Button onClick={() => openTaskForm()} size="lg" className="w-full sm:hidden">
          <Plus className="mr-2 h-5 w-5" />
          {t('newTask')}
        </Button>
      </div>

      <PageToolbar
        left={
          <>
            <TasksFilter
              filter={filter}
              onApply={setFilter}
              onReset={() => setFilter(DEFAULT_TASK_LIST_FILTER)}
              isActive={isFilterActive}
            />
            <TasksSearch value={searchQuery} onChange={setSearchQuery} />
          </>
        }
        right={
          <DisplayModeTabs
            section="tasks"
            value={displayMode}
            onChange={setDisplayMode}
          />
        }
      />

      {renderContent()}
    </div>
  );
};

export default TasksPage;
