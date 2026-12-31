import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

import {
  END_MINUTE,
  PIXELS_PER_MINUTE,
  START_MINUTE,
  snapMinute,
  formatMinuteOfDay,
} from '@/features/calendar/timeBlockLayout';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { Priority, SwimlaneMoveDto, TaskItem, TimeBlock } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const PRIORITY_DOT: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

export interface ParsedDragId {
  kind: 'lane' | 'board-task' | 'cal-task' | 'tb-task' | 'tb-block';
  pane?: string;
  taskId?: string;
  laneId?: string;
  rowKey?: string;
  blockId?: string;
  durationMinutes?: number;
}

export interface ParsedDropId {
  kind: 'lane' | 'board-cell' | 'board-task' | 'cal-day' | 'cal-unscheduled' | 'tb-col';
  pane?: string;
  laneId?: string;
  rowKey?: string;
  taskId?: string;
  iso?: string;
}

export function makeBoardTaskId(pane: string, taskId: string, rowKey: string) {
  return `board-task::${pane}::${taskId}::${rowKey}`;
}

export function makeBoardCellId(pane: string, laneId: string, rowKey: string) {
  return `board-cell::${pane}::${laneId}::${rowKey}`;
}

export function makeLaneDragId(pane: string, laneId: string) {
  return `lane::${pane}::${laneId}`;
}

export function makeCalTaskId(pane: string, taskId: string) {
  return `cal-task::${pane}::${taskId}`;
}

export function makeCalDayId(pane: string, iso: string) {
  return `cal-day::${pane}::${iso}`;
}

export function makeCalUnscheduledId(pane: string) {
  return `cal-unscheduled::${pane}`;
}

export function makeTbTaskId(pane: string, taskId: string) {
  return `tb-task::${pane}::${taskId}`;
}

export function makeTbBlockId(
  pane: string,
  blockId: string,
  taskId: string,
  durationMinutes: number,
) {
  return `tb-block::${pane}::${blockId}::${taskId}::${durationMinutes}`;
}

export function makeTbColId(pane: string, iso: string) {
  return `tb-col::${pane}::${iso}`;
}

export function parseDragId(id: string): ParsedDragId | null {
  const parts = id.split('::');
  const kind = parts[0];
  if (kind === 'lane' && parts.length >= 3) {
    return { kind: 'lane', pane: parts[1], laneId: parts[2] };
  }
  if (kind === 'board-task' && parts.length >= 4) {
    return {
      kind: 'board-task',
      pane: parts[1],
      taskId: parts[2],
      rowKey: parts.slice(3).join('::'),
    };
  }
  if (kind === 'cal-task' && parts.length >= 3) {
    return { kind: 'cal-task', pane: parts[1], taskId: parts[2] };
  }
  if (kind === 'tb-task' && parts.length >= 3) {
    return { kind: 'tb-task', pane: parts[1], taskId: parts[2] };
  }
  if (kind === 'tb-block' && parts.length >= 5) {
    return {
      kind: 'tb-block',
      pane: parts[1],
      blockId: parts[2],
      taskId: parts[3],
      durationMinutes: Number(parts[4]) || 60,
    };
  }
  return null;
}

export function parseDropId(id: string): ParsedDropId | null {
  const parts = id.split('::');
  const kind = parts[0];
  if (kind === 'lane' && parts.length >= 3) {
    return { kind: 'lane', pane: parts[1], laneId: parts[2] };
  }
  if (kind === 'board-cell' && parts.length >= 4) {
    return {
      kind: 'board-cell',
      pane: parts[1],
      laneId: parts[2],
      rowKey: parts.slice(3).join('::'),
    };
  }
  if (kind === 'board-task' && parts.length >= 4) {
    return {
      kind: 'board-task',
      pane: parts[1],
      taskId: parts[2],
      rowKey: parts.slice(3).join('::'),
    };
  }
  if (kind === 'cal-day' && parts.length >= 3) {
    return { kind: 'cal-day', pane: parts[1], iso: parts[2] };
  }
  if (kind === 'cal-unscheduled' && parts.length >= 2) {
    return { kind: 'cal-unscheduled', pane: parts[1] };
  }
  if (kind === 'tb-col' && parts.length >= 3) {
    return { kind: 'tb-col', pane: parts[1], iso: parts[2] };
  }
  return null;
}

/**
 * Hybrid collision detection: prefers pointerWithin for accurate cross-pane
 * targeting (Time-Block columns, Calendar cells), then falls back to closestCorners
 * for smooth Kanban intra-column sorting.
 */
const hybridCollision: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) {
    // Prefer specific task/slot targets over broad pane containers
    const specific = pointerHits.filter((c) => {
      const s = String(c.id);
      return s.startsWith('board-task::') || s.startsWith('tb-col::') || s.startsWith('cal-day::');
    });
    if (specific.length > 0) return specific;
    return pointerHits;
  }
  return closestCorners(args);
};

interface RootDragCoordinatorProps {
  children: ReactNode;
}

