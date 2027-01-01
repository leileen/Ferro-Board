import type {
  CustomFieldDef,
  CustomFieldValue,
  Cycle,
  TableAggregationMode,
  TableViewConfig,
  TaskItem,
} from '@/lib/types';

export const TABLE_ROW_HEIGHT = 38;
export const TABLE_OVERSCAN = 10;

export interface TableColumnDef {
  id: string;
  label: string;
  width: number;
  minWidth: number;
  stickyLeft?: boolean;
  kind: 'system' | 'custom';
  systemKey?: 'code' | 'title' | 'status' | 'priority' | 'due_date' | 'cycle' | 'labels';
  customField?: CustomFieldDef;
  numeric?: boolean;
}

export type VirtualTableRow =
  | {
      kind: 'group-header';
      key: string;
      groupId: string;
      label: string;
      count: number;
      doneCount: number;
      collapsed: boolean;
      color?: string;
    }
  | {
      kind: 'task-row';
      key: string;
      groupId: string;
      task: TaskItem;
    }
  | {
      kind: 'group-footer';
      key: string;
      groupId: string;
      tasks: TaskItem[];
    };

export interface CellCoord {
  rowIndex: number; // index inside flattened rows (task-row)
  colIndex: number; // index inside visible columns
}

export const DEFAULT_TABLE_CONFIG: TableViewConfig = {
  groupBy: 'none',
  hiddenColumns: [],
  columnOrder: [],
  columnWidths: {},
  aggregations: {
    status: 'completion_pct',
    code: 'count',
  },
};

export function isImeComposingEvent(e: {
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
  keyCode?: number;
}): boolean {
  return Boolean(e.isComposing || e.nativeEvent?.isComposing || e.keyCode === 229);
}

export function buildTableColumns(
  customFieldDefs: CustomFieldDef[],
  config: TableViewConfig,
  labels: {
    code: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string;
    cycle: string;
    labels: string;
  },
): TableColumnDef[] {
  const base: TableColumnDef[] = [
    {
      id: 'code',
      label: labels.code,
      width: config.columnWidths.code ?? 96,
      minWidth: 72,
      stickyLeft: true,
      kind: 'system',
      systemKey: 'code',
    },
    {
      id: 'title',
      label: labels.title,
      width: config.columnWidths.title ?? 290,
      minWidth: 160,
      stickyLeft: true,
      kind: 'system',
      systemKey: 'title',
    },
    {
      id: 'status',
      label: labels.status,
      width: config.columnWidths.status ?? 128,
      minWidth: 96,
      kind: 'system',
      systemKey: 'status',
    },
    {
      id: 'priority',
      label: labels.priority,
      width: config.columnWidths.priority ?? 116,
      minWidth: 88,
      kind: 'system',
      systemKey: 'priority',
    },
    {
      id: 'due_date',
      label: labels.dueDate,
      width: config.columnWidths.due_date ?? 132,
      minWidth: 108,
      kind: 'system',
      systemKey: 'due_date',
    },
    {
      id: 'cycle',
      label: labels.cycle,
      width: config.columnWidths.cycle ?? 140,
      minWidth: 96,
      kind: 'system',
      systemKey: 'cycle',
    },
    {
      id: 'labels',
      label: labels.labels,
      width: config.columnWidths.labels ?? 168,
      minWidth: 104,
      kind: 'system',
      systemKey: 'labels',
    },
  ];

  const customCols: TableColumnDef[] = customFieldDefs.map((def) => {
    const colId = `cf:${def.id}`;
    const numeric =
      def.fieldType === 'number' ||
      def.fieldType === 'currency' ||
      def.fieldType === 'progress';
    return {
      id: colId,
      label: def.name,
      width: config.columnWidths[colId] ?? (def.fieldType === 'checkbox' ? 92 : 148),
      minWidth: 80,
      kind: 'custom',
      customField: def,
      numeric,
    };
  });

  const all = [...base, ...customCols];
  const orderIndex = new Map<string, number>();
  config.columnOrder.forEach((id, idx) => orderIndex.set(id, idx));

  const sticky = all.filter((c) => c.stickyLeft);
  const rest = all
    .filter((c) => !c.stickyLeft)
    .sort((a, b) => {
      const ia = orderIndex.get(a.id) ?? 9999;
      const ib = orderIndex.get(b.id) ?? 9999;
      return ia - ib;
    });

  return [...sticky, ...rest];
}

