import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  ExternalLink,
  Layers,
  Plus,
  Search,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  Priority,
  Project,
  TableAggregationMode,
  TableViewConfig,
  TaskItem,
  TaskStatus,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  buildTableColumns,
  computeColumnAggregation,
  DEFAULT_TABLE_CONFIG,
  flattenGroupedRows,
  getCustomFieldValueForTask,
  getVirtualSlice,
  isImeComposingEvent,
  moveActiveCell,
  parseCustomFieldOptions,
  TABLE_ROW_HEIGHT,
  type CellCoord,
  type TableColumnDef,
} from './tableEngine';

const STATUS_DOT: Record<TaskStatus, string> = {
  backlog: '#8d92ac',
  todo: '#6366f1',
  doing: '#0ea5e9',
  done: '#10b981',
};

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

const AGG_OPTIONS: { mode: TableAggregationMode; labelKey: string }[] = [
  { mode: 'none', labelKey: 'table.aggNone' },
  { mode: 'sum', labelKey: 'table.aggSum' },
  { mode: 'avg', labelKey: 'table.aggAvg' },
  { mode: 'min', labelKey: 'table.aggMin' },
  { mode: 'max', labelKey: 'table.aggMax' },
  { mode: 'count', labelKey: 'table.aggCount' },
  { mode: 'completion_pct', labelKey: 'table.aggPct' },
];

interface VirtualTableViewProps {
  project: Project;
}

