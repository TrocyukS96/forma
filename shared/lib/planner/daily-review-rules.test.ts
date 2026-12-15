import { describe, expect, it } from 'vitest';
import { calendarDateOfInstant, zonedDayEnd, zonedDayStart } from '@/shared/lib/planner/calendar-date';
import {
  applyDailyPlanEvent,
  calendarDayPhase,
  completionPercentageOf,
  completionTone,
  dailyReviewStats,
  finalizeReviewTasks,
  isCompletedEarly,
  normalizeDailyReviewComment,
  normalizeDailyReviewReasons,
  shouldFinalizeReview,
  shouldRecordPlanChange,
  summarizeWeek,
  weekCalendarDayKeys,
  type ReviewTaskSnapshot,
  type ReviewTaskState,
} from '@/shared/lib/planner/daily-review-rules';
import { PlannerHttpError } from '@/shared/lib/planner/planner-error';

const NOW = '2026-12-07T15:00:00.000Z';
const TODAY = '2026-12-07';

function task(id: string, status: ReviewTaskState['status'] = 'PLANNED', sourceType: ReviewTaskState['sourceType'] = 'GLOBAL'): ReviewTaskState {
  return {
    sourceType,
    sourceTaskId: id,
    titleSnapshot: id,
    projectIdSnapshot: null,
    projectNameSnapshot: null,
    prioritySnapshot: 'medium',
    status,
    plannedAt: NOW,
    completedAt: status === 'COMPLETED' ? NOW : null,
    transferredAt: status === 'TRANSFERRED' ? NOW : null,
    transferredToDate: status === 'TRANSFERRED' ? '2026-12-08' : null,
    removedAt: status === 'REMOVED' ? NOW : null,
  };
}

function snapshot(id: string, sourceType: ReviewTaskSnapshot['sourceType'] = 'GLOBAL', title = id): ReviewTaskSnapshot {
  return {
    sourceType,
    sourceTaskId: id,
    titleSnapshot: title,
    projectIdSnapshot: sourceType === 'GLOBAL' ? 'project-1' : null,
    projectNameSnapshot: sourceType === 'GLOBAL' ? 'Приложение' : null,
    prioritySnapshot: 'high',
  };
}

describe('daily review statistics', () => {
  it('uses a neutral percentage when the day has no tasks', () => {
    expect(dailyReviewStats([])).toEqual({
      plannedCount: 0,
      completedCount: 0,
      incompleteCount: 0,
      transferredCount: 0,
      removedCount: 0,
      completionPercentage: null,
    });
    expect(completionTone(null)).toBe('empty');
  });

  it('counts a fully completed day as 100 percent', () => {
    const stats = dailyReviewStats([task('a', 'COMPLETED'), task('b', 'COMPLETED', 'LOCAL')]);
    expect(stats.completedCount).toBe(2);
    expect(stats.incompleteCount).toBe(0);
    expect(stats.completionPercentage).toBe(100);
    expect(completionTone(100)).toBe('complete');
  });

  it('counts a day with no completed tasks as zero', () => {
    const stats = dailyReviewStats([task('a'), task('b', 'INCOMPLETE')]);
    expect(stats).toMatchObject({ completedCount: 0, incompleteCount: 2, completionPercentage: 0 });
    expect(completionTone(0)).toBe('low');
  });

  it('rounds a partial day and keeps transferred and removed inside the incomplete count', () => {
    const stats = dailyReviewStats([
      task('done', 'COMPLETED'),
      task('done-2', 'COMPLETED'),
      task('moved', 'TRANSFERRED'),
      task('moved-2', 'TRANSFERRED'),
      task('dropped', 'REMOVED'),
    ]);
    expect(stats).toMatchObject({
      plannedCount: 5,
      completedCount: 2,
      incompleteCount: 3,
      transferredCount: 2,
      removedCount: 1,
      completionPercentage: 40,
    });
    expect(stats.transferredCount + stats.removedCount).toBe(stats.incompleteCount);
    expect(completionTone(40)).toBe('mid');
    expect(completionTone(69)).toBe('mid');
    expect(completionTone(70)).toBe('high');
  });

  it('rounds halves away from zero and never exceeds 100 percent', () => {
    expect(completionPercentageOf(1, 8)).toBe(13);
    expect(completionPercentageOf(1, 3)).toBe(33);
    expect(completionPercentageOf(2, 3)).toBe(67);
    expect(completionPercentageOf(5, 2)).toBe(100);
    expect(completionPercentageOf(0, 0)).toBeNull();
  });

  it('does not count the same task twice when it returns to the day', () => {
    let tasks = applyDailyPlanEvent([], { type: 'enter', task: snapshot('run'), completed: false, now: NOW });
    tasks = applyDailyPlanEvent(tasks, {
      type: 'leave',
      sourceType: 'GLOBAL',
      sourceTaskId: 'run',
      destinationDate: '2026-12-08',
      now: NOW,
    });
    tasks = applyDailyPlanEvent(tasks, { type: 'enter', task: snapshot('run'), completed: true, now: NOW });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ status: 'COMPLETED', transferredToDate: null, removedAt: null });
    expect(dailyReviewStats(tasks).completedCount).toBe(1);
    expect(dailyReviewStats(tasks).transferredCount).toBe(0);
  });
});

