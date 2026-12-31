import { describe, expect, it, vi } from 'vitest';

import {
  buildMoveAllOverdueToTodayOps,
  computeHomeTaskBuckets,
  computeSevenDaySparkline,
  computeTimelineWindow,
  countCompletedTodayLocal,
  pickActiveCycle,
} from '@/features/home/homeUtils';
import { en } from '@/i18n/en';
import { vi as viDict } from '@/i18n/vi';
import type { Cycle, TaskItem, TimeBlock } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';
import { useUndoStore, type UndoExecutor } from '@/stores/useUndoStore';

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: overrides.id ?? 't1',
    project_id: overrides.project_id ?? 'p1',
    lane_id: overrides.lane_id ?? 'lane-todo',
    number: overrides.number ?? 1,
    title: overrides.title ?? 'Sample task',
    notes: overrides.notes ?? '',
    status: overrides.status ?? 'todo',
    priority: overrides.priority ?? 'none',
    due_date: overrides.due_date ?? null,
    sort_order: overrides.sort_order ?? 0,
    created_at: overrides.created_at ?? 1000,
    completed_at: overrides.completed_at ?? null,
    commit_id: null,
    commit_date: null,
    label_ids: overrides.label_ids ?? [],
    kind: overrides.kind ?? 'task',
    cycle_id: overrides.cycle_id ?? null,
    module_id: overrides.module_id ?? null,
    archived_at: overrides.archived_at ?? null,
    agent: '',
    agent_session: '',
    parent_id: null,
  };
}

describe('v0.1.8 homeUtils — task grouping & filtering', () => {
  const projects = [
    { id: 'p1', archived: false },
    { id: 'p2', archived: false },
    { id: 'p-arch', archived: true },
  ];
  const today = '2026-12-31';
  const weekEnd = '2027-01-07';

  const sampleTasks: TaskItem[] = [
    makeTask({ id: 'od1', project_id: 'p1', number: 1, due_date: '2026-12-28', priority: 'high' }),
    makeTask({ id: 'od2', project_id: 'p2', number: 2, due_date: '2026-12-30', priority: 'urgent' }),
    makeTask({ id: 'td1', project_id: 'p1', number: 3, due_date: '2026-12-31', priority: 'medium' }),
    makeTask({ id: 'td2', project_id: 'p1', number: 4, due_date: '2026-12-31', status: 'doing', priority: 'high' }),
    makeTask({ id: 'wk1', project_id: 'p2', number: 5, due_date: '2027-01-02', priority: 'low' }),
    makeTask({ id: 'wk2', project_id: 'p1', number: 6, due_date: '2027-01-05', priority: 'high' }),
    makeTask({ id: 'undated', project_id: 'p2', number: 7, priority: 'medium' }),
    makeTask({ id: 'done1', project_id: 'p1', number: 8, status: 'done', due_date: '2026-12-31' }),
    makeTask({ id: 'arch-task', project_id: 'p-arch', number: 9, due_date: '2026-12-29' }),
    makeTask({ id: 'soft-arch', project_id: 'p1', number: 10, archived_at: 1234, due_date: '2026-12-29' }),
  ];

  it('buckets overdue, today, upcoming, week groups and excludes done/archived tasks', () => {
    const res = computeHomeTaskBuckets(sampleTasks, projects, {
      selectedProjectId: null,
      today,
      weekEnd,
    });

    expect(res.totalOpenCount).toBe(7);
    expect(res.projectOpenCounts).toEqual({ p1: 4, p2: 3 });
    expect(res.overdue.map((t) => t.id)).toEqual(['od1', 'od2']);
    expect(res.affectedOverdueProjects).toBe(2);
    expect(res.dueToday.map((t) => t.id)).toEqual(['td2', 'td1']);
    expect(res.upcomingThisWeek.map((t) => t.id)).toEqual(['wk1', 'wk2']);
    expect(res.weekGroups.map((g) => g.date)).toEqual([
      '2026-12-31',
      '2027-01-02',
      '2027-01-05',
    ]);
    expect(res.weekGroups[0].isToday).toBe(true);
    expect(res.topFocus).toHaveLength(3);
    // td2 (doing + dueToday + high) must be #1 focus
    expect(res.topFocus[0].id).toBe('td2');
  });

  it('keeps pre-filter project open counts when filtering to one project', () => {
    const res = computeHomeTaskBuckets(sampleTasks, projects, {
      selectedProjectId: 'p1',
      today,
      weekEnd,
    });

    expect(res.totalOpenCount).toBe(7);
    expect(res.projectOpenCounts).toEqual({ p1: 4, p2: 3 });
    expect(res.openTasks.every((t) => t.project_id === 'p1')).toBe(true);
    expect(res.overdue.map((t) => t.id)).toEqual(['od1']);
    expect(res.affectedOverdueProjects).toBe(1);
  });

  it('prioritizes pinned tasks into Top 3 Focus', () => {
    const res = computeHomeTaskBuckets(sampleTasks, projects, {
      selectedProjectId: null,
      today,
      weekEnd,
      pinnedTaskIds: new Set(['undated']),
    });
    expect(res.topFocus[0].id).toBe('undated');
  });
});

