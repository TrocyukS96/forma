'use client';

import type { AnalyticsProject } from '@/shared/lib/time-tracking/analytics';
import { formatAnalyticsDuration, formatShare } from '@/shared/lib/time-tracking/duration-format';
import { cn } from '@/shared/lib/utils';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

export function AnalyticsProjects({
  projects,
  locale,
  projectName,
  taskName,
  folderLabel,
  expandLabel,
  collapseLabel,
  entryLabel,
}: {
  projects: AnalyticsProject[];
  locale: string;
  projectName: (project: AnalyticsProject) => string;
  taskName: (title: string) => string;
  folderLabel: (folder: string) => string;
  expandLabel: (name: string) => string;
  collapseLabel: (name: string) => string;
  entryLabel: (count: number) => string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const ranked = projects.filter((project) => project.ms > 0);

  return (
    <ul className="divide-y divide-border">
      {ranked.map((project) => {
        const name = projectName(project);
        const expanded = open === project.key;
        return (
          <li key={project.key} className="py-2">
            <button
              type="button"
              className="flex w-full items-center gap-3 text-left"
              aria-expanded={expanded}
              aria-label={expanded ? collapseLabel(name) : expandLabel(name)}
              onClick={() => setOpen(expanded ? null : project.key)}
            >
              <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{name}</span>
                {project.folderTitle ? <span className="block truncate text-xs text-muted-foreground">{folderLabel(project.folderTitle)}</span> : null}
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm tabular-nums">{formatAnalyticsDuration(project.ms, locale)}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">
                  {formatShare(project.share, locale)} · {entryLabel(project.entryCount)}
                </span>
              </span>
            </button>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(0, Math.min(100, project.share ?? 0))}%` }} />
            </div>
            {expanded ? (
              <ul className="mt-2 space-y-1 pl-7">
                {project.tasks.filter((task) => task.ms > 0).map((task) => (
                  <li key={task.key} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate text-muted-foreground">{taskName(task.title)}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatAnalyticsDuration(task.ms, locale)} · {entryLabel(task.entryCount)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
