import { describe, expect, it } from 'vitest';

import {
  buildTableColumns,
  computeColumnAggregation,
  DEFAULT_TABLE_CONFIG,
  flattenGroupedRows,
  getVirtualSlice,
  isImeComposingEvent,
  moveActiveCell,
} from '@/features/table/tableEngine';
import type { CustomFieldDef, CustomFieldValue, TaskItem } from '@/lib/types';

function makeTask(i: number, status: TaskItem['status'] = i % 4 === 0 ? 'done' : 'todo'): TaskItem {
  return {
    id: `t-${i}`,
    project_id: 'p1',
    lane_id: 'l1',
    number: i + 1,
    title: `Task ${i}`,
    notes: '',
    status,
    priority: i % 2 === 0 ? 'high' : 'low',
    due_date: null,
    sort_order: i,
    created_at: 1,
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

describe('v1.2.0 Stage 2 — Virtual Table Engine', () => {
  it('computes sum, avg, min, max, count, and completion_pct accurately', () => {
    const cf: CustomFieldDef = {
      id: 'cf-cost',
      projectId: 'p1',
      name: 'Cost',
      fieldType: 'currency',
      optionsJson: '[]',
      position: 0,
      showOnCard: false,
      createdAt: 1,
    };
    const cols = buildTableColumns([cf], DEFAULT_TABLE_CONFIG, {
      code: 'Code',
      title: 'Title',
      status: 'Status',
      priority: 'Priority',
      dueDate: 'Due',
      cycle: 'Cycle',
      labels: 'Labels',
    });
    const costCol = cols.find((c) => c.id === 'cf:cf-cost')!;
    const tasks = [makeTask(0, 'done'), makeTask(1, 'todo'), makeTask(2, 'todo'), makeTask(3, 'done')];
    const values: Record<string, CustomFieldValue[]> = {
      't-0': [{ taskId: 't-0', fieldId: 'cf-cost', valueText: null, valueNum: 100, valueJson: null, updatedAt: 1 }],
      't-1': [{ taskId: 't-1', fieldId: 'cf-cost', valueText: null, valueNum: 200, valueJson: null, updatedAt: 1 }],
      't-2': [{ taskId: 't-2', fieldId: 'cf-cost', valueText: null, valueNum: 300, valueJson: null, updatedAt: 1 }],
    };

    expect(computeColumnAggregation(tasks, costCol, 'sum', values)).toBe('600');
    expect(computeColumnAggregation(tasks, costCol, 'avg', values)).toBe('200');
    expect(computeColumnAggregation(tasks, costCol, 'min', values)).toBe('100');
    expect(computeColumnAggregation(tasks, costCol, 'max', values)).toBe('300');
    expect(computeColumnAggregation(tasks, costCol, 'count', values)).toBe('4');
    expect(computeColumnAggregation(tasks, costCol, 'completion_pct', values)).toBe('50%');
  });

  it('flattens and virtualizes 2,000+ grouped rows smoothly', () => {
    const tasks = Array.from({ length: 2200 }, (_, i) => makeTask(i));
    const rows = flattenGroupedRows(
      tasks,
      'status',
      new Set(),
      [],
      [],
      {},
      'None',
      { backlog: 'Backlog', todo: 'To Do', doing: 'Doing', done: 'Done' },
      { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low', none: 'None' },
    );
    expect(rows.length).toBeGreaterThan(2200);
    const slice = getVirtualSlice(3800, 600, rows.length);
    expect(slice.end - slice.start).toBeLessThan(60);
    expect(slice.totalHeight).toBe(rows.length * 38);
  });

  it('navigates across task rows skipping headers and guards Vietnamese IME composition', () => {
    const tasks = [makeTask(0, 'todo'), makeTask(1, 'done')];
    const rows = flattenGroupedRows(
      tasks,
      'status',
      new Set(),
      [],
      [],
      {},
      'None',
      { backlog: 'Backlog', todo: 'To Do', doing: 'Doing', done: 'Done' },
      { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low', none: 'None' },
    );
    const firstTaskIdx = rows.findIndex((r) => r.kind === 'task-row');
    const moved = moveActiveCell({ rowIndex: firstTaskIdx, colIndex: 0 }, 'down', rows, 5);
    expect(rows[moved.rowIndex].kind).toBe('task-row');
    expect(moved.rowIndex).toBeGreaterThan(firstTaskIdx);

    expect(isImeComposingEvent({ isComposing: true })).toBe(true);
    expect(isImeComposingEvent({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposingEvent({ keyCode: 229 })).toBe(true);
    expect(isImeComposingEvent({ isComposing: false, keyCode: 13 })).toBe(false);
  });
});
