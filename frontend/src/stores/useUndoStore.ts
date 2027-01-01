import { create } from 'zustand';

import * as api from '@/lib/tauri';
import type { CascadeApplyItem, TaskItem, TimeBlock } from '@/lib/types';

export const MAX_UNDO_STEPS = 25;

export type TaskFieldDelta = Partial<
  Pick<
    TaskItem,
    'title' | 'notes' | 'priority' | 'kind' | 'due_date' | 'cycle_id' | 'module_id'
  >
>;

export type UndoOperation =
  | {
      kind: 'task-fields';
      taskId: string;
      before: TaskFieldDelta;
      after: TaskFieldDelta;
    }
  | {
      kind: 'task-move';
      taskId: string;
      beforeLaneId: string;
      afterLaneId: string;
      beforeStatus?: TaskItem['status'];
      afterStatus?: TaskItem['status'];
      beforeOrder?: number;
      afterOrder?: number;
    }
  | {
      kind: 'task-labels';
      taskId: string;
      beforeLabelIds: string[];
      afterLabelIds: string[];
    }
  | {
      kind: 'task-soft-delete';
      taskId: string;
    }
  | {
      kind: 'task-archive';
      taskId: string;
      wasArchived: boolean;
    }
  | {
      kind: 'task-create';
      taskId: string;
      laneId: string;
      title: string;
    }
  | {
      kind: 'timeblock-upsert';
      before: TimeBlock | null;
      after: TimeBlock;
    }
  | {
      kind: 'timeblock-delete';
      block: TimeBlock;
    }
  | {
      kind: 'gantt-cascade';
      shifts: Array<{
        taskId: string;
        beforeStart: string | null;
        beforeDue: string | null;
        afterStart: string | null;
        afterDue: string | null;
      }>;
    }
  | {
      kind: 'architect-commit';
      taskIds: string[];
    };

export interface UndoEntry {
  id: string;
  label: string;
  timestamp: number;
  operations: UndoOperation[];
}

export interface UndoExecutor {
  getTask: (id: string) => Promise<TaskItem | null>;
  updateTask: (task: TaskItem, isUndoRedo: boolean) => Promise<TaskItem | null>;
  moveTask: (
    id: string,
    laneId: string,
    index: number,
    isUndoRedo: boolean,
  ) => Promise<TaskItem | null>;
  setTaskLabels: (
    taskId: string,
    labelIds: string[],
    isUndoRedo: boolean,
  ) => Promise<TaskItem | null>;
  archiveTask: (id: string, isUndoRedo: boolean) => Promise<unknown>;
  restoreTask: (id: string, isUndoRedo: boolean) => Promise<unknown>;
  cancelScheduledTaskDelete: (id: string) => Promise<unknown>;
  scheduleTaskDelete: (id: string) => Promise<unknown>;
  createTask: (
    laneId: string,
    title: string,
    atTop: boolean,
    isUndoRedo: boolean,
  ) => Promise<TaskItem | null>;
  deleteTask: (id: string, isUndoRedo: boolean) => Promise<unknown>;
  upsertTimeBlock: (block: TimeBlock) => Promise<TimeBlock>;
  deleteTimeBlock: (id: string) => Promise<void>;
  applyGanttCascade?: (shifts: CascadeApplyItem[]) => Promise<void>;
  refreshAll?: () => Promise<void>;
}

export interface UndoApplyResult {
  ok: boolean;
  reason?: 'empty' | 'busy' | 'cas-conflict' | 'error';
  entry?: UndoEntry;
  error?: string;
}

