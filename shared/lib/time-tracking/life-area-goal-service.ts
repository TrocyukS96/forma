import 'server-only';

import { addCalendarDays, calendarDateOfInstant, mondayOfCalendarWeek } from '@/shared/lib/planner/calendar-date';
import { prisma } from '@/shared/lib/db';
import { trackedLifeAreaMs } from '@/shared/lib/time-tracking/analytics-service';
import { parseGoalActive, parseGoalBounds } from '@/shared/lib/time-tracking/life-area-goal-rules';
import {
  weeklyGoalStatus,
  type LifeAreaGoalList,
  type LifeAreaGoalView,
} from '@/shared/lib/time-tracking/life-area-goal-progress';
import { parseTimeZone } from '@/shared/lib/time-tracking/time-entry-rules';
import { TimeTrackingRuleError } from '@/shared/lib/time-tracking/time-tracking-error';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prismaCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return null;
}

function parseLifeAreaId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 64) {
    throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  }
  return value.trim();
}

async function requireOwnedArea(userId: string, lifeAreaId: string) {
  const area = await prisma.lifeArea.findFirst({
    where: { id: lifeAreaId, userId },
    select: { id: true },
  });
  if (!area) throw new TimeTrackingRuleError('LIFE_AREA_NOT_FOUND');
  return area;
}

export async function listLifeAreaGoals(userId: string, timeZoneValue: unknown, now = new Date()): Promise<LifeAreaGoalList> {
  const timeZone = parseTimeZone(timeZoneValue);
  const today = calendarDateOfInstant(now, timeZone);
  if (!today) throw new TimeTrackingRuleError('INVALID_TIME_ZONE');
  const weekFrom = mondayOfCalendarWeek(today);
  const weekTo = addCalendarDays(weekFrom, 6);

  const [goals, tracked] = await Promise.all([
    prisma.lifeAreaTimeGoal.findMany({
      where: { userId },
      include: {
        lifeArea: {
          select: { id: true, key: true, title: true, titleOverridden: true, color: true, icon: true, archivedAt: true },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    trackedLifeAreaMs(userId, weekFrom, today, timeZone, now),
  ]);

  return {
    serverNow: now.toISOString(),
    timeZone,
    week: { dateFrom: weekFrom, dateTo: weekTo, through: today },
    goals: goals.map((goal) => toView(goal, tracked.get(goal.lifeAreaId) ?? 0)),
  };
}

export async function createLifeAreaGoal(userId: string, body: unknown, now = new Date()): Promise<LifeAreaGoalView> {
  if (!isRecord(body)) throw new TimeTrackingRuleError('GOAL_BOUNDS_REQUIRED');
  const lifeAreaId = parseLifeAreaId(body.lifeAreaId);
  const bounds = parseGoalBounds(body.minSeconds, body.maxSeconds);
  const isActive = parseGoalActive(body.isActive, true);
  await requireOwnedArea(userId, lifeAreaId);

  try {
    const goal = await prisma.lifeAreaTimeGoal.create({
      data: { userId, lifeAreaId, ...bounds, isActive },
      include: {
        lifeArea: {
          select: { id: true, key: true, title: true, titleOverridden: true, color: true, icon: true, archivedAt: true },
        },
      },
    });
    return toView(goal, 0);
  } catch (error) {
    const code = prismaCode(error);
    if (code === 'P2002' || (error instanceof Error && error.message.includes('Unique constraint'))) {
      throw new TimeTrackingRuleError('GOAL_ALREADY_EXISTS');
    }
    throw error;
  }
}

export async function updateLifeAreaGoal(userId: string, id: string, body: unknown): Promise<LifeAreaGoalView> {
  if (!isRecord(body) || !id) throw new TimeTrackingRuleError('GOAL_NOT_FOUND');
  const current = await prisma.lifeAreaTimeGoal.findFirst({ where: { id, userId } });
  if (!current) throw new TimeTrackingRuleError('GOAL_NOT_FOUND');

  const bounds = parseGoalBounds(
    'minSeconds' in body ? body.minSeconds : current.minSeconds,
    'maxSeconds' in body ? body.maxSeconds : current.maxSeconds
  );
  const isActive = 'isActive' in body ? parseGoalActive(body.isActive, current.isActive) : current.isActive;
  const goal = await prisma.lifeAreaTimeGoal.update({
    where: { id: current.id },
    data: { ...bounds, isActive },
    include: {
      lifeArea: {
        select: { id: true, key: true, title: true, titleOverridden: true, color: true, icon: true, archivedAt: true },
      },
    },
  });
  return toView(goal, 0);
}

export async function deleteLifeAreaGoal(userId: string, id: string): Promise<void> {
  const deleted = await prisma.lifeAreaTimeGoal.deleteMany({ where: { id, userId } });
  if (deleted.count !== 1) throw new TimeTrackingRuleError('GOAL_NOT_FOUND');
}

function toView(
  goal: {
    id: string;
    lifeAreaId: string;
    minSeconds: number | null;
    maxSeconds: number | null;
    isActive: boolean;
    lifeArea: {
      id: string;
      key: string;
      title: string;
      titleOverridden: boolean;
      color: string;
      icon: string;
      archivedAt: Date | null;
    };
  },
  trackedMs: number
): LifeAreaGoalView {
  const archived = goal.lifeArea.archivedAt != null;
  const participates = goal.isActive && !archived;
  const safeTracked = Number.isFinite(trackedMs) ? Math.max(0, trackedMs) : 0;
  return {
    id: goal.id,
    lifeAreaId: goal.lifeAreaId,
    minSeconds: goal.minSeconds,
    maxSeconds: goal.maxSeconds,
    isActive: goal.isActive,
    participates,
    trackedMs: safeTracked,
    status: participates
      ? weeklyGoalStatus({
          trackedMs: safeTracked,
          minMs: goal.minSeconds == null ? null : goal.minSeconds * 1000,
          maxMs: goal.maxSeconds == null ? null : goal.maxSeconds * 1000,
          weekFinished: false,
        })
      : null,
    lifeArea: {
      id: goal.lifeArea.id,
      key: goal.lifeArea.key,
      title: goal.lifeArea.title,
      titleOverridden: goal.lifeArea.titleOverridden,
      color: goal.lifeArea.color,
      icon: goal.lifeArea.icon,
      archivedAt: goal.lifeArea.archivedAt?.toISOString() ?? null,
    },
  };
}
