import { describe, expect, it, vi } from 'vitest';

import {
  computeLocalDayFocusSeconds,
  selectDailyReviewTasks,
} from '@/features/daily-review/dailyReviewUtils';
import { en } from '@/i18n/en';
import { vi as viDict } from '@/i18n/vi';
import {
  foldVietnamese,
  formatLocalIsoDate,
  parseSmartTaskInput,
} from '@/lib/smartTaskParser';
import type { TaskItem, TimeBlock, TimeEntry } from '@/lib/types';
import {
  DEFAULT_SAVED_VIEW_FILTERS,
  detectSavedViewBrokenRefs,
  matchesDuePreset,
} from '@/stores/useSavedViewsStore';
import {
  canUseSplitView,
  clampSplitRatio,
} from '@/stores/useSplitViewStore';
import {
  MAX_UNDO_STEPS,
  useUndoStore,
  type UndoExecutor,
} from '@/stores/useUndoStore';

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

describe('v0.1.7 smartTaskParser', () => {
  const labels = [
    { id: 'lbl-bug', name: 'Bug', color: '#e5484d' },
    { id: 'lbl-ui', name: 'Giao diện', color: '#3b82f6' },
  ];
  const projects = [
    { id: 'p-ferro', name: 'Ferro Board', key: 'FB' },
  ];
  // Local 2026-12-31 00:30:00 (would be 2026-12-30 UTC in +07:00!)
  const earlyMorningLocal = new Date(2026, 11, 31, 0, 30, 0);

  it('parses Vietnamese accented & unaccented dates, priorities, labels, and projects', () => {
    const r1 = parseSmartTaskInput('Fix UI ngày mai !high #Bug', {
      referenceNow: earlyMorningLocal,
      labels,
      projects,
    });
    expect(r1.cleanTitle).toBe('Fix UI');
    expect(r1.dueDate).toBe('2027-01-01');
    expect(r1.priority).toBe('high');
    expect(r1.labelIds).toEqual(['lbl-bug']);

    const r2 = parseSmartTaskInput('bao cao hom nay !1 #giao-dien'.replace('#giao-dien', '#giaodien'), {
      referenceNow: earlyMorningLocal,
      labels,
    });
    expect(r2.dueDate).toBe('2026-12-31');
    expect(r2.priority).toBe('urgent');
    expect(r2.cleanTitle).toContain('bao cao');

    const r3 = parseSmartTaskInput('hop tuan sau @FB', {
      referenceNow: earlyMorningLocal,
      projects,
    });
    expect(r3.dueDate).toBe('2027-01-07');
    expect(r3.projectId).toBe('p-ferro');
    expect(r3.cleanTitle).toBe('hop');
  });

  it('parses English dates and weekday tokens (t2..t7, cn, mon..sun)', () => {
    const today = parseSmartTaskInput('Ship patch today !low', {
      referenceNow: earlyMorningLocal,
    });
    expect(today.dueDate).toBe('2026-12-31');
    expect(today.priority).toBe('low');

    const tmr = parseSmartTaskInput('Demo tomorrow', {
      referenceNow: earlyMorningLocal,
    });
    expect(tmr.dueDate).toBe('2027-01-01');

    // 2026-12-31 is Thursday (day=4). Next Monday (day=1) is 2027-01-04 (+4 days).
    const mon = parseSmartTaskInput('Sync t2', {
      referenceNow: earlyMorningLocal,
    });
    expect(mon.dueDate).toBe('2027-01-04');
  });

  it('does NOT falsely match #12 in "Review PR #12" as a label', () => {
    const res = parseSmartTaskInput('Review PR #12', {
      referenceNow: earlyMorningLocal,
      labels,
    });
    expect(res.labelIds).toEqual([]);
    expect(res.cleanTitle).toBe('Review PR #12');
    expect(res.tokens).toHaveLength(0);
  });

  it('uses local timezone date at 00:30 instead of UTC shift', () => {
    expect(formatLocalIsoDate(earlyMorningLocal)).toBe('2026-12-31');
    expect(foldVietnamese('Báo cáo Đường dẫn')).toBe('bao cao duong dan');
  });

  it('keeps suppressed token verbatim in cleanTitle', () => {
    const initial = parseSmartTaskInput('Fix UI tomorrow !high', {
      referenceNow: earlyMorningLocal,
    });
    const prioTok = initial.tokens.find((tok) => tok.kind === 'priority')!;
    const after = parseSmartTaskInput('Fix UI tomorrow !high', {
      referenceNow: earlyMorningLocal,
      suppressedTokenIds: [prioTok.id],
    });
    expect(after.priority).toBeNull();
    expect(after.dueDate).toBe('2027-01-01');
    expect(after.cleanTitle).toBe('Fix UI !high');
  });
});

