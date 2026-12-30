'use client';

import { Link, useRouter } from '@/i18n/routing';
import { ProjectStepsList } from '@/features/project/ui/project-steps-list';
import { tasksForProject } from '@/shared/lib/planner/calculate-progress';
import { sortProjectSteps } from '@/shared/lib/planner/project-step-order';
import { getDateLocale } from '@/shared/lib/date-locale';
import { cn } from '@/shared/lib/utils';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { useStore } from '@/shared/store/store-config';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { format } from 'date-fns';
import { folderErrorMessage } from '@/features/project/lib/folder-error';
import { ArrowLeft, Pencil, Plus, Trash2, Paperclip, Download } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { toast } from 'react-toastify';

type StepFilter = 'all' | 'active' | 'done';

const EMPTY_NOTES: never[] = [];

function isFileNote(content: string) {
  return content.startsWith('[[FILE:');
}

function parseFileNote(content: string) {
  const match = content.match(/^\[\[FILE:([^:]+):([^\]]+)\]\]([\s\S]*)$/);
  if (!match) return null;
  return { name: match[1], type: match[2], dataUrl: match[3] };
}

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const t = useTranslations('projects');
  const tPriorities = useTranslations('priorities');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const dateLocale = getDateLocale(locale);
  const router = useRouter();
  const hydrated = useStoreHydrated();
  const project = useStore((s) => s.projects.find((p) => p.id === projectId));
  const projectFolders = useStore((s) => s.projectFolders);
  const tasks = useStore((s) => s.tasks);
  const goals = useStore((s) => s.goals);
  const projectNotes = useStore((s) => s.projectNotes[projectId]) ?? EMPTY_NOTES;
  const openTaskForm = useStore((s) => s.openTaskForm);
  const openProjectForm = useStore((s) => s.openProjectForm);
  const addTask = useStore((s) => s.addTask);
  const addProjectNote = useStore((s) => s.addProjectNote);
  const removeProjectNote = useStore((s) => s.removeProjectNote);
  const updateProject = useStore((s) => s.updateProject);
  const reorderProjectSteps = useStore((s) => s.reorderProjectSteps);
  const deleteProject = useStore((s) => s.deleteProject);
  const [stepDraft, setStepDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [filter, setFilter] = useState<StepFilter>('all');
  const [leaving, setLeaving] = useState(false);
  const [isEditingAbout, setIsEditingAbout] = useState(false);
  const [aboutDraft, setAboutDraft] = useState('');

  const projectTasks = useMemo(() => {
    if (!project) return [];
    return sortProjectSteps(tasksForProject(tasks, project.id));
  }, [project, tasks]);

  const visibleSteps = projectTasks.filter((step) => {
    if (filter === 'active') return !step.completed;
    if (filter === 'done') return step.completed;
    return true;
  });

  if (!hydrated || leaving) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  if (!project) {
    return (
      <div className="max-w-lg space-y-3">
        <h1 className="text-2xl font-semibold">{t('notFound')}</h1>
        <Button asChild>
          <Link href="/projects">{t('backToList')}</Link>
        </Button>
      </div>
    );
  }

  const linkedGoal = goals.find((g) => g.id === project.goalId);
  const folder = projectFolders.find((item) => item.id === project.folderId);
  const saveStatus = (status: 'active' | 'paused' | 'archived') => {
    void updateProject(project.id, { status }).catch((error) => toast.error(folderErrorMessage(error, t)));
  };
  const completed = projectTasks.filter((step) => step.completed).length;
  const formatDate = (value?: string) =>
    value ? format(new Date(value), 'd MMM yyyy', { locale: dateLocale }) : t('notSet');

  const startEditingAbout = () => {
    setAboutDraft(project.description);
    setIsEditingAbout(true);
  };

  const saveAbout = () => {
    void updateProject(project.id, { description: aboutDraft }).then(() => {
      setIsEditingAbout(false);
      toast.success(tCommon('saved') || 'Сохранено');
    }).catch((error) => toast.error(folderErrorMessage(error, t)));
  };

  const handleFileUpload = (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Файл слишком большой (макс. 5 МБ)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const content = `[[FILE:${file.name}:${file.type || 'application/octet-stream'}]]${dataUrl}`;
      addProjectNote(projectId, content);
      toast.success('Файл прикреплён');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" asChild className="px-0">
        <Link href="/projects" className="inline-flex items-center gap-2">
          <ArrowLeft className="h-4 w-4" />
          {t('backToList')}
        </Link>
      </Button>

      <header className="space-y-5 rounded-2xl border bg-card/80 p-5 sm:p-6">
        {folder ? (
          <p className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            <Link href="/projects" className="hover:text-foreground">
              {t('title')}
            </Link>
            <span aria-hidden>/</span>
            <Link href={`/projects?folder=${folder.id}`} className="max-w-full truncate hover:text-foreground">
              {folder.title}
            </Link>
            <span aria-hidden>/</span>
            <span className="max-w-full truncate text-foreground">{project.title}</span>
          </p>
        ) : null}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{project.title}</h1>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{t(`status.${project.status}`)}</Badge>
              <Badge variant="outline">{tPriorities(project.priority)}</Badge>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-foreground">
                {completed}/{projectTasks.length}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => openProjectForm(project)}>
              <Pencil className="mr-2 h-4 w-4" />
              {tCommon('edit')}
            </Button>
            {project.status === 'active' ? (
              <Button variant="outline" size="sm" onClick={() => saveStatus('paused')}>
                {t('actions.pause')}
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => saveStatus('active')}>
                {t('actions.resume')}
              </Button>
            )}
            {project.status !== 'archived' ? (
              <Button variant="outline" size="sm" onClick={() => saveStatus('archived')}>
                {t('actions.archive')}
              </Button>
            ) : null}
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                if (!confirm(t('deleteConfirm'))) return;
                setLeaving(true);
                deleteProject(project.id, 'detach');
                router.push('/projects');
              }}
            >
              {t('actions.delete')}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t('progress')}</span>
            <span className="tabular-nums">{project.progress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, project.progress)}%` }} />
          </div>
        </div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('about')}</h2>
            {!isEditingAbout && (
              <Button variant="ghost" size="sm" onClick={startEditingAbout}>
                <Pencil className="mr-1 h-3.5 w-3.5" />
                {tCommon('edit')}
              </Button>
            )}
          </div>
          {isEditingAbout ? (
            <div className="space-y-2">
              <Textarea
                value={aboutDraft}
                onChange={(e) => setAboutDraft(e.target.value)}
                rows={5}
                placeholder={t('noDescription')}
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={saveAbout}>
                  {tCommon('save') || 'Сохранить'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setIsEditingAbout(false)}>
                  {tCommon('cancel') || 'Отмена'}
                </Button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {project.description.trim() ? project.description : t('noDescription')}
            </p>
          )}
        </section>

        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <InfoItem label={t('goal')} value={linkedGoal?.title} empty={t('fields.noGoal')} href={linkedGoal ? `/goals/${linkedGoal.id}` : undefined} />
          <InfoItem label={t('nextAction')} value={project.nextAction} empty={t('notSet')} />
          <InfoItem label={t('fields.priority')} value={tPriorities(project.priority)} empty={t('notSet')} />
          <InfoItem label={t('startDate')} value={project.startDate ? formatDate(project.startDate) : undefined} empty={t('notSet')} />
          <InfoItem label={t('plannedEnd')} value={project.plannedEnd ? formatDate(project.plannedEnd) : undefined} empty={t('notSet')} />
          <InfoItem label={t('createdAt')} value={formatDate(project.createdAt)} empty={t('notSet')} />
          <InfoItem label={t('updatedAt')} value={formatDate(project.updatedAt)} empty={t('notSet')} />
        </dl>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(18rem,0.9fr)]">
        <section className="rounded-2xl border bg-card/80 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">{t('stepsTitle')}</h2>
            <div className="flex gap-2">
              {(['all', 'active', 'done'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setFilter(item)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs',
                    filter === item ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground'
                  )}
                >
                  {t(`filters.${item}`)}
                </button>
              ))}
            </div>
          </div>

          <form
            className="mt-4 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              const title = stepDraft.trim();
              if (!title) return;
              addTask(title, project.goalId, project.priority, undefined, 'backlog', undefined, project.id);
              setStepDraft('');
            }}
          >
            <Input
              value={stepDraft}
              onChange={(event) => setStepDraft(event.target.value)}
              placeholder={t('stepPlaceholder')}
              aria-label={t('stepPlaceholder')}
            />
            <div className="flex gap-2">
              <Button type="submit" className="shrink-0">
                <Plus className="mr-2 h-4 w-4" />
                {t('addStep')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={() => openTaskForm(undefined, project.goalId, undefined, project.id)}
              >
                {t('openStepDetails')}
              </Button>
            </div>
          </form>

          <div className="mt-4">
            {visibleSteps.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('noSteps')}</p>
            ) : (
              <ProjectStepsList
                steps={visibleSteps}
                onReorder={(orderedIds) => reorderProjectSteps(project.id, orderedIds)}
              />
            )}
          </div>
        </section>

        <section className="rounded-2xl border bg-card/80 p-4 sm:p-5">
          <h2 className="font-semibold">{t('commentsTitle')} и файлы</h2>
          <form
            className="mt-4 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!commentDraft.trim()) return;
              addProjectNote(projectId, commentDraft);
              setCommentDraft('');
            }}
          >
            <Textarea
              value={commentDraft}
              onChange={(event) => setCommentDraft(event.target.value)}
              rows={4}
              placeholder={t('commentPlaceholder')}
              aria-label={t('commentPlaceholder')}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit">{t('addComment')}</Button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                <Paperclip className="h-4 w-4" />
                Прикрепить файл
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </form>
          <ul className="mt-4 space-y-2">
            {projectNotes.length === 0 ? (
              <li className="text-sm text-muted-foreground">{t('noComments')}</li>
            ) : (
              projectNotes.map((note) => {
                const fileInfo = isFileNote(note.content) ? parseFileNote(note.content) : null;
                return (
                  <li key={note.id} className="rounded-xl border bg-background/60 p-3">
                    <div className="mb-1 flex items-start justify-between gap-2">
                      <time className="text-xs text-muted-foreground" dateTime={note.createdAt}>
                        {format(new Date(note.createdAt), 'd MMM yyyy HH:mm', { locale: dateLocale })}
                      </time>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        aria-label={tCommon('delete')}
                        onClick={() => removeProjectNote(projectId, note.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {fileInfo ? (
                      <div className="flex items-center gap-2 text-sm">
                        <Paperclip className="h-4 w-4 text-muted-foreground" />
                        <a
                          href={fileInfo.dataUrl}
                          download={fileInfo.name}
                          className="truncate text-primary hover:underline"
                          title={fileInfo.name}
                        >
                          {fileInfo.name}
                        </a>
                        {fileInfo.type.startsWith('image/') && (
                          <img src={fileInfo.dataUrl} alt={fileInfo.name} className="mt-1 max-h-32 rounded" />
                        )}
                        <Download className="h-3.5 w-3.5" />
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap text-sm">{note.content}</p>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </section>
      </div>
    </div>
  );
}

function InfoItem({
  label,
  value,
  empty,
  href,
}: {
  label: string;
  value?: string;
  empty: string;
  href?: string;
}) {
  const text = value?.trim() ? value : empty;
  return (
    <div className="rounded-xl bg-muted/40 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">
        {href && value?.trim() ? (
          <Link href={href} className="text-primary underline-offset-2 hover:underline">
            {text}
          </Link>
        ) : (
          text
        )}
      </dd>
    </div>
  );
}