describe('daily review task history', () => {
  it('completes a task on the day it was planned', () => {
    const tasks = applyDailyPlanEvent([task('english')], {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'english',
      now: NOW,
    });
    expect(tasks[0]).toMatchObject({ status: 'COMPLETED', completedAt: NOW });
  });

  it('does not create a completion on a day that never contained the task', () => {
    const tasks = applyDailyPlanEvent([], {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'future-task',
      now: NOW,
    });
    expect(tasks).toEqual([]);
  });

  it('keeps a transferred task in the source day and clears it when the task comes back', () => {
    let tasks = applyDailyPlanEvent([task('site')], {
      type: 'leave',
      sourceType: 'GLOBAL',
      sourceTaskId: 'site',
      destinationDate: '2026-12-08',
      now: NOW,
    });
    expect(tasks[0]).toMatchObject({ status: 'TRANSFERRED', transferredToDate: '2026-12-08' });
    expect(dailyReviewStats(tasks)).toMatchObject({ plannedCount: 1, completedCount: 0, transferredCount: 1 });

    tasks = applyDailyPlanEvent(tasks, { type: 'enter', task: snapshot('site', 'GLOBAL', 'Сайт'), completed: false, now: NOW });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].status).toBe('PLANNED');
  });

  it('does not record a move between days that have not started', () => {
    expect(shouldRecordPlanChange('2026-12-10', TODAY)).toBe(false);
    expect(shouldRecordPlanChange('2026-12-11', TODAY)).toBe(false);
    expect(shouldRecordPlanChange(null, TODAY)).toBe(false);
    expect(shouldRecordPlanChange(TODAY, TODAY)).toBe(true);
  });

  it('detaches an unfinished current-day task without rewriting a completed one', () => {
    const tasks = applyDailyPlanEvent(
      [task('done', 'COMPLETED'), task('open', 'PLANNED'), task('moved', 'TRANSFERRED')],
      { type: 'detach', sourceType: 'GLOBAL', sourceTaskId: 'open', now: NOW }
    );
    const completed = applyDailyPlanEvent(tasks, {
      type: 'detach',
      sourceType: 'GLOBAL',
      sourceTaskId: 'done',
      now: NOW,
    });
    expect(tasks.find((item) => item.sourceTaskId === 'open')?.status).toBe('REMOVED');
    expect(completed.find((item) => item.sourceTaskId === 'done')?.status).toBe('COMPLETED');
    expect(completed.find((item) => item.sourceTaskId === 'moved')?.status).toBe('TRANSFERRED');
    expect(dailyReviewStats(completed)).toMatchObject({
      plannedCount: 3,
      completedCount: 1,
      removedCount: 1,
      transferredCount: 1,
    });
  });

  it('marks a task moved from the current day back to the backlog as removed', () => {
    const tasks = applyDailyPlanEvent([task('docs', 'PLANNED', 'LOCAL')], {
      type: 'leave',
      sourceType: 'LOCAL',
      sourceTaskId: 'docs',
      destinationDate: null,
      now: NOW,
    });
    expect(tasks[0].status).toBe('REMOVED');
    expect(dailyReviewStats(tasks).removedCount).toBe(1);
  });

  it('keeps one record when a removed task is planned again and then completed', () => {
    let tasks = applyDailyPlanEvent([task('clients')], {
      type: 'remove',
      sourceType: 'GLOBAL',
      sourceTaskId: 'clients',
      now: NOW,
    });
    tasks = applyDailyPlanEvent(tasks, { type: 'enter', task: snapshot('clients'), completed: false, now: NOW });
    tasks = applyDailyPlanEvent(tasks, {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'clients',
      now: NOW,
    });
    expect(tasks).toHaveLength(1);
    expect(dailyReviewStats(tasks)).toMatchObject({
      plannedCount: 1,
      completedCount: 1,
      incompleteCount: 0,
      removedCount: 0,
    });
  });

  it('reopens a task before the day ends and ignores that reopen after the day is closed', () => {
    const completed = applyDailyPlanEvent([task('run')], {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'run',
      now: NOW,
    });
    const reopened = applyDailyPlanEvent(completed, { type: 'reopen', sourceType: 'GLOBAL', sourceTaskId: 'run' });
    expect(reopened[0]).toMatchObject({ status: 'PLANNED', completedAt: null });

    const closed = applyDailyPlanEvent(
      completed,
      { type: 'reopen', sourceType: 'GLOBAL', sourceTaskId: 'run' },
      'CLOSED'
    );
    expect(closed[0].status).toBe('COMPLETED');
  });

  it('keeps the frozen title and completion when later events target a closed day', () => {
    const closed = [task('app', 'COMPLETED')];
    expect(
      applyDailyPlanEvent(closed, { type: 'rename', sourceType: 'GLOBAL', sourceTaskId: 'app', title: 'Новое' }, 'CLOSED')
    ).toEqual(closed);
    expect(
      applyDailyPlanEvent(
        closed,
        { type: 'remove', sourceType: 'GLOBAL', sourceTaskId: 'app', now: '2026-12-09T12:00:00.000Z' },
        'CLOSED'
      )
    ).toEqual(closed);
  });

  it('does not complete a task that already left the plan', () => {
    const tasks = applyDailyPlanEvent([task('site', 'TRANSFERRED')], {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'site',
      now: NOW,
    });
    expect(tasks[0].status).toBe('TRANSFERRED');
  });

  it('is idempotent when the same task is completed twice', () => {
    const once = applyDailyPlanEvent([task('run')], {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'run',
      now: NOW,
    });
    const twice = applyDailyPlanEvent(once, {
      type: 'complete',
      sourceType: 'GLOBAL',
      sourceTaskId: 'run',
      now: '2026-12-07T18:00:00.000Z',
    });
    expect(twice[0].completedAt).toBe(NOW);
    expect(dailyReviewStats(twice).completedCount).toBe(1);
  });

  it('marks a completion earlier than the planned day', () => {
    expect(isCompletedEarly('2026-12-06T18:00:00.000Z', '2026-12-07', 'UTC')).toBe(true);
    expect(isCompletedEarly(NOW, '2026-12-07', 'UTC')).toBe(false);
  });
});