describe('v0.1.7 useUndoStore (Delta + CAS Guard + Batch)', () => {
  function createMockExecutor(tasksMap: Map<string, TaskItem>) {
    const updateTask = vi.fn(async (task: TaskItem, _isUndoRedo: boolean) => {
      tasksMap.set(task.id, task);
      return task;
    });
    const moveTask = vi.fn(async (id: string, laneId: string, _idx: number, _isUndoRedo: boolean) => {
      const cur = tasksMap.get(id)!;
      const next = { ...cur, lane_id: laneId };
      tasksMap.set(id, next);
      return next;
    });
    const executor: UndoExecutor = {
      getTask: async (id) => tasksMap.get(id) ?? null,
      updateTask,
      moveTask,
      setTaskLabels: async (id, labelIds) => {
        const cur = tasksMap.get(id)!;
        const next = { ...cur, label_ids: labelIds };
        tasksMap.set(id, next);
        return next;
      },
      archiveTask: async (id) => tasksMap.get(id),
      restoreTask: async (id) => tasksMap.get(id),
      cancelScheduledTaskDelete: async (id) => tasksMap.get(id),
      scheduleTaskDelete: async (id) => tasksMap.get(id),
      createTask: async () => null,
      deleteTask: async () => {},
      upsertTimeBlock: async (b: TimeBlock) => b,
      deleteTimeBlock: async () => {},
    };
    return { executor, updateTask, moveTask };
  }

  it('caps history at MAX_UNDO_STEPS (25) and clears cleanly', () => {
    const store = useUndoStore.getState();
    store.clear();
    for (let i = 0; i < 30; i++) {
      store.push({
        label: `step-${i}`,
        operations: [
          {
            kind: 'task-fields',
            taskId: 't1',
            before: { title: `old-${i}` },
            after: { title: `new-${i}` },
          },
        ],
      });
    }
    expect(useUndoStore.getState().past).toHaveLength(MAX_UNDO_STEPS);
    expect(useUndoStore.getState().past[0].label).toBe('step-5');
    store.clear();
    expect(useUndoStore.getState().past).toHaveLength(0);
    expect(useUndoStore.getState().future).toHaveLength(0);
  });

  it('passes isUndoRedo=true and bundles compound operations into 1 step', async () => {
    useUndoStore.getState().clear();
    const t1 = makeTask({ id: 't1', priority: 'high' });
    const t2 = makeTask({ id: 't2', lane_id: 'lane-doing' });
    const map = new Map([
      ['t1', t1],
      ['t2', t2],
    ]);
    const { executor, updateTask, moveTask } = createMockExecutor(map);

    useUndoStore.getState().push({
      label: 'bulk update',
      operations: [
        { kind: 'task-fields', taskId: 't1', before: { priority: 'low' }, after: { priority: 'high' } },
        { kind: 'task-move', taskId: 't2', beforeLaneId: 'lane-todo', afterLaneId: 'lane-doing' },
      ],
    });

    const undoRes = await useUndoStore.getState().undo(executor);
    expect(undoRes.ok).toBe(true);
    expect(map.get('t1')?.priority).toBe('low');
    expect(map.get('t2')?.lane_id).toBe('lane-todo');
    expect(updateTask).toHaveBeenCalledWith(expect.anything(), true);
    expect(moveTask).toHaveBeenCalledWith('t2', 'lane-todo', 0, true);

    const redoRes = await useUndoStore.getState().redo(executor);
    expect(redoRes.ok).toBe(true);
    expect(map.get('t1')?.priority).toBe('high');
    expect(map.get('t2')?.lane_id).toBe('lane-doing');
  });

  it('aborts with cas-conflict without overwriting external edits', async () => {
    useUndoStore.getState().clear();
    const conflictSpy = vi.fn();
    useUndoStore.getState().setOnConflict(conflictSpy);

    const t1 = makeTask({ id: 't1', title: 'Updated externally by AI agent' });
    const map = new Map([['t1', t1]]);
    const { executor, updateTask } = createMockExecutor(map);

    useUndoStore.getState().push({
      label: 'rename',
      operations: [
        { kind: 'task-fields', taskId: 't1', before: { title: 'Old' }, after: { title: 'Mine' } },
      ],
    });

    const res = await useUndoStore.getState().undo(executor);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('cas-conflict');
    expect(conflictSpy).toHaveBeenCalledTimes(1);
    expect(updateTask).not.toHaveBeenCalled();
    expect(map.get('t1')?.title).toBe('Updated externally by AI agent');
    useUndoStore.getState().setOnConflict(null);
  });
});

