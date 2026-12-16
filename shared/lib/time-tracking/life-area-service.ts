import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '@/shared/lib/db';
import { randomUUID } from 'node:crypto';
import { DEFAULT_LIFE_AREAS, LIFE_AREA_COLOR_PALETTE, LIFE_AREA_KEYS, type LifeAreaView } from '@/shared/lib/time-tracking/life-areas';
import {
  lifeAreaTitleTaken,
  parseLifeAreaColor,
  parseLifeAreaIcon,
  parseLifeAreaTitle,
  type LifeAreaNameSource,
} from '@/shared/lib/time-tracking/life-area-rules';
import { TimeTrackingRuleError, isTimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

export type { LifeAreaView };

type TimeTrackingDb = PrismaClient | Prisma.TransactionClient;

function toLifeAreaView(row: {
  id: string;
  key: string;
  title: string;
  titleOverridden: boolean;
  color: string;
  icon: string;
  sortOrder: number;
  isSystem: boolean;
  archivedAt: Date | null;
}): LifeAreaView {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    titleOverridden: row.titleOverridden,
    color: row.color,
    icon: row.icon,
    sortOrder: row.sortOrder,
    isSystem: row.isSystem,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const locked = await tx.user.updateMany({
    where: { id: userId },
    data: { updatedAt: new Date() },
  });
  if (locked.count !== 1) throw new TimeTrackingRuleError('NOT_FOUND');
}

async function requireOwnedArea(tx: Prisma.TransactionClient, userId: string, id: string) {
  const area = await tx.lifeArea.findFirst({ where: { id, userId } });
  if (!area) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  return area;
}

function nameSources(areas: LifeAreaView[]): LifeAreaNameSource[] {
  return areas.map((area) => ({
    id: area.id,
    key: area.key,
    title: area.title,
    isSystem: area.isSystem,
    titleOverridden: area.titleOverridden,
  }));
}

export async function initializeDefaultLifeAreas(
  userId: string,
  db: TimeTrackingDb = prisma
): Promise<LifeAreaView[]> {
  const existing = await db.lifeArea.findMany({
    where: { userId, key: { in: [...LIFE_AREA_KEYS] } },
    select: { key: true },
  });
  const present = new Set(existing.map((row) => row.key));
  const missing = DEFAULT_LIFE_AREAS.filter((area) => !present.has(area.key));

  if (missing.length > 0) {
    await db.lifeArea.createMany({
      data: missing.map((area) => ({
        userId,
        key: area.key,
        title: '',
        color: area.color,
        icon: area.icon,
        sortOrder: area.sortOrder,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
  }

  const rows = await db.lifeArea.findMany({
    where: { userId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toLifeAreaView);
}

export async function listLifeAreas(
  userId: string,
  options: { includeArchived?: boolean } = {},
  db: TimeTrackingDb = prisma
): Promise<LifeAreaView[]> {
  const areas = await initializeDefaultLifeAreas(userId, db);
  if (options.includeArchived) return areas;
  return areas.filter((area) => area.archivedAt == null);
}

export async function createLifeArea(userId: string, body: unknown, db: PrismaClient = prisma): Promise<LifeAreaView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('LIFE_AREA_TITLE_REQUIRED');
  const title = parseLifeAreaTitle(body.title);
  const color = parseLifeAreaColor(body.color ?? LIFE_AREA_COLOR_PALETTE[0]);
  const icon = parseLifeAreaIcon(body.icon ?? 'circle');

  const row = await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const areas = await initializeDefaultLifeAreas(userId, tx);
    if (lifeAreaTitleTaken(nameSources(areas), title)) {
      throw new TimeTrackingRuleError('LIFE_AREA_TITLE_TAKEN');
    }
    const sortOrder = areas.reduce((max, area) => Math.max(max, area.sortOrder), 0) + 1;
    return tx.lifeArea.create({
      data: {
        userId,
        key: `custom_${randomUUID().replace(/-/g, '')}`,
        title,
        titleOverridden: true,
        color,
        icon,
        sortOrder,
        isSystem: false,
      },
    });
  });
  return toLifeAreaView(row);
}

export async function updateLifeArea(
  userId: string,
  id: string,
  body: unknown,
  db: PrismaClient = prisma
): Promise<LifeAreaView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  const title = body.title === undefined ? undefined : parseLifeAreaTitle(body.title);
  const color = body.color === undefined ? undefined : parseLifeAreaColor(body.color);
  const icon = body.icon === undefined ? undefined : parseLifeAreaIcon(body.icon);
  if (title === undefined && color === undefined && icon === undefined) {
    throw new TimeTrackingRuleError('LIFE_AREA_TITLE_REQUIRED');
  }

  const row = await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const current = await requireOwnedArea(tx, userId, id);
    const areas = await initializeDefaultLifeAreas(userId, tx);
    if (title !== undefined && lifeAreaTitleTaken(nameSources(areas), title, current.id)) {
      throw new TimeTrackingRuleError('LIFE_AREA_TITLE_TAKEN');
    }
    return tx.lifeArea.update({
      where: { id: current.id },
      data: {
        ...(title === undefined ? {} : { title, titleOverridden: true }),
        ...(color === undefined ? {} : { color }),
        ...(icon === undefined ? {} : { icon }),
      },
    });
  });
  return toLifeAreaView(row);
}

export async function archiveLifeArea(userId: string, id: string, db: PrismaClient = prisma): Promise<LifeAreaView> {
  try {
    const row = await db.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const current = await requireOwnedArea(tx, userId, id);
      if (current.archivedAt) return current;
      if (current.isSystem && current.key === 'OTHER') throw new TimeTrackingRuleError('LIFE_AREA_PROTECTED');
      const active = await tx.timeEntry.findFirst({
        where: { userId, lifeAreaId: current.id, endedAt: null, deletedAt: null },
        select: { id: true },
      });
      if (active) throw new TimeTrackingRuleError('LIFE_AREA_IN_USE');
      return tx.lifeArea.update({
        where: { id: current.id },
        data: { archivedAt: new Date() },
      });
    });
    return toLifeAreaView(row);
  } catch (error) {
    if (isTimeTrackingRuleError(error)) throw error;
    throw error;
  }
}

export async function restoreLifeArea(userId: string, id: string, db: PrismaClient = prisma): Promise<LifeAreaView> {
  const row = await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const current = await requireOwnedArea(tx, userId, id);
    if (!current.archivedAt) return current;
    return tx.lifeArea.update({
      where: { id: current.id },
      data: { archivedAt: null },
    });
  });
  return toLifeAreaView(row);
}