describe('v0.1.8 Move all to Today batch Undo + CAS Guard', () => {
  function createMockExecutor(tasksMap: Map<string, TaskItem>) {
    const updateTask = vi.fn(async (task: TaskItem, _isUndoRedo: boolean) => {
      tasksMap.set(task.id, task);
      return task;
    });
    const executor: UndoExecutor = {
      getTask: async (id) => tasksMap.get(id) ?? null,
      updateTask,
      moveTask: async (id) => tasksMap.get(id) ?? null,
      setTaskLabels: async (id) => tasksMap.get(id) ?? null,
      archiveTask: async () => undefined,
      restoreTask: async () => undefined,
      cancelScheduledTaskDelete: async () => undefined,
      scheduleTaskDelete: async () => undefined,
      createTask: async () => null,
      deleteTask: async () => undefined,
      upsertTimeBlock: async (b: TimeBlock) => b,
      deleteTimeBlock: async () => undefined,
    };
    return { executor, updateTask };
  }

  it('bundles all overdue reschedules into 1 undo step and restores original dates', async () => {
    useUndoStore.getState().clear();
    const t1 = makeTask({ id: 'od1', due_date: '2026-12-27' });
    const t2 = makeTask({ id: 'od2', due_date: '2026-12-29' });
    const { operations, updatedTasks } = buildMoveAllOverdueToTodayOps(
      [t1, t2],
      '2026-12-31',
    );

    expect(operations).toHaveLength(2);
    expect(updatedTasks.map((t) => t.due_date)).toEqual([
      '2026-12-31',
      '2026-12-31',
    ]);

    const map = new Map<string, TaskItem>(
      updatedTasks.map((t) => [t.id, t]),
    );
    const { executor, updateTask } = createMockExecutor(map);

    useUndoStore.getState().push({
      label: 'Move all to Today',
      operations,
    });

    const undoRes = await useUndoStore.getState().undo(executor);
    expect(undoRes.ok).toBe(true);
    expect(map.get('od1')?.due_date).toBe('2026-12-27');
    expect(map.get('od2')?.due_date).toBe('2026-12-29');
    expect(updateTask).toHaveBeenCalledWith(expect.anything(), true);

    const redoRes = await useUndoStore.getState().redo(executor);
    expect(redoRes.ok).toBe(true);
    expect(map.get('od1')?.due_date).toBe('2026-12-31');
    expect(map.get('od2')?.due_date).toBe('2026-12-31');
  });

  it('aborts batch undo with cas-conflict if one task was edited externally', async () => {
    useUndoStore.getState().clear();
    const t1 = makeTask({ id: 'od1', due_date: '2026-12-27' });
    const t2 = makeTask({ id: 'od2', due_date: '2026-12-29' });
    const { operations } = buildMoveAllOverdueToTodayOps([t1, t2], '2026-12-31');

    const map = new Map<string, TaskItem>([
      ['od1', { ...t1, due_date: '2026-12-31' }],
      ['od2', { ...t2, due_date: '2027-01-05' }], // external change
    ]);
    const { executor, updateTask } = createMockExecutor(map);

    useUndoStore.getState().push({ label: 'Move all to Today', operations });
    const res = await useUndoStore.getState().undo(executor);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('cas-conflict');
    expect(updateTask).not.toHaveBeenCalled();
    expect(map.get('od1')?.due_date).toBe('2026-12-31');
    expect(map.get('od2')?.due_date).toBe('2027-01-05');
  });
});

