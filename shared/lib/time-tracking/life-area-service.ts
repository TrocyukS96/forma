import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '@/shared/lib/db';
import { DEFAULT_LIFE_AREAS, LIFE_AREA_KEYS, type LifeAreaView } from '@/shared/lib/time-tracking/life-areas';

export type { LifeAreaView };

type TimeTrackingDb = PrismaClient | Prisma.TransactionClient;

function toLifeAreaView(row: {
  id: string;
  key: string;
  title: string;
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
    color: row.color,
    icon: row.icon,
    sortOrder: row.sortOrder,
    isSystem: row.isSystem,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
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