const DEFAULT_EXECUTOR: UndoExecutor = {
  getTask: (id) => api.getTask(id),
  updateTask: (task, isUndoRedo) => api.updateTask(task, isUndoRedo),
  moveTask: (id, laneId, index, isUndoRedo) =>
    api.moveTask(id, laneId, index, isUndoRedo),
  setTaskLabels: (taskId, labelIds, isUndoRedo) =>
    api.setTaskLabels(taskId, labelIds, isUndoRedo),
  archiveTask: (id, isUndoRedo) => api.archiveTask(id, isUndoRedo),
  restoreTask: (id, isUndoRedo) => api.restoreTask(id, isUndoRedo),
  cancelScheduledTaskDelete: (id) => api.cancelScheduledTaskDelete(id),
  scheduleTaskDelete: (id) => api.scheduleTaskDelete(id),
  createTask: (laneId, title, atTop, isUndoRedo) =>
    api.createTask(laneId, title, atTop, isUndoRedo),
  deleteTask: (id, isUndoRedo) => api.deleteTask(id, isUndoRedo),
  upsertTimeBlock: (block) => api.upsertTimeBlock(block),
  deleteTimeBlock: (id) => api.deleteTimeBlock(id),
  applyGanttCascade: (shifts) => api.applyGanttCascade(shifts),
};

function arraysEqualUnordered(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

function valuesMatch(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if ((actual ?? null) === (expected ?? null)) return true;
  return false;
}

async function checkCasGuard(
  operations: UndoOperation[],
  direction: 'undo' | 'redo',
  executor: UndoExecutor,
): Promise<{ ok: boolean; tasks: Map<string, TaskItem> }> {
  const cached = new Map<string, TaskItem>();

  const loadTask = async (taskId: string) => {
    const existing = cached.get(taskId);
    if (existing) return existing;
    const loaded = await executor.getTask(taskId);
    if (loaded) cached.set(taskId, loaded);
    return loaded;
  };

  for (const op of operations) {
    if (op.kind === 'task-fields') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      const expected = direction === 'undo' ? op.after : op.before;
      for (const [key, expVal] of Object.entries(expected)) {
        const curVal = current[key as keyof TaskItem];
        if (!valuesMatch(curVal, expVal)) {
          return { ok: false, tasks: cached };
        }
      }
    } else if (op.kind === 'task-move') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      const expectedLane =
        direction === 'undo' ? op.afterLaneId : op.beforeLaneId;
      if (current.lane_id !== expectedLane) {
        return { ok: false, tasks: cached };
      }
      const expectedStatus =
        direction === 'undo' ? op.afterStatus : op.beforeStatus;
      if (expectedStatus && current.status !== expectedStatus) {
        return { ok: false, tasks: cached };
      }
    } else if (op.kind === 'task-labels') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      const expected =
        direction === 'undo' ? op.afterLabelIds : op.beforeLabelIds;
      if (!arraysEqualUnordered(current.label_ids, expected)) {
        return { ok: false, tasks: cached };
      }
    } else if (op.kind === 'task-soft-delete') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      if (direction === 'undo' && current.archived_at === null) {
        return { ok: false, tasks: cached };
      }
      if (direction === 'redo' && current.archived_at !== null) {
        return { ok: false, tasks: cached };
      }
    } else if (op.kind === 'task-archive') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      const isArchived = current.archived_at !== null;
      const expectedArchived =
        direction === 'undo' ? !op.wasArchived : op.wasArchived;
      if (isArchived !== expectedArchived) {
        return { ok: false, tasks: cached };
      }
    } else if (op.kind === 'task-create' && direction === 'undo') {
      const current = await loadTask(op.taskId);
      if (!current) return { ok: false, tasks: cached };
      if (current.title !== op.title) {
        return { ok: false, tasks: cached };
      }
    } else if (op.kind === 'gantt-cascade') {
      for (const s of op.shifts) {
        const current = await loadTask(s.taskId);
        if (!current) return { ok: false, tasks: cached };
        const expectedDue = direction === 'undo' ? s.afterDue : s.beforeDue;
        if (!valuesMatch(current.due_date, expectedDue)) {
          return { ok: false, tasks: cached };
        }
      }
    }
  }

  return { ok: true, tasks: cached };
}