export function VirtualTableView({ project }: VirtualTableViewProps) {
  const t = useT();
  const tasks = useWorkspaceStore((s) => s.tasks);
  const labels = useWorkspaceStore((s) => s.labels);
  const cycles = useWorkspaceStore((s) => s.cycles);
  const customFieldDefs = useWorkspaceStore((s) => s.customFieldDefs);
  const customFieldValues = useWorkspaceStore((s) => s.customFieldValues);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const setTaskStatus = useWorkspaceStore((s) => s.setTaskStatus);
  const setCustomFieldValue = useWorkspaceStore((s) => s.setCustomFieldValue);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [config, setConfig] = useState<TableViewConfig>(DEFAULT_TABLE_CONFIG);
  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [columnsPopoverOpen, setColumnsPopoverOpen] = useState(false);

  // Explicit 2-state cell model: Navigation Mode vs Edit Mode
  const [activeCell, setActiveCell] = useState<CellCoord | null>(null);
  const [editingCell, setEditingCell] = useState<{ taskId: string; colId: string } | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const resizeRef = useRef<{ colId: string; startX: number; startW: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Load saved table view configuration per project
  useEffect(() => {
    let active = true;
    void api.getTableViewConfig(project.id).then((rec) => {
      if (!active) return;
      if (rec?.configJson) {
        try {
          const parsed = JSON.parse(rec.configJson) as Partial<TableViewConfig>;
          setConfig({
            ...DEFAULT_TABLE_CONFIG,
            ...parsed,
            columnWidths: parsed.columnWidths ?? {},
            aggregations: { ...DEFAULT_TABLE_CONFIG.aggregations, ...(parsed.aggregations ?? {}) },
          });
        } catch {
          setConfig(DEFAULT_TABLE_CONFIG);
        }
      } else {
        setConfig(DEFAULT_TABLE_CONFIG);
      }
    });
    return () => {
      active = false;
    };
  }, [project.id]);

  const persistConfig = useCallback(
    (next: TableViewConfig) => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void api.saveTableViewConfig(project.id, JSON.stringify(next));
      }, 300);
    },
    [project.id],
  );

  const updateConfig = useCallback(
    (updater: (prev: TableViewConfig) => TableViewConfig) => {
      setConfig((prev) => {
        const next = updater(prev);
        persistConfig(next);
        return next;
      });
    },
    [persistConfig],
  );

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(Math.max(200, el.clientHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const allColumns = useMemo(
    () =>
      buildTableColumns(customFieldDefs, config, {
        code: t('table.colCode'),
        title: t('table.colTitle'),
        status: t('table.colStatus'),
        priority: t('table.colPriority'),
        dueDate: t('table.colDueDate'),
        cycle: t('table.colCycle'),
        labels: t('table.colLabels'),
      }),
    [customFieldDefs, config, t],
  );

  const visibleColumns = useMemo(() => {
    const hidden = new Set(config.hiddenColumns);
    return allColumns.filter((c) => c.stickyLeft || !hidden.has(c.id));
  }, [allColumns, config.hiddenColumns]);

  const totalWidth = useMemo(
    () => visibleColumns.reduce((sum, c) => sum + c.width, 0),
    [visibleColumns],
  );

  const stickyLeftOffsets = useMemo(() => {
    let acc = 0;
    const map: Record<string, number> = {};
    for (const col of visibleColumns) {
      if (col.stickyLeft) {
        map[col.id] = acc;
        acc += col.width;
      }
    }
    return map;
  }, [visibleColumns]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = tasks.filter((item) => item.archived_at === null);
    if (!q) return active;
    return active.filter((item) => {
      const code = `${project.key}-${item.number}`.toLowerCase();
      return code.includes(q) || item.title.toLowerCase().includes(q);
    });
  }, [tasks, query, project.key]);

  const rows = useMemo(
    () =>
      flattenGroupedRows(
        filteredTasks,
        config.groupBy,
        collapsedGroups,
        cycles,
        customFieldDefs,
        customFieldValues,
        t('table.groupNoneValue'),
        {
          backlog: t('status.backlog'),
          todo: t('status.todo'),
          doing: t('status.doing'),
          done: t('status.done'),
        },
        {
          urgent: t('priority.urgent'),
          high: t('priority.high'),
          medium: t('priority.medium'),
          low: t('priority.low'),
          none: t('priority.none'),
        },
      ),
    [filteredTasks, config.groupBy, collapsedGroups, cycles, customFieldDefs, customFieldValues, t],
  );

  const slice = getVirtualSlice(scrollTop, viewportHeight, rows.length);
  const visibleSlice = rows.slice(slice.start, slice.end);

  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const cycleById = useMemo(() => new Map(cycles.map((c) => [c.id, c])), [cycles]);

  const startResize = (e: React.PointerEvent, col: TableColumnDef) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { colId: col.id, startX: e.clientX, startW: col.width };
    const onMove = (me: PointerEvent) => {
      if (!resizeRef.current) return;
      const nextW = Math.max(col.minWidth, Math.round(resizeRef.current.startW + (me.clientX - resizeRef.current.startX)));
      setConfig((prev) => ({
        ...prev,
        columnWidths: { ...prev.columnWidths, [col.id]: nextW },
      }));
    };
    const onUp = () => {
      if (resizeRef.current) {
        const finalId = resizeRef.current.colId;
        resizeRef.current = null;
        setConfig((prev) => {
          persistConfig(prev);
          return { ...prev, columnWidths: { ...prev.columnWidths, [finalId]: prev.columnWidths[finalId] ?? col.width } };
        });
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const getCellRawEditValue = useCallback(
    (task: TaskItem, col: TableColumnDef): string => {
      if (col.kind === 'system') {
        if (col.systemKey === 'title') return task.title;
        if (col.systemKey === 'due_date') return task.due_date ?? '';
        if (col.systemKey === 'status') return task.status;
        if (col.systemKey === 'priority') return task.priority;
        if (col.systemKey === 'cycle') return task.cycle_id ?? '';
        return '';
      }
      const cf = col.customField;
      if (!cf) return '';
      const val = getCustomFieldValueForTask(customFieldValues, task.id, cf.id);
      if (cf.fieldType === 'number' || cf.fieldType === 'currency' || cf.fieldType === 'progress') {
        return val?.valueNum != null ? String(val.valueNum) : '';
      }
      return val?.valueText ?? '';
    },
    [customFieldValues],
  );

  const beginEdit = useCallback(
    (rowIndex: number, colIndex: number, seedChar?: string) => {
      const row = rows[rowIndex];
      const col = visibleColumns[colIndex];
      if (!row || row.kind !== 'task-row' || !col) return;
      if (col.systemKey === 'code' || col.systemKey === 'labels') {
        openOverlay({ kind: 'task-sheet', taskId: row.task.id });
        return;
      }
      if (col.customField?.fieldType === 'checkbox') {
        const current = getCustomFieldValueForTask(customFieldValues, row.task.id, col.customField.id);
        const nextChecked = !(current?.valueNum && current.valueNum >= 0.5);
        beginMutation(`table-cell:${row.task.id}`);
        void setCustomFieldValue(row.task.id, col.customField.id, null, nextChecked ? 1 : 0, null).finally(() =>
          endMutation(`table-cell:${row.task.id}`),
        );
        return;
      }
      setActiveCell({ rowIndex, colIndex });
      setEditingCell({ taskId: row.task.id, colId: col.id });
      setEditDraft(seedChar !== undefined ? seedChar : getCellRawEditValue(row.task, col));
    },
    [rows, visibleColumns, openOverlay, customFieldValues, beginMutation, endMutation, setCustomFieldValue, getCellRawEditValue],
  );

  const commitEdit = useCallback(
    async (task: TaskItem, col: TableColumnDef, raw: string) => {
      setEditingCell(null);
      const lockKey = `table-cell:${task.id}`;
      beginMutation(lockKey);
      try {
        if (col.kind === 'system') {
          if (col.systemKey === 'title') {
            const trimmed = raw.trim();
            if (!trimmed || trimmed === task.title) return;
            useUndoStore.getState().push({
              label: `Edit ${project.key}-${task.number}`,
              operations: [
                {
                  kind: 'task-fields',
                  taskId: task.id,
                  before: { title: task.title },
                  after: { title: trimmed },
                },
              ],
            });
            await updateTask({ ...task, title: trimmed }, false);
          } else if (col.systemKey === 'status') {
            const nextStatus = raw as TaskStatus;
            if (nextStatus !== task.status) {
              await setTaskStatus(task.id, nextStatus, true);
            }
          } else if (col.systemKey === 'priority') {
            const nextPriority = raw as Priority;
            if (nextPriority !== task.priority) {
              useUndoStore.getState().push({
                label: `Priority ${project.key}-${task.number}`,
                operations: [
                  {
                    kind: 'task-fields',
                    taskId: task.id,
                    before: { priority: task.priority },
                    after: { priority: nextPriority },
                  },
                ],
              });
              await updateTask({ ...task, priority: nextPriority }, false);
            }
          } else if (col.systemKey === 'due_date') {
            const nextDue = raw.trim() || null;
            if (nextDue !== task.due_date) {
              await updateTask({ ...task, due_date: nextDue }, true);
            }
          } else if (col.systemKey === 'cycle') {
            const nextCycle = raw.trim() || null;
            if (nextCycle !== task.cycle_id) {
              await updateTask({ ...task, cycle_id: nextCycle }, true);
            }
          }
        } else if (col.customField) {
          const cf = col.customField;
          if (cf.fieldType === 'number' || cf.fieldType === 'currency' || cf.fieldType === 'progress') {
            const trimmed = raw.trim();
            const parsed = trimmed === '' ? null : Number(trimmed);
            if (parsed !== null && !Number.isFinite(parsed)) return;
            await setCustomFieldValue(task.id, cf.id, null, parsed, null);
          } else if (cf.fieldType === 'url' || cf.fieldType === 'select') {
            await setCustomFieldValue(task.id, cf.id, raw.trim() || null, null, null);
          }
        }
      } finally {
        endMutation(lockKey);
      }
    },
    [beginMutation, endMutation, project.key, updateTask, setTaskStatus, setCustomFieldValue],
  );

  // Navigation Mode keyboard handler (strict IME guard!)
  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    if (isImeComposingEvent(e)) return;
    if (editingCell) return;
    if (!activeCell) return;

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveCell((c) => (c ? moveActiveCell(c, 'up', rows, visibleColumns.length) : c));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveCell((c) => (c ? moveActiveCell(c, 'down', rows, visibleColumns.length) : c));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveCell((c) => (c ? moveActiveCell(c, 'left', rows, visibleColumns.length) : c));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveCell((c) => (c ? moveActiveCell(c, 'right', rows, visibleColumns.length) : c));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      setActiveCell((c) =>
        c ? moveActiveCell(c, e.shiftKey ? 'left' : 'right', rows, visibleColumns.length) : c,
      );
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      beginEdit(activeCell.rowIndex, activeCell.colIndex);
    } else if (e.key === ' ') {
      const col = visibleColumns[activeCell.colIndex];
      if (col?.customField?.fieldType === 'checkbox') {
        e.preventDefault();
        beginEdit(activeCell.rowIndex, activeCell.colIndex);
      }
    } else if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      const col = visibleColumns[activeCell.colIndex];
      if (col && (col.systemKey === 'title' || col.customField?.fieldType === 'number' || col.customField?.fieldType === 'currency' || col.customField?.fieldType === 'progress' || col.customField?.fieldType === 'url')) {
        e.preventDefault();
        beginEdit(activeCell.rowIndex, activeCell.colIndex, e.key);
      }
    }
  };

  const toggleGroup = (gid: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(gid)) next.delete(gid);
      else next.add(gid);
      return next;
    });
  };

  const renderCellContent = (task: TaskItem, col: TableColumnDef, isEditing: boolean) => {
    if (isEditing) {
      const commonKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
        if (isImeComposingEvent(e)) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditingCell(null);
          rootRef.current?.focus();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          void commitEdit(task, col, editDraft);
          rootRef.current?.focus();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          void commitEdit(task, col, editDraft);
          setActiveCell((c) =>
            c ? moveActiveCell(c, e.shiftKey ? 'left' : 'right', rows, visibleColumns.length) : c,
          );
          rootRef.current?.focus();
        }
      };

      if (col.systemKey === 'status') {
        return (
          <select
            autoFocus
            value={editDraft}
            onChange={(e) => {
              const v = e.target.value;
              setEditDraft(v);
              void commitEdit(task, col, v);
            }}
            onBlur={() => setEditingCell(null)}
            onKeyDown={commonKeyDown}
            className="h-7 w-full rounded border px-1.5 text-xs outline-none"
            style={{ background: 'var(--fb-surface-container-lowest)', color: 'var(--fb-on-surface)', borderColor: 'var(--fb-primary)' }}
          >
            {(['backlog', 'todo', 'doing', 'done'] as TaskStatus[]).map((s) => (
              <option key={s} value={s}>{t(`status.${s}`)}</option>
            ))}
          </select>
        );
      }
      if (col.systemKey === 'priority') {
        return (
          <select
            autoFocus
            value={editDraft}
            onChange={(e) => {
              const v = e.target.value;
              setEditDraft(v);
              void commitEdit(task, col, v);
            }}
            onBlur={() => setEditingCell(null)}
            onKeyDown={commonKeyDown}
            className="h-7 w-full rounded border px-1.5 text-xs outline-none"
            style={{ background: 'var(--fb-surface-container-lowest)', color: 'var(--fb-on-surface)', borderColor: 'var(--fb-primary)' }}
          >
            {(['none', 'low', 'medium', 'high', 'urgent'] as Priority[]).map((p) => (
              <option key={p} value={p}>{t(`priority.${p}`)}</option>
            ))}
          </select>
        );
      }
      if (col.systemKey === 'cycle') {
        return (
          <select
            autoFocus
            value={editDraft}
            onChange={(e) => {
              const v = e.target.value;
              setEditDraft(v);
              void commitEdit(task, col, v);
            }}
            onBlur={() => setEditingCell(null)}
            onKeyDown={commonKeyDown}
            className="h-7 w-full rounded border px-1.5 text-xs outline-none"
            style={{ background: 'var(--fb-surface-container-lowest)', color: 'var(--fb-on-surface)', borderColor: 'var(--fb-primary)' }}
          >
            <option value="">—</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        );
      }
      if (col.customField?.fieldType === 'select') {
        const opts = parseCustomFieldOptions(col.customField.optionsJson);
        return (
          <select
            autoFocus
            value={editDraft}
            onChange={(e) => {
              const v = e.target.value;
              setEditDraft(v);
              void commitEdit(task, col, v);
            }}
            onBlur={() => setEditingCell(null)}
            onKeyDown={commonKeyDown}
            className="h-7 w-full rounded border px-1.5 text-xs outline-none"
            style={{ background: 'var(--fb-surface-container-lowest)', color: 'var(--fb-on-surface)', borderColor: 'var(--fb-primary)' }}
          >
            <option value="">—</option>
            {opts.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        );
      }
      return (
        <input
          autoFocus
          type={col.systemKey === 'due_date' ? 'date' : col.numeric ? 'number' : 'text'}
          value={editDraft}
          onChange={(e) => setEditDraft(e.target.value)}
          onBlur={() => void commitEdit(task, col, editDraft)}
          onKeyDown={commonKeyDown}
          className="h-7 w-full rounded border px-1.5 text-xs outline-none"
          style={{
            background: 'var(--fb-surface-container-lowest)',
            color: 'var(--fb-on-surface)',
            borderColor: 'var(--fb-primary)',
          }}
        />
      );
    }

    if (col.kind === 'system') {
      if (col.systemKey === 'code') {
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openOverlay({ kind: 'task-sheet', taskId: task.id });
            }}
            className="tabular-nums cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold hover:underline"
            style={{ color: 'var(--fb-primary)' }}
          >
            {project.key}-{task.number}
          </button>
        );
      }
      if (col.systemKey === 'title') {
        return (
          <span
            className="truncate text-xs font-medium"
            style={{
              textDecoration: task.status === 'done' ? 'line-through' : 'none',
              opacity: task.status === 'done' ? 0.65 : 1,
            }}
          >
            {task.title}
          </span>
        );
      }
      if (col.systemKey === 'status') {
        return (
          <span className="flex items-center gap-1.5 text-xs">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_DOT[task.status] }} />
            <span className="truncate">{t(`status.${task.status}`)}</span>
          </span>
        );
      }
      if (col.systemKey === 'priority') {
        return (
          <span className="flex items-center gap-1.5 text-xs">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PRIORITY_COLOR[task.priority] }} />
            <span className="truncate">{t(`priority.${task.priority}`)}</span>
          </span>
        );
      }
      if (col.systemKey === 'due_date') {
        return <span className="tabular-nums text-xs opacity-85">{task.due_date ? task.due_date.slice(0, 10) : '—'}</span>;
      }
      if (col.systemKey === 'cycle') {
        const name = task.cycle_id ? cycleById.get(task.cycle_id)?.name : null;
        return <span className="truncate text-xs opacity-85">{name ?? '—'}</span>;
      }
      if (col.systemKey === 'labels') {
        return (
          <span className="flex min-w-0 items-center gap-1 overflow-hidden">
            {task.label_ids.slice(0, 2).map((lid) => {
              const lbl = labelById.get(lid);
              if (!lbl) return null;
              return (
                <Badge key={lid} variant="outline" className="truncate px-1.5 py-0 text-[10px]">
                  {lbl.name}
                </Badge>
              );
            })}
            {task.label_ids.length > 2 ? (
              <span className="text-[10px] opacity-60">+{task.label_ids.length - 2}</span>
            ) : null}
          </span>
        );
      }
    }

    const cf = col.customField;
    if (!cf) return null;
    const val = getCustomFieldValueForTask(customFieldValues, task.id, cf.id);
    if (cf.fieldType === 'checkbox') {
      const checked = Boolean(val?.valueNum && val.valueNum >= 0.5);
      return (
        <input
          type="checkbox"
          checked={checked}
          onChange={() => {
            void setCustomFieldValue(task.id, cf.id, null, checked ? 0 : 1, null);
          }}
          className="h-3.5 w-3.5 cursor-pointer accent-[var(--fb-primary)]"
        />
      );
    }
    if (cf.fieldType === 'progress') {
      const pct = Math.round(val?.valueNum ?? 0);
      return (
        <div className="flex w-full items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--fb-surface-container-highest)' }}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: 'var(--fb-primary)' }} />
          </div>
          <span className="tabular-nums text-[11px]">{pct}%</span>
        </div>
      );
    }
    if (cf.fieldType === 'currency') {
      return (
        <span className="tabular-nums text-xs">
          {val?.valueNum != null ? `$${val.valueNum.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '—'}
        </span>
      );
    }
    if (cf.fieldType === 'number') {
      return <span className="tabular-nums text-xs">{val?.valueNum != null ? val.valueNum.toLocaleString() : '—'}</span>;
    }
    if (cf.fieldType === 'url' && val?.valueText) {
      return (
        <span className="flex items-center gap-1 truncate text-xs" style={{ color: 'var(--fb-primary)' }}>
          <ExternalLink size={10} className="shrink-0" />
          <span className="truncate">{val.valueText}</span>
        </span>
      );
    }
    if (cf.fieldType === 'multi_select' && val?.valueJson) {
      try {
        const arr = JSON.parse(val.valueJson) as string[];
        return <span className="truncate text-xs">{arr.join(', ') || '—'}</span>;
      } catch {
        return <span className="text-xs opacity-60">—</span>;
      }
    }
    if (cf.fieldType === 'date_range' && val?.valueJson) {
      try {
        const r = JSON.parse(val.valueJson) as { start?: string; end?: string };
        return <span className="tabular-nums truncate text-xs">{r.start ?? '?'} → {r.end ?? '?'}</span>;
      } catch {
        return <span className="text-xs opacity-60">—</span>;
      }
    }
    return <span className="truncate text-xs">{val?.valueText ?? '—'}</span>;
  };

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleGridKeyDown}
      data-tour-id="table.root"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden outline-none"
    >
      {/* Toolbar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-5 py-2.5"
        style={{ borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 opacity-55" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('table.searchPlaceholder')}
              className="fb-input h-8 w-48 pl-8 pr-2.5 text-xs"
            />
          </div>

          <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
            <Layers size={13} />
            <span className="hidden sm:inline">{t('table.groupBy')}</span>
            <select
              value={config.groupBy}
              onChange={(e) => updateConfig((prev) => ({ ...prev, groupBy: e.target.value }))}
              className="fb-input h-8 px-2 text-xs"
              data-tour-id="table.group-by"
            >
              <option value="none">{t('table.groupNone')}</option>
              <option value="status">{t('table.colStatus')}</option>
              <option value="priority">{t('table.colPriority')}</option>
              <option value="cycle">{t('table.colCycle')}</option>
              {customFieldDefs
                .filter((d) => d.fieldType === 'select' || d.fieldType === 'checkbox')
                .map((d) => (
                  <option key={d.id} value={`cf:${d.id}`}>{d.name}</option>
                ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Button
              variant="secondary"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setColumnsPopoverOpen((v) => !v)}
            >
              <Columns3 size={13} />
              {t('table.columns')}
            </Button>
            {columnsPopoverOpen ? (
              <div
                className="absolute right-0 top-full mt-1.5 flex w-56 flex-col gap-1 p-2 shadow-xl"
                style={{
                  zIndex: 50,
                  borderRadius: 'var(--fb-radius-card, 12px)',
                  background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
                  border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
                  backdropFilter: 'blur(20px)',
                }}
              >
                {allColumns
                  .filter((c) => !c.stickyLeft)
                  .map((col) => {
                    const hidden = config.hiddenColumns.includes(col.id);
                    return (
                      <label
                        key={col.id}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <input
                          type="checkbox"
                          checked={!hidden}
                          onChange={() =>
                            updateConfig((prev) => ({
                              ...prev,
                              hiddenColumns: hidden
                                ? prev.hiddenColumns.filter((id) => id !== col.id)
                                : [...prev.hiddenColumns, col.id],
                            }))
                          }
                        />
                        <span className="truncate">{col.label}</span>
                      </label>
                    );
                  })}
              </div>
            ) : null}
          </div>

          <Button
            variant="primary"
            size="sm"
            className="h-8 text-xs"
            onClick={() => openOverlay({ kind: 'create-task' })}
          >
            <Plus size={13} />
            {t('board.newTask')}
          </Button>
        </div>
      </div>

      {/* Virtualized Grid */}
      <div
        ref={scrollerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="relative flex-1 overflow-auto"
      >
        <div style={{ width: Math.max(totalWidth, 100), minWidth: '100%' }}>
          {/* Sticky Header */}
          <div
            className="sticky top-0 flex h-9 items-center text-[11px] font-semibold"
            style={{
              zIndex: 20,
              background: 'var(--fb-surface-container, var(--fb-surface))',
              borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            {visibleColumns.map((col) => (
              <div
                key={col.id}
                className="relative flex h-full shrink-0 items-center justify-between px-3 select-none"
                style={{
                  width: col.width,
                  position: col.stickyLeft ? 'sticky' : 'relative',
                  left: col.stickyLeft ? stickyLeftOffsets[col.id] : undefined,
                  zIndex: col.stickyLeft ? 25 : undefined,
                  background: col.stickyLeft ? 'var(--fb-surface-container, var(--fb-surface))' : undefined,
                  borderRight: '1px solid var(--fb-divider-color, rgba(128,128,144,0.16))',
                }}
              >
                <span className="truncate">{col.label}</span>
                <span
                  role="separator"
                  onPointerDown={(e) => startResize(e, col)}
                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--fb-primary)]/40"
                />
              </div>
            ))}
          </div>

          {/* Virtual Body */}
          <div className="relative" style={{ height: slice.totalHeight }}>
            {visibleSlice.map((row, localIdx) => {
              const rowIndex = slice.start + localIdx;
              const y = rowIndex * TABLE_ROW_HEIGHT;

              if (row.kind === 'group-header') {
                return (
                  <div
                    key={row.key}
                    className="absolute left-0 right-0 flex items-center gap-2 px-3 text-xs font-semibold"
                    style={{
                      height: TABLE_ROW_HEIGHT,
                      transform: `translate3d(0, ${y}px, 0)`,
                      background: 'var(--fb-surface-container-low, rgba(128,128,144,0.06))',
                      borderBottom: '1px solid var(--fb-divider-color, rgba(128,128,144,0.16))',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(row.groupId)}
                      className="flex cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-xs font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {row.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      {row.color ? (
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: row.color }} />
                      ) : null}
                      <span>{row.label}</span>
                      <Badge variant="outline" className="tabular-nums px-1.5 py-0 text-[10px]">
                        {row.count}
                      </Badge>
                    </button>
                  </div>
                );
              }

              if (row.kind === 'group-footer') {
                return (
                  <div
                    key={row.key}
                    className="absolute left-0 right-0 flex items-center text-[11px]"
                    style={{
                      height: TABLE_ROW_HEIGHT,
                      transform: `translate3d(0, ${y}px, 0)`,
                      background: 'var(--fb-surface-container-low, rgba(128,128,144,0.04))',
                      borderBottom: '1px solid var(--fb-divider-color, rgba(128,128,144,0.18))',
                      color: 'var(--fb-on-surface-variant)',
                    }}
                  >
                    {visibleColumns.map((col) => {
                      const mode = config.aggregations[col.id] ?? 'none';
                      const text = computeColumnAggregation(row.tasks, col, mode, customFieldValues);
                      return (
                        <div
                          key={col.id}
                          className="tabular-nums flex h-full shrink-0 items-center truncate px-3 font-medium"
                          style={{
                            width: col.width,
                            borderRight: '1px solid var(--fb-divider-color, rgba(128,128,144,0.1))',
                          }}
                        >
                          {text}
                        </div>
                      );
                    })}
                  </div>
                );
              }

              const task = row.task;
              return (
                <div
                  key={row.key}
                  className="absolute left-0 right-0 flex items-center hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
                  style={{
                    height: TABLE_ROW_HEIGHT,
                    transform: `translate3d(0, ${y}px, 0)`,
                    borderBottom: '1px solid var(--fb-divider-color, rgba(128,128,144,0.12))',
                  }}
                >
                  {visibleColumns.map((col, colIndex) => {
                    const isActive =
                      activeCell?.rowIndex === rowIndex && activeCell?.colIndex === colIndex;
                    const isEditing =
                      editingCell?.taskId === task.id && editingCell?.colId === col.id;
                    return (
                      <div
                        key={col.id}
                        role="gridcell"
                        onClick={() => setActiveCell({ rowIndex, colIndex })}
                        onDoubleClick={() => beginEdit(rowIndex, colIndex)}
                        className="flex h-full shrink-0 items-center px-3"
                        style={{
                          width: col.width,
                          position: col.stickyLeft ? 'sticky' : 'relative',
                          left: col.stickyLeft ? stickyLeftOffsets[col.id] : undefined,
                          zIndex: col.stickyLeft ? 10 : undefined,
                          background: col.stickyLeft
                            ? 'var(--fb-surface-container-lowest, var(--fb-surface))'
                            : undefined,
                          borderRight: '1px solid var(--fb-divider-color, rgba(128,128,144,0.1))',
                          outline: isActive && !isEditing ? '2px solid var(--fb-primary)' : undefined,
                          outlineOffset: '-2px',
                        }}
                      >
                        {renderCellContent(task, col, isEditing)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Global Footer Aggregation Row */}
      <div
        className="flex h-9 shrink-0 items-center overflow-x-auto text-[11px]"
        data-tour-id="table.footer"
        style={{
          background: 'var(--fb-surface-container, var(--fb-surface))',
          borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
          color: 'var(--fb-on-surface-variant)',
        }}
      >
        {visibleColumns.map((col) => {
          const mode = config.aggregations[col.id] ?? 'none';
          const value = computeColumnAggregation(filteredTasks, col, mode, customFieldValues);
          return (
            <div
              key={col.id}
              className="flex h-full shrink-0 items-center justify-between gap-1 px-2"
              style={{
                width: col.width,
                borderRight: '1px solid var(--fb-divider-color, rgba(128,128,144,0.12))',
              }}
            >
              <select
                aria-label={`${col.label} aggregation`}
                value={mode}
                onChange={(e) =>
                  updateConfig((prev) => ({
                    ...prev,
                    aggregations: {
                      ...prev.aggregations,
                      [col.id]: e.target.value as TableAggregationMode,
                    },
                  }))
                }
                className="max-w-[54%] cursor-pointer border-0 bg-transparent text-[10px] outline-none"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {AGG_OPTIONS.map((opt) => (
                  <option key={opt.mode} value={opt.mode}>
                    {t(opt.labelKey as Parameters<typeof t>[0])}
                  </option>
                ))}
              </select>
              <span
                className="tabular-nums truncate font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {value}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
