import { describe, expect, it } from 'vitest';

import { useUndoStore, type UndoExecutor } from '@/stores/useUndoStore';
import type { CascadeApplyItem, TaskItem } from '@/lib/types';

function makeTask(id: string, dueDate: string | null): TaskItem {
  return {
    id,
    project_id: 'p1',
    lane_id: 'l1',
    number: 1,
    title: id,
    notes: '',
    status: 'todo',
    priority: 'none',
    due_date: dueDate,
    sort_order: 1,
    created_at: 0,
    completed_at: null,
    commit_id: null,
    commit_date: null,
    label_ids: [],
    kind: 'task',
    cycle_id: null,
    module_id: null,
    archived_at: null,
    agent: '',
    agent_session: '',
    parent_id: null,
  };
}

describe('v1.1.0 Stage 3: Gantt Auto-Cascade Atomic Undo & CAS Guard', () => {
  it('reverts and reapplies a multi-task cascade in 1 atomic undo step', async () => {
    useUndoStore.getState().clear();
    const db = new Map<string, TaskItem>([
      ['t1', makeTask('t1', '2027-01-10')],
      ['t2', makeTask('t2', '2027-01-14')],
    ]);
    let cascadeCalls = 0;

    const executor: UndoExecutor = {
      getTask: async (id) => db.get(id) ?? null,
      updateTask: async (task) => {
        db.set(task.id, task);
        return task;
      },
      moveTask: async () => null,
      setTaskLabels: async () => null,
      archiveTask: async () => {},
      restoreTask: async () => {},
      cancelScheduledTaskDelete: async () => {},
      scheduleTaskDelete: async () => {},
      createTask: async () => null,
      deleteTask: async () => {},
      upsertTimeBlock: async (b) => b,
      deleteTimeBlock: async () => {},
      applyGanttCascade: async (shifts: CascadeApplyItem[]) => {
        cascadeCalls += 1;
        for (const s of shifts) {
          const cur = db.get(s.taskId);
          if (cur) db.set(s.taskId, { ...cur, due_date: s.dueDate });
        }
      },
    };

    useUndoStore.getState().push({
      label: 'Cascade 2 tasks',
      operations: [
        {
          kind: 'gantt-cascade',
          shifts: [
            { taskId: 't1', beforeStart: '2027-01-04', beforeDue: '2027-01-07', afterStart: '2027-01-04', afterDue: '2027-01-10' },
            { taskId: 't2', beforeStart: '2027-01-08', beforeDue: '2027-01-11', afterStart: '2027-01-11', afterDue: '2027-01-14' },
          ],
        },
      ],
    });

    const undoRes = await useUndoStore.getState().undo(executor);
    expect(undoRes.ok).toBe(true);
    expect(cascadeCalls).toBe(1);
    expect(db.get('t1')?.due_date).toBe('2027-01-07');
    expect(db.get('t2')?.due_date).toBe('2027-01-11');

    const redoRes = await useUndoStore.getState().redo(executor);
    expect(redoRes.ok).toBe(true);
    expect(cascadeCalls).toBe(2);
    expect(db.get('t1')?.due_date).toBe('2027-01-10');
    expect(db.get('t2')?.due_date).toBe('2027-01-14');

    // Simulate external conflict -> CAS guard rejects undo safely
    db.set('t2', makeTask('t2', '2027-01-29'));
    const conflictRes = await useUndoStore.getState().undo(executor);
    expect(conflictRes.ok).toBe(false);
    expect(conflictRes.reason).toBe('cas-conflict');
    expect(db.get('t1')?.due_date).toBe('2027-01-10');
  });
});
