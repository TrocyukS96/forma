'use client';

import { SignInButton } from '@/features/auth';
import {
  createIdempotencyKey,
  deleteTimeEntry,
  fetchAllLifeAreas,
  fetchTimeHistory,
  type HistoryParams,
} from '@/entities/time-tracking/api/time-tracking-client';
import { useServerPlannerOptions } from '@/features/time-tracking/model/use-server-planner-options';
import { timeTrackingErrorText, useTimeTracking } from '@/features/time-tracking/model/time-tracking-provider';
import { DayTimeline } from '@/features/time-tracking/ui/day-timeline';
import { lifeAreaName, timeFieldClass } from '@/features/time-tracking/ui/time-entry-fields';
import { ManualEntryDialog } from '@/features/time-tracking/ui/manual-entry-dialog';
import { TimeTrackerShell } from '@/features/time-tracking/ui/time-tracker-shell';
import { browserTimeZone, calendarDateOfInstant, zonedDayStart } from '@/shared/lib/planner/calendar-date';
import { historyRangeForPreset, type HistoryPreset } from '@/shared/lib/time-tracking/history-range';
import type { LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import { formatElapsed, groupEntriesByLocalDay } from '@/shared/lib/time-tracking/time-entry-stats';
import type { DailyTimeSummary } from '@/shared/lib/time-tracking/time-entry-stats';
import type { TimeEntryView } from '@/shared/lib/time-tracking/time-tracking-error';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { MoreHorizontal, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

const presets: HistoryPreset[] = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'custom'];
const noEntries: TimeEntryView[] = [];

export function TimeHistoryPage() {
  const t = useTranslations('timeTracker');
  const locale = useLocale();
  const tracking = useTimeTracking();
  const planner = useServerPlannerOptions(Boolean(tracking.userId));
  const timeZone = useSyncExternalStore(() => () => undefined, () => browserTimeZone(), () => null);
  const today = timeZone ? calendarDateOfInstant(new Date(), timeZone) : null;
  const searchParams = useSearchParams();
  const presetFromUrl = searchParams.get('preset');
  const [preset, setPreset] = useState<HistoryPreset>(() => {
    if (
      presetFromUrl === 'today' ||
      presetFromUrl === 'yesterday' ||
      presetFromUrl === 'thisWeek' ||
      presetFromUrl === 'lastWeek' ||
      presetFromUrl === 'thisMonth' ||
      presetFromUrl === 'custom'
    ) {
      return presetFromUrl;
    }
    if (searchParams.get('dateFrom') && searchParams.get('dateTo')) return 'custom';
    return 'today';
  });
  const [customFrom, setCustomFrom] = useState(searchParams.get('dateFrom') ?? '');
  const [customTo, setCustomTo] = useState(searchParams.get('dateTo') ?? '');
  const [lifeAreaIds, setLifeAreaIds] = useState<string[]>(() => {
    const lifeAreaId = searchParams.get('lifeAreaId');
    return lifeAreaId ? [lifeAreaId] : [];
  });
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [taskId, setTaskId] = useState('');
  const [source, setSource] = useState<'' | 'TIMER' | 'MANUAL'>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [areas, setAreas] = useState<LifeAreaView[]>([]);
  const [page, setPage] = useState<{
    key: string;
    entries: TimeEntryView[];
    summary: DailyTimeSummary | null;
    nextCursor: string | null;
    error: string;
  } | null>(null);
  const [editor, setEditor] = useState<TimeEntryView | null | 'new'>(null);
  const [pendingDelete, setPendingDelete] = useState<TimeEntryView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const timeout = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [searchInput]);

  useEffect(() => {
    if (!tracking.userId) return;
    let cancelled = false;
    void fetchAllLifeAreas()
      .then((result) => {
        if (!cancelled) setAreas(result.lifeAreas);
      })
      .catch(() => {
        if (!cancelled) setAreas([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tracking.revision, tracking.userId]);

  const range = useMemo(() => {
    if (!today) return null;
    if (preset === 'custom') {
      if (!customFrom || !customTo) return null;
      return { dateFrom: customFrom, dateTo: customTo };
    }
    return historyRangeForPreset(preset, today);
  }, [customFrom, customTo, preset, today]);

  const filters = useMemo(() => {
    if (!range || !timeZone) return null;
    const params: HistoryParams = {
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
      timeZone,
      limit: 30,
    };
    if (lifeAreaIds.length) params.lifeAreaIds = lifeAreaIds;
    if (projectIds.length) params.projectIds = projectIds;
    if (taskId) params.taskId = taskId;
    if (search) params.search = search;
    if (source) params.source = source;
    return params;
  }, [lifeAreaIds, projectIds, range, search, source, taskId, timeZone]);

  const filterKey = filters && tracking.userId ? JSON.stringify({ filters, revision: tracking.revision }) : '';

  useEffect(() => {
    if (!tracking.userId || !filters || !filterKey) return;
    const id = ++requestId.current;
    const key = filterKey;
    void fetchTimeHistory(filters)
      .then((result) => {
        if (id !== requestId.current) return;
        setPage({
          key,
          entries: result.entries,
          summary: result.summary,
          nextCursor: result.nextCursor,
          error: '',
        });
      })
      .catch((error: unknown) => {
        if (id !== requestId.current) return;
        setPage({
          key,
          entries: [],
          summary: null,
          nextCursor: null,
          error: timeTrackingErrorText(t, error),
        });
      });
  }, [filterKey, filters, t, tracking.revision, tracking.userId]);

  const current = page?.key === filterKey ? page : null;
  const visibleEntries = current?.entries ?? noEntries;
  const visibleSummary = current?.summary ?? null;
  const nextCursor = current?.nextCursor ?? null;
  const loadError = current?.error ?? '';
  const loading = Boolean(filterKey && !current);
  const groups = useMemo(() => {
    if (!range || !timeZone || visibleEntries.length === 0) return [];
    return groupEntriesByLocalDay(visibleEntries, range.dateFrom, range.dateTo, timeZone, new Date());
  }, [range, timeZone, visibleEntries]);

  const areaName = (entry: TimeEntryView) =>
    lifeAreaName(
      {
        key: entry.lifeAreaKey ?? '',
        title: entry.lifeAreaTitle,
        titleOverridden: entry.lifeAreaTitleOverridden,
        isSystem: Boolean(entry.lifeAreaKey),
      },
      t as (key: string) => string
    );

  const clock = (iso: string) =>
    timeZone
      ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso))
      : '';

  const dayLabel = (date: string) =>
    timeZone
      ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', timeZone }).format(zonedDayStart(date, timeZone))
      : date;

  const reload = () => tracking.signalChange();

  const showMore = async () => {
    if (!filters || !current?.nextCursor) return;
    const id = ++requestId.current;
    const key = current.key;
    try {
      const result = await fetchTimeHistory({ ...filters, cursor: current.nextCursor });
      if (id !== requestId.current) return;
      setPage((previous) =>
        previous && previous.key === key
          ? {
              ...previous,
              entries: [...previous.entries, ...result.entries],
              summary: result.summary,
              nextCursor: result.nextCursor,
            }
          : previous
      );
    } catch (error) {
      if (id !== requestId.current) return;
      setPage((previous) =>
        previous && previous.key === key ? { ...previous, error: timeTrackingErrorText(t, error) } : previous
      );
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteTimeEntry(pendingDelete.id, createIdempotencyKey());
      setPendingDelete(null);
      reload();
    } catch (error) {
      setPage((previous) => (previous ? { ...previous, error: timeTrackingErrorText(t, error) } : previous));
      setPendingDelete(null);
    }
  };

  const clearFilters = () => {
    setLifeAreaIds([]);
    setProjectIds([]);
    setTaskId('');
    setSource('');
    setSearchInput('');
    setSearch('');
    setPreset('today');
  };

  return (
    <TimeTrackerShell wide>
      {!tracking.userId ? (
        <section className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t('signInPrompt')}</p>
          <div className="mt-4 max-w-xs">
            <SignInButton />
          </div>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <select className={timeFieldClass} style={{ width: 'auto' }} aria-label={t('period')} value={preset} onChange={(event) => setPreset(event.target.value as HistoryPreset)}>
                {presets.map((item) => (
                  <option key={item} value={item}>{t(`periods.${item}`)}</option>
                ))}
              </select>
              {preset === 'custom' ? (
                <>
                  <Input type="date" aria-label={t('dateFrom')} value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
                  <Input type="date" aria-label={t('dateTo')} value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
                </>
              ) : null}
            </div>
            <Button type="button" onClick={() => setEditor('new')}>
              <Plus />
              {t('addTime')}
            </Button>
          </div>

          <section className="grid gap-2 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2">
            <FilterChecks
              label={t('lifeArea')}
              options={areas.map((area) => ({ id: area.id, label: `${lifeAreaName(area, t as (key: string) => string)}${area.archivedAt ? ` (${t('archived')})` : ''}` }))}
              selected={lifeAreaIds}
              onChange={setLifeAreaIds}
            />
            <FilterChecks
              label={t('project')}
              options={[
                { id: 'none', label: t('noProject') },
                ...planner.projects.map((project) => ({ id: project.id, label: project.title })),
              ]}
              selected={projectIds}
              onChange={setProjectIds}
            />
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('task')}
              <select className={timeFieldClass} value={taskId} onChange={(event) => setTaskId(event.target.value)}>
                <option value="">{t('allTasks')}</option>
                <option value="none">{t('noTask')}</option>
                {planner.tasks.map((task) => (
                  <option key={task.id} value={task.id}>{task.title}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground">
              {t('source')}
              <select className={timeFieldClass} value={source} onChange={(event) => setSource(event.target.value as '' | 'TIMER' | 'MANUAL')}>
                <option value="">{t('sourceAll')}</option>
                <option value="TIMER">{t('sourceTimer')}</option>
                <option value="MANUAL">{t('sourceManual')}</option>
              </select>
            </label>
            <label className="space-y-1.5 text-xs font-medium text-muted-foreground sm:col-span-2">
              {t('search')}
              <Input value={searchInput} placeholder={t('searchPlaceholder')} onChange={(event) => setSearchInput(event.target.value)} />
            </label>
            <Button type="button" variant="ghost" className="justify-self-start" onClick={clearFilters}>
              {t('clearFilters')}
            </Button>
          </section>

          {visibleSummary ? (
            <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('summaryTotal')}</p>
                <p className="font-mono text-2xl tabular-nums">{formatElapsed(visibleSummary.totalMs)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('summaryEntries', { count: visibleSummary.entryCount })}</p>
                <p className="text-sm">{t('summaryAverage', { time: formatElapsed(visibleSummary.averagePerCalendarDayMs), days: visibleSummary.calendarDays })}</p>
                <p className="text-xs text-muted-foreground">{t('summaryDaysWithTime', { count: visibleSummary.daysWithTime })}</p>
              </div>
              {visibleSummary.activeMs > 0 ? (
                <p className="text-xs text-muted-foreground sm:col-span-2">{t('summaryProvisional', { time: formatElapsed(visibleSummary.activeMs) })}</p>
              ) : null}
              <ul className="space-y-1 text-sm sm:col-span-2">
                {visibleSummary.byLifeArea.map((area) => (
                  <li key={area.lifeAreaId ?? area.key ?? 'none'} className="flex items-center justify-between gap-3">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: area.color ?? '#9299A4' }} />
                      <span className="truncate">
                        {area.key
                          ? lifeAreaName({ key: area.key, title: area.title, titleOverridden: area.titleOverridden }, t as (key: string) => string)
                          : t('lifeAreas.OTHER')}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums">{formatElapsed(area.ms)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {loading && visibleEntries.length === 0 ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : null}
          {!loading && filterKey && !loadError && visibleEntries.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">{t('emptyFiltered')}</p>
          ) : null}

          <div className="space-y-3">
            {groups.map((group, index) => (
              <details key={group.date} open={index === 0} className="rounded-2xl border border-border bg-card">
                <summary className="cursor-pointer list-none px-4 py-3">
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{dayLabel(group.date)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('dayMeta', { time: formatElapsed(group.totalMs), count: group.segments.length })}
                    </span>
                  </span>
                </summary>
                <div className="space-y-3 px-4 pb-4">
                  {timeZone ? (
                    <DayTimeline
                      date={group.date}
                      timeZone={timeZone}
                      locale={locale}
                      selectedId={selected}
                      onSelect={setSelected}
                      labels={{ empty: t('timelineHint'), provisional: t('provisional') }}
                      blocks={group.segments.map((segment) => ({
                        id: segment.entry.id,
                        title: segment.entry.title,
                        color: segment.entry.lifeAreaColor ?? '#9299A4',
                        clippedStart: segment.clippedStart,
                        clippedEnd: segment.clippedEnd,
                        segmentMs: segment.segmentMs,
                        areaLabel: areaName(segment.entry),
                        provisional: segment.entry.endedAt == null,
                      }))}
                    />
                  ) : null}
                  <ul className="space-y-2">
                    {group.segments.map((segment) => {
                      const entry = segment.entry;
                      const active = entry.endedAt == null;
                      return (
                        <li key={`${group.date}-${entry.id}`} className="flex items-center gap-3 rounded-xl border border-border px-3 py-3">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.lifeAreaColor ?? '#9299A4' }} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">
                              {entry.title}
                              {active ? <span className="ml-2 text-xs font-normal text-primary">{t('activeEntry')}</span> : null}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {[areaName(entry), entry.projectTitleSnapshot || null, entry.taskTitleSnapshot || null].filter(Boolean).join(' · ')}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {clock(segment.clippedStart.toISOString())} – {active ? t('activeEntry') : clock(segment.clippedEnd.toISOString())}
                              {' · '}
                              {entry.source === 'MANUAL' ? t('sourceManual') : t('sourceTimer')}
                            </p>
                            {segment.crossesMidnight ? <p className="text-xs text-muted-foreground">{t('crossesMidnight')}</p> : null}
                          </div>
                          <span className="font-mono text-sm tabular-nums">
                            {formatElapsed(segment.segmentMs)}
                            {active ? <span className="block text-[10px] font-sans text-muted-foreground">{t('provisional')}</span> : null}
                          </span>
                          {active ? null : (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('actions')}>
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => void tracking.resume(entry)}>{t('resume')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setEditor(entry)}>{t('edit')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setPendingDelete(entry)}>{t('delete')}</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </details>
            ))}
          </div>
          {nextCursor ? (
            <Button type="button" variant="outline" onClick={() => void showMore()}>{t('showMore')}</Button>
          ) : null}

          <ManualEntryDialog
            open={editor != null}
            entry={editor && editor !== 'new' ? editor : null}
            lifeAreas={areas}
            onOpenChange={(open) => { if (!open) setEditor(null); }}
            onSaved={reload}
          />
          <AlertDialog open={pendingDelete != null} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('deleteTitle')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t('deleteBody')}
                  {pendingDelete ? (
                    <>
                      <br />
                      {pendingDelete.title}
                      {' · '}
                      {timeZone ? dayLabel(calendarDateOfInstant(new Date(pendingDelete.startedAt), timeZone) ?? '') : ''}
                      {' · '}
                      {formatElapsed((pendingDelete.durationSeconds ?? 0) * 1000)}
                    </>
                  ) : null}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                <Button type="button" variant="destructive" onClick={() => void confirmDelete()}>{t('delete')}</Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </TimeTrackerShell>
  );
}

function FilterChecks({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: Array<{ id: string; label: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium text-muted-foreground">{label}</legend>
      <div className="max-h-28 space-y-1 overflow-y-auto rounded-md border border-border p-2">
        {options.length === 0 ? <p className="text-xs text-muted-foreground">—</p> : null}
        {options.map((option) => (
          <label key={option.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(option.id)}
              onChange={(event) => {
                onChange(event.target.checked ? [...selected, option.id] : selected.filter((id) => id !== option.id));
              }}
            />
            <span className="truncate">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
