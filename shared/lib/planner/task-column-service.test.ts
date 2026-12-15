import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarDateOfInstant, zonedDayEnd, zonedDayStart } from '@/shared/lib/planner/calendar-date';

interface ColumnRow {
  id: string;
  userId: string;
  title: string;
  kind: string;
  legacyKey: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  sortOrder: number;
  isHidden: boolean;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const { db, reset } = vi.hoisted(() => {
  const db = {
    columns: [] as ColumnRow[],
    failCreate: false,
    injectAfterWeekRead: null as ColumnRow | null,
  };
  const reset = () => {
    db.columns = [];
    db.failCreate = false;
    db.injectAfterWeekRead = null;
  };
  return { db, reset };
});

function matches(row: ColumnRow, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    const current = row[key as keyof ColumnRow];
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      const filter = value as { not?: unknown; lte?: Date; gte?: Date };
      if ('not' in filter) return current !== filter.not;
      if (filter.lte instanceof Date) {
        return current instanceof Date && current.getTime() <= filter.lte.getTime();
      }
      if (filter.gte instanceof Date) {
        return current instanceof Date && current.getTime() >= filter.gte.getTime();
      }
    }
    if (current instanceof Date && value instanceof Date) return current.getTime() === value.getTime();
    return current === value;
  });
}