describe('v0.1.7 dailyReviewUtils', () => {
  it('deduplicates overlapping focus sessions within local 00:00–23:59', () => {
    const now = new Date(2026, 11, 31, 15, 0, 0);
    const t09 = new Date(2026, 11, 31, 9, 0, 0).getTime();
    const t10 = new Date(2026, 11, 31, 10, 0, 0).getTime();
    const t0930 = new Date(2026, 11, 31, 9, 30, 0).getTime();
    const t1030 = new Date(2026, 11, 31, 10, 30, 0).getTime();
    const entries: TimeEntry[] = [
      { id: 'e1', task_id: 't1', started_at: t09, ended_at: t10, seconds: 3600, note: '' },
      { id: 'e2', task_id: 't2', started_at: t0930, ended_at: t1030, seconds: 3600, note: '' },
    ];
    // Union is 09:00–10:30 = 90 minutes = 5400 seconds (NOT 7200)
    expect(computeLocalDayFocusSeconds(entries, now)).toBe(5400);
  });

  it('excludes archived projects and recurring template tasks from rollover', () => {
    const now = new Date(2026, 11, 31, 18, 0, 0);
    const projects = [
      { id: 'p-active', archived: false },
      { id: 'p-arch', archived: true },
    ];
    const tasks = [
      makeTask({ id: 't-due', project_id: 'p-active', due_date: '2026-12-31' }),
      makeTask({ id: 't-rec', project_id: 'p-active', due_date: '2026-12-31' }),
      makeTask({ id: 't-arch', project_id: 'p-arch', due_date: '2026-12-31' }),
      makeTask({ id: 't-future', project_id: 'p-active', due_date: '2027-01-05' }),
      makeTask({
        id: 't-done',
        project_id: 'p-active',
        status: 'done',
        completed_at: new Date(2026, 11, 31, 12, 0, 0).getTime(),
      }),
    ];
    const result = selectDailyReviewTasks(
      tasks,
      projects,
      {
        't-rec': {
          taskId: 't-rec',
          frequency: 'daily',
          interval: 1,
          anchorDay: null,
          nextDueDate: '2027-01-01',
          lastGeneratedForCompletionAt: null,
        },
      },
      now,
    );
    expect(result.tasks.map((t) => t.id)).toEqual(['t-due']);
    expect(result.skippedRecurringCount).toBe(1);
    expect(result.completedTodayCount).toBe(1);
  });
});

describe('v0.1.7 Saved Views & Split View helpers', () => {
  it('evaluates relative due presets and detects broken references', () => {
    expect(matchesDuePreset('2026-12-31', 'today', '2026-12-31')).toBe(true);
    expect(matchesDuePreset('2026-12-30', 'overdue', '2026-12-31')).toBe(true);
    expect(matchesDuePreset('2027-01-05', 'next_7_days', '2026-12-31')).toBe(true);
    expect(matchesDuePreset(null, 'none', '2026-12-31')).toBe(true);

    const broken = detectSavedViewBrokenRefs(
      {
        id: 'sv1',
        name: 'Stale',
        icon: 'bookmark',
        projectId: 'missing-proj',
        layout: 'kanban',
        filters: { ...DEFAULT_SAVED_VIEW_FILTERS, labelId: 'missing-lbl' },
        createdAt: 0,
        updatedAt: 0,
      },
      [],
      [],
      [],
      [],
    );
    expect(broken.projectMissing).toBe(true);
    expect(broken.labelMissing).toBe(true);
    expect(broken.hasAny).toBe(true);
  });

  it('clamps split ratios and enforces 420px min-pane & 1000px viewport floor', () => {
    expect(canUseSplitView(999)).toBe(false);
    expect(canUseSplitView(1000)).toBe(true);
    expect(clampSplitRatio(0.1)).toBe(0.3);
    expect(clampSplitRatio(0.9)).toBe(0.7);
    // On a 1000px container, 420px minimum means [0.42, 0.58]
    expect(clampSplitRatio(0.3, 1000, 420)).toBe(0.42);
    expect(clampSplitRatio(0.7, 1000, 420)).toBe(0.58);
  });
});

describe('v0.1.7 i18n parity', () => {
  it('maintains identical EN and VI keys', () => {
    expect(Object.keys(viDict).sort()).toEqual(Object.keys(en).sort());
  });
});