export function getCustomFieldValueForTask(
  customFieldValues: Record<string, CustomFieldValue[]>,
  taskId: string,
  fieldId: string,
): CustomFieldValue | undefined {
  const list = customFieldValues[taskId];
  if (!list) return undefined;
  return list.find((v) => v.fieldId === fieldId);
}

export function parseCustomFieldOptions(optionsJson: string): string[] {
  try {
    const parsed = JSON.parse(optionsJson || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item : String((item as { label?: string })?.label ?? '')))
      .filter((s) => s.trim().length > 0);
  } catch {
    return [];
  }
}

export function flattenGroupedRows(
  tasks: TaskItem[],
  groupBy: string,
  collapsedGroups: Set<string>,
  cycles: Cycle[],
  customFieldDefs: CustomFieldDef[],
  customFieldValues: Record<string, CustomFieldValue[]>,
  noneLabel: string,
  statusLabels: Record<string, string>,
  priorityLabels: Record<string, string>,
): VirtualTableRow[] {
  if (groupBy === 'none') {
    return tasks.map((task) => ({
      kind: 'task-row',
      key: `row:${task.id}`,
      groupId: '__all__',
      task,
    }));
  }

  const cycleById = new Map(cycles.map((c) => [c.id, c.name]));
  const buckets = new Map<string, { label: string; color?: string; tasks: TaskItem[] }>();

  const statusOrder = ['backlog', 'todo', 'doing', 'done'];
  const priorityOrder = ['urgent', 'high', 'medium', 'low', 'none'];
  const statusColor: Record<string, string> = {
    backlog: '#8d92ac',
    todo: '#6366f1',
    doing: '#0ea5e9',
    done: '#10b981',
  };
  const priorityColor: Record<string, string> = {
    urgent: '#e5484d',
    high: '#f76b15',
    medium: '#f5a524',
    low: '#3b82f6',
    none: '#8d92ac',
  };

  if (groupBy === 'status') {
    for (const s of statusOrder) {
      buckets.set(s, { label: statusLabels[s] ?? s, color: statusColor[s], tasks: [] });
    }
  } else if (groupBy === 'priority') {
    for (const p of priorityOrder) {
      buckets.set(p, { label: priorityLabels[p] ?? p, color: priorityColor[p], tasks: [] });
    }
  }

  const cfId = groupBy.startsWith('cf:') ? groupBy.slice(3) : null;
  const cfDef = cfId ? customFieldDefs.find((d) => d.id === cfId) : undefined;

  for (const task of tasks) {
    let gid = '__none__';
    let label = noneLabel;
    let color: string | undefined;

    if (groupBy === 'status') {
      gid = task.status;
      label = statusLabels[task.status] ?? task.status;
      color = statusColor[task.status];
    } else if (groupBy === 'priority') {
      gid = task.priority;
      label = priorityLabels[task.priority] ?? task.priority;
      color = priorityColor[task.priority];
    } else if (groupBy === 'cycle') {
      gid = task.cycle_id ?? '__none__';
      label = task.cycle_id ? (cycleById.get(task.cycle_id) ?? noneLabel) : noneLabel;
    } else if (cfDef) {
      const val = getCustomFieldValueForTask(customFieldValues, task.id, cfDef.id);
      if (cfDef.fieldType === 'checkbox') {
        gid = val?.valueNum && val.valueNum >= 0.5 ? 'true' : 'false';
        label = gid === 'true' ? '✓ Yes' : '— No';
      } else {
        const text = val?.valueText?.trim() || '';
        gid = text || '__none__';
        label = text || noneLabel;
      }
    }

    let bucket = buckets.get(gid);
    if (!bucket) {
      bucket = { label, color, tasks: [] };
      buckets.set(gid, bucket);
    }
    bucket.tasks.push(task);
  }

  const rows: VirtualTableRow[] = [];
  for (const [groupId, bucket] of buckets) {
    if (bucket.tasks.length === 0 && (groupBy === 'status' || groupBy === 'priority')) {
      continue;
    }
    const doneCount = bucket.tasks.filter((t) => t.status === 'done').length;
    const collapsed = collapsedGroups.has(groupId);
    rows.push({
      kind: 'group-header',
      key: `gh:${groupId}`,
      groupId,
      label: bucket.label,
      count: bucket.tasks.length,
      doneCount,
      collapsed,
      color: bucket.color,
    });
    if (!collapsed) {
      for (const task of bucket.tasks) {
        rows.push({
          kind: 'task-row',
          key: `row:${task.id}`,
          groupId,
          task,
        });
      }
      rows.push({
        kind: 'group-footer',
        key: `gf:${groupId}`,
        groupId,
        tasks: bucket.tasks,
      });
    }
  }
  return rows;
}