describe('daily review finalization', () => {
  it('finalizes only a day that is already over', () => {
    expect(calendarDayPhase('2026-12-06', TODAY)).toBe('past');
    expect(calendarDayPhase(TODAY, TODAY)).toBe('current');
    expect(calendarDayPhase('2026-12-08', TODAY)).toBe('future');
    expect(shouldFinalizeReview('2026-12-06', TODAY)).toBe(true);
    expect(shouldFinalizeReview(TODAY, TODAY)).toBe(false);
    expect(shouldFinalizeReview('2026-12-08', TODAY)).toBe(false);
  });

  it('turns unfinished planned tasks into incomplete and leaves the rest untouched', () => {
    const finalized = finalizeReviewTasks([
      task('done', 'COMPLETED'),
      task('open'),
      task('moved', 'TRANSFERRED'),
      task('dropped', 'REMOVED'),
    ]);
    expect(finalized.map((item) => item.status)).toEqual(['COMPLETED', 'INCOMPLETE', 'TRANSFERRED', 'REMOVED']);
    expect(finalizeReviewTasks(finalized)).toEqual(finalized);
    expect(dailyReviewStats(finalized).completionPercentage).toBe(25);
  });

  it('finalizes several past days independently', () => {
    const monday = finalizeReviewTasks([task('a'), task('b', 'COMPLETED')]);
    const tuesday = finalizeReviewTasks([task('c', 'COMPLETED'), task('d', 'COMPLETED'), task('e')]);
    expect(dailyReviewStats(monday).completionPercentage).toBe(50);
    expect(dailyReviewStats(tuesday).completionPercentage).toBe(67);
  });
});

