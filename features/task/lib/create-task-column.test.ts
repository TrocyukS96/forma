import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import type { TaskColumn } from '@/entities/task-column/model/types';
import { calendarDateOfInstant, zonedDayEnd, zonedDayStart } from '@/shared/lib/planner/calendar-date';
import type { AppStore } from '@/shared/store/store-config';
import { createProjectsSlice } from '@/shared/store/slices/projects-slice';
import { createWeekColumn } from '@/features/task/lib/create-task-column';

const requests = vi.hoisted(() => ({
  enabled: false,
  createNext: vi.fn(),
  createColumn: vi.fn(),
  list: vi.fn(),
}));

vi.mock('@/entities/planner/lib/resolve-planner-api', () => ({
  isPlannerApiEnabled: () => requests.enabled,
}));

vi.mock('@/entities/task-column/api/task-column-client', () => ({
  createNextWeekColumnRequest: requests.createNext,
  createTaskColumnRequest: requests.createColumn,
  listTaskColumnsRequest: requests.list,
  deleteTaskColumnRequest: vi.fn(),
  reorderTaskColumnsRequest: vi.fn(),
  updateTaskColumnRequest: vi.fn(),
}));

const NOW = new Date('2026-12-08T12:00:00.000Z');
const ZONE = 'UTC';

function setup() {
  return create<AppStore>()((...args) => ({
    ...createProjectsSlice(...args),
    recordActivity: async () => undefined,
  }) as unknown as AppStore);
}

function week(id: string, from: string, to: string, extra: Partial<TaskColumn> = {}): TaskColumn {
  return {
    id,
    title: id,
    kind: 'week',
    dateFrom: zonedDayStart(from, ZONE).toISOString(),
    dateTo: zonedDayEnd(to, ZONE).toISOString(),
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

function startOf(column: { dateFrom?: string }): string | null {
  return column.dateFrom ? calendarDateOfInstant(new Date(column.dateFrom), ZONE) : null;
}

describe('createWeekColumn', () => {
  beforeEach(() => {
    requests.enabled = false;
    requests.createNext.mockReset();
    requests.createColumn.mockReset();
    requests.list.mockReset();
  });

  it('creates the current week in guest mode and the next week after reload', async () => {
    const store = setup();
    const created = await createWeekColumn(store.getState, { now: NOW, timeZone: ZONE });
    expect(startOf(created)).toBe('2026-12-07');
    expect(created.title).toBe('07.12–13.12.2026');
    expect(requests.createNext).not.toHaveBeenCalled();

    const snapshot = JSON.parse(JSON.stringify(store.getState().taskColumns)) as TaskColumn[];
    const reloaded = setup();
    reloaded.setState({ taskColumns: snapshot });
    const next = await createWeekColumn(reloaded.getState, { now: NOW, timeZone: ZONE });
    expect(startOf(next)).toBe('2026-12-14');
    expect(reloaded.getState().taskColumns.some((column) => column.id === created.id)).toBe(true);
    expect(reloaded.getState().taskColumns.find((column) => column.id === created.id)?.dateFrom).toBe(created.dateFrom);
  });

  it('does not duplicate a week on a double click and ignores ordinary columns', async () => {
    const store = setup();
    store.setState({
      taskColumns: [
        {
          id: 'backlog',
          title: 'Бэклог',
          kind: 'default',
          legacyKey: 'backlog',
          sortOrder: 0,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'custom',
          title: '07.12–13.12.2026',
          kind: 'custom',
          sortOrder: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    });

    const [first, second] = await Promise.all([
      createWeekColumn(store.getState, { now: NOW, timeZone: ZONE }),
      createWeekColumn(store.getState, { now: NOW, timeZone: ZONE }),
    ]);
    expect([startOf(first), startOf(second)].sort()).toEqual(['2026-12-07', '2026-12-14']);
    expect(store.getState().taskColumns.filter((column) => column.kind === 'week')).toHaveLength(2);
  });

  it('treats archived and hidden guest weeks as already created', async () => {
    const store = setup();
    const archived = week('archived', '2026-12-07', '2026-12-13', { archivedAt: '2026-12-08T00:00:00.000Z' });
    store.setState({ taskColumns: [archived] });
    const created = await createWeekColumn(store.getState, { now: NOW, timeZone: ZONE });
    expect(startOf(created)).toBe('2026-12-14');
    expect(store.getState().taskColumns.find((column) => column.id === 'archived')?.dateFrom).toBe(archived.dateFrom);

    const hiddenStore = setup();
    hiddenStore.setState({ taskColumns: [week('hidden', '2026-12-07', '2026-12-13', { isHidden: true })] });
    const afterHidden = await createWeekColumn(hiddenStore.getState, { now: NOW, timeZone: ZONE });
    expect(startOf(afterHidden)).toBe('2026-12-14');
  });

  it('stores the server column and does not keep a local column when the API fails', async () => {
    requests.enabled = true;
    const saved = week('server-week', '2026-12-07', '2026-12-13', { title: '07.12–13.12.2026' });
    requests.createNext.mockResolvedValueOnce(saved);
    requests.list.mockResolvedValueOnce([saved]);
    const store = setup();
    const created = await createWeekColumn(store.getState, { now: NOW, timeZone: ZONE });
    expect(created.id).toBe('server-week');
    expect(store.getState().taskColumns.map((column) => column.id)).toEqual(['server-week']);
    expect(requests.createNext).toHaveBeenCalledWith({ timeZone: ZONE, today: '2026-12-08' });

    requests.createNext.mockRejectedValueOnce(new Error('network'));
    await expect(createWeekColumn(store.getState, { now: NOW, timeZone: ZONE })).rejects.toThrow('network');
    expect(store.getState().taskColumns.map((column) => column.id)).toEqual(['server-week']);
    expect(requests.createColumn).not.toHaveBeenCalled();
  });
});