async function executeOperations(
  operations: UndoOperation[],
  direction: 'undo' | 'redo',
  executor: UndoExecutor,
  cachedTasks: Map<string, TaskItem>,
): Promise<void> {
  const ordered = direction === 'undo' ? [...operations].reverse() : operations;

  for (const op of ordered) {
    if (op.kind === 'task-fields') {
      const base = cachedTasks.get(op.taskId) ?? (await executor.getTask(op.taskId));
      if (!base) continue;
      const patch = direction === 'undo' ? op.before : op.after;
      const updated = await executor.updateTask({ ...base, ...patch }, true);
      if (updated) cachedTasks.set(op.taskId, updated);
    } else if (op.kind === 'task-move') {
      const targetLane =
        direction === 'undo' ? op.beforeLaneId : op.afterLaneId;
      const targetIndex =
        direction === 'undo' ? (op.beforeOrder ?? 0) : (op.afterOrder ?? 0);
      const moved = await executor.moveTask(op.taskId, targetLane, targetIndex, true);
      if (moved) cachedTasks.set(op.taskId, moved);
    } else if (op.kind === 'task-labels') {
      const targetLabels =
        direction === 'undo' ? op.beforeLabelIds : op.afterLabelIds;
      const updated = await executor.setTaskLabels(op.taskId, targetLabels, true);
      if (updated) cachedTasks.set(op.taskId, updated);
    } else if (op.kind === 'task-soft-delete') {
      if (direction === 'undo') {
        await executor.cancelScheduledTaskDelete(op.taskId);
      } else {
        await executor.scheduleTaskDelete(op.taskId);
      }
    } else if (op.kind === 'task-archive') {
      const shouldArchive =
        direction === 'undo' ? op.wasArchived : !op.wasArchived;
      if (shouldArchive) {
        await executor.archiveTask(op.taskId, true);
      } else {
        await executor.restoreTask(op.taskId, true);
      }
    } else if (op.kind === 'task-create') {
      if (direction === 'undo') {
        await executor.deleteTask(op.taskId, true);
      } else {
        await executor.createTask(op.laneId, op.title, false, true);
      }
    } else if (op.kind === 'timeblock-upsert') {
      if (direction === 'undo') {
        if (op.before) {
          await executor.upsertTimeBlock(op.before);
        } else {
          await executor.deleteTimeBlock(op.after.id);
        }
      } else {
        await executor.upsertTimeBlock(op.after);
      }
    } else if (op.kind === 'timeblock-delete') {
      if (direction === 'undo') {
        await executor.upsertTimeBlock(op.block);
      } else {
        await executor.deleteTimeBlock(op.block.id);
      }
    } else if (op.kind === 'gantt-cascade') {
      const batch: CascadeApplyItem[] = op.shifts.map((s) => ({
        taskId: s.taskId,
        startDate: direction === 'undo' ? s.beforeStart : s.afterStart,
        dueDate: direction === 'undo' ? s.beforeDue : s.afterDue,
      }));
      if (executor.applyGanttCascade) {
        await executor.applyGanttCascade(batch);
      } else {
        await api.applyGanttCascade(batch);
      }
    } else if (op.kind === 'architect-commit') {
      if (direction === 'undo') {
        await api.aiArchitectUndoCommit(op.taskIds);
      }
    }
  }
}

interface UndoStoreState {
  past: UndoEntry[];
  future: UndoEntry[];
  isApplying: boolean;
  onConflict: ((entry: UndoEntry) => void) | null;
  setOnConflict: (cb: ((entry: UndoEntry) => void) | null) => void;
  push: (entry: Omit<UndoEntry, 'id' | 'timestamp'>) => UndoEntry | null;
  undo: (executor?: UndoExecutor) => Promise<UndoApplyResult>;
  redo: (executor?: UndoExecutor) => Promise<UndoApplyResult>;
  undoEntryById: (
    entryId: string,
    executor?: UndoExecutor,
  ) => Promise<UndoApplyResult>;
  clear: () => void;
}