function clone(row: ColumnRow): ColumnRow {
  return {
    ...row,
    dateFrom: row.dateFrom ? new Date(row.dateFrom) : null,
    dateTo: row.dateTo ? new Date(row.dateTo) : null,
    archivedAt: row.archivedAt ? new Date(row.archivedAt) : null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

const prisma = {
  taskColumn: {
    findMany: async ({ where }: { where?: Record<string, unknown> }) => {
      const snapshot = db.columns.filter((row) => matches(row, where)).map(clone);
      if (db.injectAfterWeekRead && where?.kind === 'week') {
        db.columns.push(db.injectAfterWeekRead);
        db.injectAfterWeekRead = null;
      }
      return snapshot;
    },
    findFirst: async ({ where }: { where?: Record<string, unknown> }) =>
      db.columns.find((row) => matches(row, where)) ?? null,
    aggregate: async ({ where }: { where?: Record<string, unknown> }) => {
      const rows = db.columns.filter((row) => matches(row, where));
      return {
        _max: { sortOrder: rows.length === 0 ? null : Math.max(...rows.map((row) => row.sortOrder)) },
      };
    },
    create: async ({ data }: { data: Omit<ColumnRow, 'id' | 'createdAt' | 'updatedAt' | 'legacyKey' | 'isHidden' | 'archivedAt'> & Partial<ColumnRow> }) => {
      if (db.failCreate) throw new Error('disk');
      const duplicate = db.columns.some(
        (row) =>
          row.userId === data.userId &&
          row.dateFrom instanceof Date &&
          data.dateFrom instanceof Date &&
          row.dateTo instanceof Date &&
          data.dateTo instanceof Date &&
          row.dateFrom.getTime() === data.dateFrom.getTime() &&
          row.dateTo.getTime() === data.dateTo.getTime()
      );
      if (duplicate) throw { code: 'P2002', meta: { target: ['userId', 'dateFrom', 'dateTo'] } };
      const now = new Date();
      const row: ColumnRow = {
        id: `col-${db.columns.length + 1}`,
        userId: data.userId,
        title: data.title,
        kind: data.kind,
        legacyKey: data.legacyKey ?? null,
        dateFrom: data.dateFrom ? new Date(data.dateFrom) : null,
        dateTo: data.dateTo ? new Date(data.dateTo) : null,
        sortOrder: data.sortOrder ?? 0,
        isHidden: data.isHidden ?? false,
        archivedAt: data.archivedAt ? new Date(data.archivedAt) : null,
        createdAt: now,
        updatedAt: now,
      };
      db.columns.push(row);
      return clone(row);
    },
  },
};

vi.mock('@/shared/lib/db', () => ({
  get prisma() {
    return prisma;
  },
}));

const { createNextWeekColumn } = await import('@/shared/lib/planner/task-column-service');

const CLOCK = {
  timeZone: 'UTC',
  today: '2026-12-08',
  now: new Date('2026-12-08T12:00:00.000Z'),
};

function backlog(userId: string): ColumnRow {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id: `backlog-${userId}`,
    userId,
    title: 'Backlog',
    kind: 'default',
    legacyKey: 'backlog',
    dateFrom: null,
    dateTo: null,
    sortOrder: 0,
    isHidden: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

function weekRow(
  userId: string,
  id: string,
  from: string,
  to: string,
  extra: Partial<ColumnRow> = {}
): ColumnRow {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id,
    userId,
    title: id,
    kind: 'week',
    legacyKey: null,
    dateFrom: zonedDayStart(from, 'UTC'),
    dateTo: zonedDayEnd(to, 'UTC'),
    sortOrder: 1,
    isHidden: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

function startOf(column: { dateFrom?: string }): string | null {
  return column.dateFrom ? calendarDateOfInstant(new Date(column.dateFrom), 'UTC') : null;
}

describe('createNextWeekColumn', () => {
  beforeEach(() => {
    reset();
    db.columns.push(backlog('user-a'), backlog('user-b'));
  });

  it('creates the current week for an authorized user when no week exists', async () => {
    const column = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(column)).toBe('2026-12-07');
    expect(calendarDateOfInstant(new Date(column.dateTo ?? ''), 'UTC')).toBe('2026-12-13');
    expect(column.title).toBe('07.12–13.12.2026');
  });

  it('creates the current week when only a past week exists', async () => {
    db.columns.push(weekRow('user-a', 'past', '2026-11-30', '2026-12-06'));
    const column = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(column)).toBe('2026-12-07');
  });

  it('creates the next missing week when the current week exists', async () => {
    db.columns.push(weekRow('user-a', 'current', '2026-12-07', '2026-12-13'));
    const column = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(column)).toBe('2026-12-14');
    expect(calendarDateOfInstant(new Date(column.dateTo ?? ''), 'UTC')).toBe('2026-12-20');
  });

  it('fills a gap and skips archived, hidden, and other users', async () => {
    const archived = weekRow('user-a', 'archived', '2026-12-07', '2026-12-13', {
      archivedAt: new Date('2026-12-08T00:00:00.000Z'),
    });
    const hidden = weekRow('user-a', 'hidden-next', '2026-12-14', '2026-12-20', { isHidden: true });
    const other = weekRow('user-b', 'other-current', '2026-12-07', '2026-12-13');
    db.columns.push(
      archived,
      hidden,
      other,
      weekRow('user-a', 'later', '2026-12-28', '2027-01-03'),
      {
        ...backlog('user-a'),
        id: 'custom',
        title: '07.12–13.12.2026',
        kind: 'custom',
        legacyKey: null,
        sortOrder: 4,
      }
    );

    const before = archived.dateFrom?.toISOString();
    const column = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(column)).toBe('2026-12-21');
    expect(archived.dateFrom?.toISOString()).toBe(before);
    expect(other.dateFrom?.toISOString()).toBe(zonedDayStart('2026-12-07', 'UTC').toISOString());
    expect(db.columns.find((row) => row.id === 'other-current')?.title).toBe('other-current');
  });

  it('creates the current week for another user and after a week is deleted', async () => {
    db.columns.push(weekRow('user-a', 'current', '2026-12-07', '2026-12-13'));
    const other = await createNextWeekColumn('user-b', CLOCK);
    expect(startOf(other)).toBe('2026-12-07');

    db.columns = db.columns.filter((row) => row.id !== 'current');
    const recreated = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(recreated)).toBe('2026-12-07');
  });

  it('creates sequential weeks and retries when another request takes the same range', async () => {
    const first = await createNextWeekColumn('user-a', CLOCK);
    const second = await createNextWeekColumn('user-a', CLOCK);
    expect([startOf(first), startOf(second)]).toEqual(['2026-12-07', '2026-12-14']);

    reset();
    db.columns.push(backlog('user-a'));
    db.injectAfterWeekRead = weekRow('user-a', 'raced', '2026-12-07', '2026-12-13');
    const retried = await createNextWeekColumn('user-a', CLOCK);
    expect(startOf(retried)).toBe('2026-12-14');
    expect(db.columns.some((row) => row.id === 'raced')).toBe(true);
  });

  it('keeps existing rows when saving fails and rejects an invalid time zone', async () => {
    const before = db.columns.map((row) => row.id);
    db.failCreate = true;
    await expect(createNextWeekColumn('user-a', CLOCK)).rejects.toThrow('disk');
    expect(db.columns.map((row) => row.id)).toEqual(before);

    await expect(createNextWeekColumn('user-a', { ...CLOCK, timeZone: 'Not/AZone' })).rejects.toThrow(
      'INVALID_TIME_ZONE'
    );
  });

  it('resolves two concurrent creates to two different weeks', async () => {
    const [first, second] = await Promise.all([
      createNextWeekColumn('user-a', CLOCK),
      createNextWeekColumn('user-a', CLOCK),
    ]);
    expect([startOf(first), startOf(second)].sort()).toEqual(['2026-12-07', '2026-12-14']);
    const weekStarts = db.columns
      .filter((row) => row.kind === 'week' && row.userId === 'user-a')
      .map((row) => calendarDateOfInstant(row.dateFrom ?? new Date(Number.NaN), 'UTC'));
    expect(weekStarts.sort()).toEqual(['2026-12-07', '2026-12-14']);
  });
});