export function RootDragCoordinator({ children }: RootDragCoordinatorProps) {
  const t = useT();
  const tasks = useWorkspaceStore((s) => s.tasks);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const blockedTaskIds = useWorkspaceStore((s) => s.blockedTaskIds);
  const moveTask = useWorkspaceStore((s) => s.moveTask);
  const moveTaskToSwimlane = useWorkspaceStore((s) => s.moveTaskToSwimlane);
  const moveLane = useWorkspaceStore((s) => s.moveLane);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const lastPointerXRef = useRef<number | null>(null);
  const lastPointerTimeRef = useRef<number>(0);
  const overlayRef = useRef<HTMLDivElement>(null);
  const tiltRafRef = useRef<number | null>(null);
  const targetTiltRef = useRef(0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const activeTask: TaskItem | null = useMemo(() => {
    if (!activeTaskId) return null;
    return (
      tasks.find((item) => item.id === activeTaskId) ??
      allTasks.find((item) => item.id === activeTaskId) ??
      null
    );
  }, [activeTaskId, tasks, allTasks]);

  const applyTilt = (deg: number) => {
    targetTiltRef.current = Math.max(-4, Math.min(4, deg));
    if (tiltRafRef.current !== null) return;
    tiltRafRef.current = window.requestAnimationFrame(() => {
      tiltRafRef.current = null;
      if (overlayRef.current) {
        overlayRef.current.style.transform = `scale(1.03) rotate(${targetTiltRef.current.toFixed(2)}deg)`;
      }
    });
  };

  const handleDragStart = (event: DragStartEvent) => {
    beginMutation('drag');
    const parsed = parseDragId(String(event.active.id));
    setActiveTaskId(parsed?.taskId ?? null);
    lastPointerXRef.current = null;
    lastPointerTimeRef.current = performance.now();
    if (overlayRef.current) {
      overlayRef.current.style.willChange = 'transform';
    }
  };

  const handleDragMove = (event: DragMoveEvent) => {
    const now = performance.now();
    const x = event.delta.x;
    if (lastPointerXRef.current !== null) {
      const dt = Math.max(8, now - lastPointerTimeRef.current);
      const vx = (x - lastPointerXRef.current) / dt; // px/ms
      applyTilt(vx * 6);
    }
    lastPointerXRef.current = x;
    lastPointerTimeRef.current = now;
  };

  const cleanupOverlay = () => {
    if (tiltRafRef.current !== null) {
      window.cancelAnimationFrame(tiltRafRef.current);
      tiltRafRef.current = null;
    }
    if (overlayRef.current) {
      overlayRef.current.style.transform = '';
      overlayRef.current.style.willChange = '';
    }
    lastPointerXRef.current = null;
    setActiveTaskId(null);
  };

  const handleDragCancel = () => {
    cleanupOverlay();
    endMutation('drag');
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    const activeRect = active.rect.current.translated;
    cleanupOverlay();
    try {
      if (!over || active.id === over.id) return;
      const drag = parseDragId(String(active.id));
      const drop = parseDropId(String(over.id));
      if (!drag || !drop) return;

      // 1. Lane reorder
      if (drag.kind === 'lane' && drop.kind === 'lane' && drag.laneId && drop.laneId) {
        const boardLanes = lanes.filter((l) => l.status !== 'backlog');
        const targetIndex = boardLanes.findIndex((l) => l.id === drop.laneId);
        if (targetIndex >= 0) {
          await moveLane(drag.laneId, targetIndex);
        }
        return;
      }

      const taskId = drag.taskId;
      if (!taskId) return;
      const taskObj =
        tasks.find((item) => item.id === taskId) ??
        allTasks.find((item) => item.id === taskId);
      if (!taskObj) return;

      // 2. Drop onto Time-Block column (works from Board, Calendar, or Time-Block backlog/blocks)
      if (drop.kind === 'tb-col' && drop.iso) {
        const colEl = document.querySelector<HTMLElement>(
          `[data-tb-pane="${drop.pane ?? 'left'}"][data-timeblock-date="${drop.iso}"]`,
        );
        let startMinute = 9 * 60;
        if (colEl && activeRect) {
          const rect = colEl.getBoundingClientRect();
          const dropCenterY = activeRect.top + Math.min(24, activeRect.height / 2);
          const offsetY = Math.max(0, dropCenterY - rect.top);
          startMinute = snapMinute(
            Math.max(START_MINUTE, Math.min(END_MINUTE - 15, START_MINUTE + offsetY / PIXELS_PER_MINUTE)),
          );
        }
        const duration = drag.kind === 'tb-block' ? (drag.durationMinutes ?? 60) : 60;
        const blockPayload: TimeBlock = {
          id: drag.kind === 'tb-block' ? (drag.blockId ?? '') : '',
          taskId,
          date: drop.iso,
          startMinute,
          durationMinutes: duration,
        };
        const saved = await api.upsertTimeBlock(blockPayload);
        if (drag.kind !== 'tb-block') {
          useUndoStore.getState().push({
            label: `Scheduled "${taskObj.title}"`,
            operations: [{ kind: 'timeblock-upsert', before: null, after: saved }],
          });
        }
        useToastStore.getState().pushToast({
          tone: 'success',
          message: t('timeBlock.scheduledToast', {
            title: taskObj.title,
            time: formatMinuteOfDay(startMinute),
          }),
          durationMs: 3500,
        });
        window.dispatchEvent(new CustomEvent('ferro:timeblocks-changed'));
        return;
      }

      // 3. Drop onto Calendar day cell
      if (drop.kind === 'cal-day' && drop.iso) {
        if (taskObj.due_date?.slice(0, 10) !== drop.iso) {
          await updateTask({ ...taskObj, due_date: drop.iso }, true);
        }
        return;
      }

      // 4. Drop onto Calendar unscheduled zone
      if (drop.kind === 'cal-unscheduled') {
        if (taskObj.due_date !== null) {
          await updateTask({ ...taskObj, due_date: null }, true);
        }
        return;
      }

      // 5. Drop onto Board lane cell or another board task
      if (drop.kind === 'board-cell' || drop.kind === 'board-task') {
        let targetLaneId: string | null = null;
        let targetRowKey = drop.rowKey ?? 'all';
        let targetIndex = 0;

        if (drop.kind === 'board-cell' && drop.laneId) {
          targetLaneId = drop.laneId;
          targetIndex = tasks.filter((item) => item.lane_id === targetLaneId).length;
        } else if (drop.kind === 'board-task' && drop.taskId) {
          const targetTaskObj = tasks.find((item) => item.id === drop.taskId);
          if (!targetTaskObj) return;
          targetLaneId = targetTaskObj.lane_id;
          const laneList = tasks.filter(
            (item) => item.lane_id === targetLaneId && item.id !== taskId,
          );
          const idx = laneList.findIndex((item) => item.id === drop.taskId);
          targetIndex = idx >= 0 ? idx : laneList.length;
        }
        if (!targetLaneId) return;

        const targetLaneObj = lanes.find((l) => l.id === targetLaneId);
        const movingBlockedToDoing =
          taskObj.status !== 'doing' &&
          targetLaneObj?.status === 'doing' &&
          blockedTaskIds.includes(taskId);

        const swimlaneMove = deriveSwimlaneMove(drag.rowKey, targetRowKey);
        if (swimlaneMove) {
          await moveTaskToSwimlane(taskId, targetLaneId, targetIndex, swimlaneMove, true);
        } else {
          await moveTask(taskId, targetLaneId, targetIndex, true);
        }

        if (movingBlockedToDoing) {
          void api
            .listTaskBlockers(taskId)
            .then((blockers) => {
              if (blockers.length === 0) return;
              const keys = blockers.map((b) => b.taskKey).join(', ');
              useToastStore.getState().pushToast({
                tone: 'warning',
                message: t('links.blockedDragWarning', { blockers: keys }),
                durationMs: 6000,
              });
            })
            .catch(() => {});
        }
        await refreshActiveProject();
      }
    } finally {
      endMutation('drag');
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={hybridCollision}
      autoScroll={{ threshold: { x: 0.12, y: 0.14 }, acceleration: 12 }}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={(e) => void handleDragEnd(e)}
      onDragCancel={handleDragCancel}
    >
      {children}

      <DragOverlay dropAnimation={null}>
        {activeTask ? (
          <div
            ref={overlayRef}
            className="pointer-events-none w-64 select-none rounded-[var(--fb-radius-card)] p-3"
            style={{
              background: 'var(--fb-overlay-bg, var(--fb-card-bg))',
              border: '1px solid var(--fb-primary)',
              boxShadow: 'var(--fb-shadow-elevated)',
              transform: 'scale(1.03)',
              transition: 'transform 60ms ease-out',
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: PRIORITY_DOT[activeTask.priority] }}
              />
              <span className="truncate text-xs font-semibold">
                {activeTask.title}
              </span>
            </div>
            {activeTask.due_date ? (
              <div
                className="tabular-nums mt-1 text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {activeTask.due_date}
              </div>
            ) : null}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function deriveSwimlaneMove(
  fromRowKey: string | undefined,
  toRowKey: string | undefined,
): SwimlaneMoveDto | null {
  if (!toRowKey || toRowKey === 'all' || fromRowKey === toRowKey) return null;
  if (toRowKey.startsWith('prio-')) {
    return { kind: 'priority', priority: toRowKey.slice(5) as Priority };
  }
  if (toRowKey.startsWith('mod-')) {
    const id = toRowKey.slice(4);
    return { kind: 'module', moduleId: id === 'none' ? null : id };
  }
  if (toRowKey.startsWith('lbl-')) {
    const id = toRowKey.slice(4);
    const fromId =
      fromRowKey && fromRowKey.startsWith('lbl-') && fromRowKey !== 'lbl-none'
        ? fromRowKey.slice(4)
        : null;
    return {
      kind: 'label',
      fromLabelId: fromId,
      toLabelId: id === 'none' ? null : id,
    };
  }
  return null;
}