export const useUndoStore = create<UndoStoreState>((set, get) => ({
  past: [],
  future: [],
  isApplying: false,
  onConflict: null,

  setOnConflict: (cb) => set({ onConflict: cb }),

  push: (input) => {
    if (get().isApplying || input.operations.length === 0) return null;
    const entry: UndoEntry = {
      id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      label: input.label,
      operations: input.operations,
    };
    set((state) => ({
      past: [...state.past.slice(-(MAX_UNDO_STEPS - 1)), entry],
      future: [],
    }));
    return entry;
  },

  undo: async (executor = DEFAULT_EXECUTOR) => {
    const state = get();
    if (state.isApplying) return { ok: false, reason: 'busy' };
    const entry = state.past[state.past.length - 1];
    if (!entry) return { ok: false, reason: 'empty' };

    set({ isApplying: true });
    try {
      const cas = await checkCasGuard(entry.operations, 'undo', executor);
      if (!cas.ok) {
        set((s) => ({
          past: s.past.filter((e) => e.id !== entry.id),
          isApplying: false,
        }));
        get().onConflict?.(entry);
        return { ok: false, reason: 'cas-conflict', entry };
      }

      await executeOperations(entry.operations, 'undo', executor, cas.tasks);
      await executor.refreshAll?.();
      set((s) => ({
        past: s.past.slice(0, -1),
        future: [entry, ...s.future].slice(0, MAX_UNDO_STEPS),
        isApplying: false,
      }));
      return { ok: true, entry };
    } catch (err) {
      set({ isApplying: false });
      return {
        ok: false,
        reason: 'error',
        entry,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  redo: async (executor = DEFAULT_EXECUTOR) => {
    const state = get();
    if (state.isApplying) return { ok: false, reason: 'busy' };
    const entry = state.future[0];
    if (!entry) return { ok: false, reason: 'empty' };

    set({ isApplying: true });
    try {
      const cas = await checkCasGuard(entry.operations, 'redo', executor);
      if (!cas.ok) {
        set((s) => ({
          future: s.future.filter((e) => e.id !== entry.id),
          isApplying: false,
        }));
        get().onConflict?.(entry);
        return { ok: false, reason: 'cas-conflict', entry };
      }

      await executeOperations(entry.operations, 'redo', executor, cas.tasks);
      await executor.refreshAll?.();
      set((s) => ({
        future: s.future.slice(1),
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), entry],
        isApplying: false,
      }));
      return { ok: true, entry };
    } catch (err) {
      set({ isApplying: false });
      return {
        ok: false,
        reason: 'error',
        entry,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  undoEntryById: async (entryId, executor = DEFAULT_EXECUTOR) => {
    const state = get();
    if (state.isApplying) return { ok: false, reason: 'busy' };
    const entry = state.past.find((e) => e.id === entryId);
    if (!entry) return { ok: false, reason: 'empty' };

    set({ isApplying: true });
    try {
      const cas = await checkCasGuard(entry.operations, 'undo', executor);
      if (!cas.ok) {
        set((s) => ({
          past: s.past.filter((e) => e.id !== entry.id),
          isApplying: false,
        }));
        get().onConflict?.(entry);
        return { ok: false, reason: 'cas-conflict', entry };
      }

      await executeOperations(entry.operations, 'undo', executor, cas.tasks);
      await executor.refreshAll?.();
      set((s) => ({
        past: s.past.filter((e) => e.id !== entry.id),
        future: [entry, ...s.future].slice(0, MAX_UNDO_STEPS),
        isApplying: false,
      }));
      return { ok: true, entry };
    } catch (err) {
      set({ isApplying: false });
      return {
        ok: false,
        reason: 'error',
        entry,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  clear: () => set({ past: [], future: [], isApplying: false }),
}));