export function computeColumnAggregation(
  tasks: TaskItem[],
  col: TableColumnDef,
  mode: TableAggregationMode,
  customFieldValues: Record<string, CustomFieldValue[]>,
): string {
  if (mode === 'none') return '';
  if (mode === 'count') return `${tasks.length}`;
  if (mode === 'completion_pct') {
    if (tasks.length === 0) return '0%';
    const done = tasks.filter((t) => t.status === 'done').length;
    return `${Math.round((done / tasks.length) * 1000) / 10}%`;
  }

  const nums: number[] = [];
  if (col.kind === 'custom' && col.customField) {
    const fieldId = col.customField.id;
    for (const task of tasks) {
      const val = getCustomFieldValueForTask(customFieldValues, task.id, fieldId);
      if (val && typeof val.valueNum === 'number' && Number.isFinite(val.valueNum)) {
        nums.push(val.valueNum);
      }
    }
  }
  if (nums.length === 0) return '—';

  const sum = nums.reduce((a, b) => a + b, 0);
  const formatNum = (n: number) => {
    const rounded = Math.round(n * 100) / 100;
    if (col.customField?.fieldType === 'currency') {
      return rounded.toLocaleString(undefined, { maximumFractionDigits: 2 });
    }
    if (col.customField?.fieldType === 'progress') {
      return `${Math.round(rounded)}%`;
    }
    return rounded.toLocaleString(undefined, { maximumFractionDigits: 2 });
  };

  if (mode === 'sum') return formatNum(sum);
  if (mode === 'avg') return formatNum(sum / nums.length);
  if (mode === 'min') return formatNum(Math.min(...nums));
  if (mode === 'max') return formatNum(Math.max(...nums));
  return '';
}

export function moveActiveCell(
  current: CellCoord,
  direction: 'up' | 'down' | 'left' | 'right',
  rows: VirtualTableRow[],
  colCount: number,
): CellCoord {
  if (rows.length === 0 || colCount === 0) return current;
  let { rowIndex, colIndex } = current;
  if (direction === 'left') {
    colIndex = Math.max(0, colIndex - 1);
  } else if (direction === 'right') {
    colIndex = Math.min(colCount - 1, colIndex + 1);
  } else if (direction === 'up') {
    for (let i = rowIndex - 1; i >= 0; i -= 1) {
      if (rows[i].kind === 'task-row') {
        rowIndex = i;
        break;
      }
    }
  } else if (direction === 'down') {
    for (let i = rowIndex + 1; i < rows.length; i += 1) {
      if (rows[i].kind === 'task-row') {
        rowIndex = i;
        break;
      }
    }
  }
  return { rowIndex, colIndex };
}

export function getVirtualSlice(
  scrollTop: number,
  viewportHeight: number,
  totalRows: number,
  rowHeight = TABLE_ROW_HEIGHT,
  overscan = TABLE_OVERSCAN,
): { start: number; end: number; totalHeight: number } {
  const totalHeight = totalRows * rowHeight;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + overscan * 2;
  const end = Math.min(totalRows, start + visibleCount);
  return { start, end, totalHeight };
}