describe('v0.1.8 HomePomodoroCard focus store sync', () => {
  it('starts a focused task, ticks cleanly, pauses, resumes, resets, and switches presets', () => {
    const store = useFocusStore.getState();
    store.reset();
    store.setPreset(25, 5);
    expect(useFocusStore.getState().remainingSeconds).toBe(1500);

    store.setPreset(50, 10);
    expect(useFocusStore.getState().workMinutes).toBe(50);
    expect(useFocusStore.getState().remainingSeconds).toBe(3000);

    store.start('task-focus-1');
    expect(useFocusStore.getState().taskId).toBe('task-focus-1');
    expect(useFocusStore.getState().status).toBe('running');

    store.tick();
    store.tick();
    expect(useFocusStore.getState().remainingSeconds).toBe(2998);
    expect(useFocusStore.getState().elapsedWorkSeconds).toBe(2);

    store.pause();
    expect(useFocusStore.getState().status).toBe('paused');
    store.tick();
    expect(useFocusStore.getState().remainingSeconds).toBe(2998);

    store.resume();
    store.tick();
    expect(useFocusStore.getState().remainingSeconds).toBe(2997);

    store.reset();
    expect(useFocusStore.getState().status).toBe('idle');
    expect(useFocusStore.getState().remainingSeconds).toBe(3000);
  });
});

describe('v0.1.8 Pulse, Cycle & Timeline Window helpers', () => {
  it('computes 7-day sparkline ratios and local-day completed counts', () => {
    const now = new Date(2026, 11, 31, 16, 0, 0);
    const tasks = [
      makeTask({
        id: 'd1',
        status: 'done',
        completed_at: new Date(2026, 11, 31, 10, 0, 0).getTime(),
      }),
      makeTask({
        id: 'd2',
        status: 'done',
        completed_at: new Date(2026, 11, 31, 11, 0, 0).getTime(),
      }),
      makeTask({
        id: 'd3',
        status: 'done',
        completed_at: new Date(2026, 11, 29, 14, 0, 0).getTime(),
      }),
    ];

    expect(countCompletedTodayLocal(tasks, now)).toBe(2);

    const spark = computeSevenDaySparkline(tasks, null, 'en', now);
    expect(spark).toHaveLength(7);
    expect(spark[6].date).toBe('2026-12-31');
    expect(spark[6].isToday).toBe(true);
    expect(spark[6].count).toBe(2);
    expect(spark[6].ratio).toBe(1);
    expect(spark[4].date).toBe('2026-12-29');
    expect(spark[4].count).toBe(1);
    expect(spark[4].ratio).toBe(0.5);
  });

  it('picks active cycle and calculates completion percentage', () => {
    const cycles: Cycle[] = [
      { id: 'c-old', project_id: 'p1', name: 'Old', start_date: '2026-11-01', end_date: '2026-11-15', sort_order: 0 },
      { id: 'c-now', project_id: 'p1', name: 'Sprint 8', start_date: '2026-12-20', end_date: '2027-01-05', sort_order: 1 },
      { id: 'c-next', project_id: 'p1', name: 'Sprint 9', start_date: '2027-01-06', end_date: '2027-01-20', sort_order: 2 },
    ];
    const tasks = [
      makeTask({ id: 't1', cycle_id: 'c-now', status: 'done' }),
      makeTask({ id: 't2', cycle_id: 'c-now', status: 'done' }),
      makeTask({ id: 't3', cycle_id: 'c-now', status: 'doing' }),
      makeTask({ id: 't4', cycle_id: 'c-now', status: 'todo' }),
    ];
    const summary = pickActiveCycle(cycles, tasks, '2026-12-31');
    expect(summary?.cycle.id).toBe('c-now');
    expect(summary?.done).toBe(2);
    expect(summary?.total).toBe(4);
    expect(summary?.percent).toBe(50);
  });

  it('clamps 6-hour rolling timeline window cleanly across early morning and late night', () => {
    const morning = computeTimelineWindow(2);
    expect(morning.startHour).toBe(6);
    expect(morning.endHour).toBe(12);
    expect(morning.hours).toEqual([6, 7, 8, 9, 10, 11]);

    const afternoon = computeTimelineWindow(16);
    expect(afternoon.startHour).toBe(15);
    expect(afternoon.endHour).toBe(21);
    expect(afternoon.hours).toHaveLength(6);

    const late = computeTimelineWindow(23);
    expect(late.startHour).toBe(17);
    expect(late.endHour).toBe(23);
    expect(late.hours).toEqual([17, 18, 19, 20, 21, 22]);
  });
});

describe('v0.1.8 i18n parity', () => {
  it('keeps EN and VI keys strictly identical', () => {
    expect(Object.keys(viDict).sort()).toEqual(Object.keys(en).sort());
  });
});