describe('daily review calendar boundaries', () => {
  it('keeps week days stable across Sunday, month, and year boundaries', () => {
    expect(weekCalendarDayKeys('2026-12-28T00:00:00.000Z', '2027-01-03T23:59:59.999Z', 'UTC')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(calendarDayPhase('2026-12-31', '2027-01-01')).toBe('past');
    expect(calendarDayPhase('2027-01-01', '2026-12-31')).toBe('future');
  });

  it('treats midnight in the user timezone as the next day', () => {
    const zone = 'Pacific/Auckland';
    const end = zonedDayEnd('2026-12-07', zone);
    const next = zonedDayStart('2026-12-08', zone);
    expect(calendarDateOfInstant(end, zone)).toBe('2026-12-07');
    expect(calendarDateOfInstant(next, zone)).toBe('2026-12-08');
    expect(shouldFinalizeReview('2026-12-07', calendarDateOfInstant(next, zone) ?? '')).toBe(true);
    expect(shouldFinalizeReview('2026-12-07', calendarDateOfInstant(end, zone) ?? '')).toBe(false);
  });

  it('does not treat a fixed 24 hour step as the day boundary across DST', () => {
    const zone = 'America/New_York';
    const start = zonedDayStart('2026-03-08', zone);
    const end = zonedDayEnd('2026-03-08', zone);
    const next = zonedDayStart('2026-03-09', zone);
    expect(end.getTime() - start.getTime()).toBeLessThan(24 * 60 * 60 * 1000);
    expect(calendarDateOfInstant(end, zone)).toBe('2026-03-08');
    expect(calendarDateOfInstant(next, zone)).toBe('2026-03-09');
    expect(calendarDateOfInstant(new Date(start.getTime() + 24 * 60 * 60 * 1000), zone)).toBe('2026-03-09');

    const fallStart = zonedDayStart('2026-11-01', zone);
    const fallEnd = zonedDayEnd('2026-11-01', zone);
    expect(fallEnd.getTime() - fallStart.getTime()).toBeGreaterThan(24 * 60 * 60 * 1000);
    expect(calendarDateOfInstant(fallEnd, zone)).toBe('2026-11-01');
  });

  it('resolves the same instant to different calendar days for the client and server zones', () => {
    const instant = new Date('2026-12-08T22:30:00.000Z');
    expect(calendarDateOfInstant(instant, 'UTC')).toBe('2026-12-08');
    expect(calendarDateOfInstant(instant, 'Pacific/Auckland')).toBe('2026-12-09');
    expect(calendarDateOfInstant(instant, 'America/New_York')).toBe('2026-12-08');
    expect(calendarDayPhase('2026-12-08', calendarDateOfInstant(instant, 'Pacific/Auckland') ?? '')).toBe('past');
    expect(calendarDayPhase('2026-12-08', calendarDateOfInstant(instant, 'UTC') ?? '')).toBe('current');
  });
});

describe('daily review comments and week summary', () => {
  it('accepts an empty comment and rejects a comment that is too long', () => {
    expect(normalizeDailyReviewComment('')).toBe('');
    expect(normalizeDailyReviewComment('Завтра оставлю резерв.')).toContain('резерв');
    expect(() => normalizeDailyReviewComment('a'.repeat(5001))).toThrow(PlannerHttpError);
    expect(() => normalizeDailyReviewComment(12)).toThrow(PlannerHttpError);
  });

  it('keeps several reasons, drops duplicates, and rejects unknown codes', () => {
    expect(normalizeDailyReviewReasons(['OVERPLANNING', 'LOW_ENERGY', 'OVERPLANNING'])).toEqual([
      'OVERPLANNING',
      'LOW_ENERGY',
    ]);
    expect(normalizeDailyReviewReasons([])).toEqual([]);
    expect(() => normalizeDailyReviewReasons(['NOT_A_REASON'])).toThrow(PlannerHttpError);
    expect(() => normalizeDailyReviewReasons('OVERPLANNING')).toThrow(PlannerHttpError);
  });

  it('weights the week by tasks and skips future, empty, and unavailable days', () => {
    const summary = summarizeWeek([
      { date: '2026-12-07', phase: 'past', historicalDataAvailable: true, plannedCount: 5, completedCount: 2, incompleteCount: 3, hasComment: true },
      { date: '2026-12-08', phase: 'past', historicalDataAvailable: true, plannedCount: 10, completedCount: 9, incompleteCount: 1, hasComment: false },
      { date: '2026-12-09', phase: 'past', historicalDataAvailable: true, plannedCount: 0, completedCount: 0, incompleteCount: 0, hasComment: false },
      { date: '2026-12-10', phase: 'past', historicalDataAvailable: false, plannedCount: null, completedCount: null, incompleteCount: null, hasComment: false },
      { date: '2026-12-11', phase: 'current', historicalDataAvailable: true, plannedCount: 4, completedCount: 1, incompleteCount: 3, hasComment: false },
      { date: '2026-12-12', phase: 'future', historicalDataAvailable: false, plannedCount: 6, completedCount: 0, incompleteCount: 6, hasComment: false },
    ]);
    expect(summary).toMatchObject({
      plannedCount: 15,
      completedCount: 11,
      incompleteCount: 4,
      completionPercentage: 73,
      historicalDayCount: 3,
      unavailableDayCount: 1,
      preliminary: true,
    });
  });

  it('does not turn a week without historical days into a zero score', () => {
    const summary = summarizeWeek([
      { date: '2026-12-07', phase: 'past', historicalDataAvailable: false, plannedCount: null, completedCount: null, incompleteCount: null, hasComment: false },
      { date: '2026-12-08', phase: 'current', historicalDataAvailable: true, plannedCount: 2, completedCount: 1, incompleteCount: 1, hasComment: false },
    ]);
    expect(summary.completionPercentage).toBeNull();
    expect(summary.plannedCount).toBe(0);
    expect(summary.preliminary).toBe(true);
  });
});
