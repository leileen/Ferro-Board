import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Play, Square } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import type { BadgeVariant } from '@/design-system/primitives';
import { CustomFieldBadges } from '@/features/custom-fields/CustomFieldBadges';
import { AgentPulsePill } from '@/features/mcp-hub/AgentPulsePill';
import { useT } from '@/i18n';
import { formatDurationShort } from '@/lib/format';
import type {
  Lane,
  Module,
  Priority,
  TaskItem,
  TaskLabel,
  TimeEntry,
} from '@/lib/types';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const PRIORITY_VARIANT: Record<Priority, BadgeVariant> = {
  urgent: 'danger',
  high: 'warning',
  medium: 'accent',
  low: 'default',
  none: 'outline',
};

const LANE_ROW_HEIGHT = 40;
const TASK_ROW_HEIGHT = 46;
const OVERSCAN = 12;

type VirtualRow =
  | { kind: 'lane'; key: string; lane: Lane; count: number; top: number; height: number }
  | { kind: 'task'; key: string; task: TaskItem; top: number; height: number };

interface ListViewProps {
  projectKey: string;
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  modules: Module[];
  timeEntries: TimeEntry[];
}

export function ListView({
  projectKey,
  lanes,
  tasks,
  labels,
  modules,
  timeEntries,
}: ListViewProps) {
  const t = useT();
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const startTimer = useWorkspaceStore((s) => s.startTimer);
  const stopTimer = useWorkspaceStore((s) => s.stopTimer);

  const selectedIds = useBoardSelectionStore((s) => s.selectedIds);
  const focusedTaskId = useBoardSelectionStore((s) => s.focusedTaskId);
  const toggleSelect = useBoardSelectionStore((s) => s.toggleSelect);
  const selectRange = useBoardSelectionStore((s) => s.selectRange);
  const setFocusedTask = useBoardSelectionStore((s) => s.setFocusedTask);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setViewportHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const tasksByLane = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const item of tasks) {
      const list = map.get(item.lane_id);
      if (list) list.push(item);
      else map.set(item.lane_id, [item]);
    }
    return map;
  }, [tasks]);
  const modulesById = useMemo(() => {
    const map = new Map<string, Module>();
    for (const m of modules) map.set(m.id, m);
    return map;
  }, [modules]);
  const labelsById = useMemo(() => {
    const map = new Map<string, TaskLabel>();
    for (const l of labels) map.set(l.id, l);
    return map;
  }, [labels]);
  const timeEntriesByTask = useMemo(() => {
    const map = new Map<string, TimeEntry[]>();
    for (const e of timeEntries) {
      const list = map.get(e.task_id);
      if (list) list.push(e);
      else map.set(e.task_id, [e]);
    }
    return map;
  }, [timeEntries]);

  const orderedIds = useMemo(
    () => lanes.flatMap((l) => (tasksByLane.get(l.id) ?? []).map((item) => item.id)),
    [lanes, tasksByLane],
  );

  // Flatten lanes + tasks into absolute-offset virtual rows for 2,000+ task smoothness.
  const { rows, totalHeight } = useMemo(() => {
    const list: VirtualRow[] = [];
    let cursor = 0;
    for (const lane of lanes) {
      const laneTasks = tasksByLane.get(lane.id) ?? [];
      if (laneTasks.length === 0) continue;
      if (cursor > 0) cursor += 10; // compact gap between lanes
      list.push({
        kind: 'lane',
        key: `lane-${lane.id}`,
        lane,
        count: laneTasks.length,
        top: cursor,
        height: LANE_ROW_HEIGHT,
      });
      cursor += LANE_ROW_HEIGHT;
      for (const task of laneTasks) {
        list.push({
          kind: 'task',
          key: task.id,
          task,
          top: cursor,
          height: TASK_ROW_HEIGHT,
        });
        cursor += TASK_ROW_HEIGHT;
      }
    }
    return { rows: list, totalHeight: cursor + 24 };
  }, [lanes, tasksByLane]);

  const visibleSlice = useMemo(() => {
    if (rows.length === 0) return [];
    const minY = Math.max(0, scrollTop);
    const maxY = minY + viewportHeight;

    // Binary search first row overlapping minY
    let lo = 0;
    let hi = rows.length - 1;
    let start = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].top + rows[mid].height >= minY) {
        start = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    let end = start;
    while (end < rows.length && rows[end].top <= maxY) {
      end += 1;
    }

    const from = Math.max(0, start - OVERSCAN);
    const to = Math.min(rows.length, end + OVERSCAN);
    return rows.slice(from, to);
  }, [rows, scrollTop, viewportHeight]);

  if (tasks.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center p-8 text-sm"
        style={{ color: 'var(--fb-on-surface-variant)' }}
      >
        {t('board.noMatches')}
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="flex-1 overflow-y-auto px-5 pb-6 pt-1"
      data-virtualized="true"
      data-total-rows={rows.length}
    >
      <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
        {visibleSlice.map((row) => {
          if (row.kind === 'lane') {
            return (
              <div
                key={row.key}
                className="flex items-center gap-2 px-1"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  height: `${row.height}px`,
                  transform: `translate3d(0, ${row.top}px, 0)`,
                }}
              >
                <h2
                  className="fb-section-heading m-0 text-[13px]"
                  style={{ color: 'var(--fb-on-surface)' }}
                >
                  {row.lane.name}
                </h2>
                <Badge variant="default" className="tabular-nums">
                  {row.count}
                </Badge>
              </div>
            );
          }

          const { task } = row;
          const mod = task.module_id ? modulesById.get(task.module_id) : undefined;
          const taskLabels = task.label_ids
            .map((id) => labelsById.get(id))
            .filter((l): l is TaskLabel => Boolean(l));
          const entries = timeEntriesByTask.get(task.id) ?? [];
          const running = entries.some((e) => e.ended_at === null);
          const totalSecs = entries
            .filter((e) => e.ended_at !== null)
            .reduce((sum, e) => sum + e.seconds, 0);
          const selected = selectedSet.has(task.id);
          const focused = focusedTaskId === task.id;

          return (
            <div
              key={row.key}
              data-task-id={task.id}
              data-selected={selected ? 'true' : undefined}
              role="button"
              tabIndex={0}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  toggleSelect(task.id);
                  return;
                }
                if (e.shiftKey) {
                  e.preventDefault();
                  selectRange(orderedIds, task.id);
                  return;
                }
                setFocusedTask(task.id);
                openOverlay({ kind: 'task-sheet', taskId: task.id });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openOverlay({ kind: 'task-sheet', taskId: task.id });
                }
              }}
              className="group flex cursor-pointer items-center justify-between gap-3 rounded-[var(--fb-radius-input)] px-4 text-sm transition-colors hover:opacity-95"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: 0,
                height: `${row.height - 2}px`,
                transform: `translate3d(0, ${row.top}px, 0)`,
                background: selected
                  ? 'color-mix(in oklab, var(--fb-primary-container) 42%, var(--fb-card-bg))'
                  : focused
                    ? 'var(--fb-state-hover)'
                    : 'var(--fb-card-bg)',
                border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
                boxShadow: selected
                  ? 'inset 3px 0 0 var(--fb-primary)'
                  : focused
                    ? 'inset 2px 0 0 var(--fb-focus-ring)'
                    : undefined,
              }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <button
                  type="button"
                  aria-label={t('bulk.selectTask', { title: task.title })}
                  aria-pressed={selected}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelect(task.id);
                  }}
                  className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border p-0 transition-opacity ${
                    selected
                      ? 'opacity-100'
                      : 'opacity-40 group-hover:opacity-100 focus:opacity-100'
                  }`}
                  style={{
                    background: selected ? 'var(--fb-primary)' : 'transparent',
                    borderColor: selected ? 'var(--fb-primary)' : 'var(--fb-outline)',
                    color: 'var(--fb-on-primary)',
                  }}
                >
                  {selected ? <Check size={10} strokeWidth={3} /> : null}
                </button>
                <span
                  className="tabular-nums w-16 shrink-0 text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {projectKey}-{task.number}
                </span>
                <span
                  className="truncate font-medium"
                  style={{
                    color: 'var(--fb-on-surface)',
                    textDecoration: task.status === 'done' ? 'line-through' : 'none',
                  }}
                >
                  {task.title}
                </span>
                <AgentPulsePill taskId={task.id} />
                <div className="hidden xl:block">
                  <CustomFieldBadges taskId={task.id} />
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {mod ? (
                  <Badge variant="outline" className="hidden sm:inline-flex">
                    {mod.name}
                  </Badge>
                ) : null}
                {taskLabels.slice(0, 2).map((l) => (
                  <Badge key={l.id} variant="default" className="hidden md:inline-flex">
                    {l.name}
                  </Badge>
                ))}
                {task.priority !== 'none' ? (
                  <Badge variant={PRIORITY_VARIANT[task.priority]}>
                    {t(`priority.${task.priority}`)}
                  </Badge>
                ) : null}
                {task.due_date ? (
                  <span
                    className="tabular-nums hidden w-20 text-right text-xs lg:inline-block"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {task.due_date}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (running) void stopTimer(task.id);
                    else void startTimer(task.id);
                  }}
                  className="fb-btn tabular-nums inline-flex h-6 cursor-pointer items-center gap-1 px-2 text-[11px]"
                  style={{
                    background: running
                      ? 'var(--fb-primary-container)'
                      : 'var(--fb-surface-container-high)',
                    color: running
                      ? 'var(--fb-on-primary-container)'
                      : 'var(--fb-on-surface-variant)',
                    border: '1px solid transparent',
                    borderRadius: 'var(--fb-radius-pill)',
                  }}
                  aria-label={running ? t('task.stopTimer') : t('task.startTimer')}
                >
                  {running ? <Square size={9} fill="currentColor" /> : <Play size={9} />}
                  {totalSecs > 0 ? formatDurationShort(totalSecs) : null}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
