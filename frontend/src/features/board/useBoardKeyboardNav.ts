import { useEffect } from 'react';

import type { BoardLayout, Lane, Priority, TaskItem } from '@/lib/types';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const PRIORITY_KEY_MAP: Record<string, Priority> = {
  '1': 'urgent',
  '2': 'high',
  '3': 'medium',
  '4': 'low',
};

export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"], .cm-editor, .cm-content')) {
    return true;
  }
  return false;
}

interface UseBoardKeyboardNavOptions {
  enabled: boolean;
  layout: BoardLayout;
  lanes: Lane[];
  tasks: TaskItem[];
  onRenameFocused?: (taskId: string) => void;
}

export function useBoardKeyboardNav({
  enabled,
  layout,
  lanes,
  tasks,
  onRenameFocused,
}: UseBoardKeyboardNavOptions): void {
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const updateTask = useWorkspaceStore((s) => s.updateTask);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey) {
        return;
      }
      // Guard Ctrl+A strictly: NEVER hijack select-all inside inputs, textareas, search, or CodeMirror!
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        if (usePresentationStore.getState().activeOverlay !== null) return;
        if (isEditableTarget(event.target)) return;
        if (tasks.length === 0) return;
        event.preventDefault();
        useBoardSelectionStore.getState().setSelectedIds(tasks.map((item) => item.id));
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        return;
      }
      if (usePresentationStore.getState().activeOverlay !== null) return;
      if (isEditableTarget(event.target)) return;

      const selectionState = useBoardSelectionStore.getState();
      const { selectedIds, focusedTaskId } = selectionState;
      const key = event.key.toLowerCase();

      if (key === 'escape') {
        if (selectedIds.length > 0 || focusedTaskId !== null) {
          event.preventDefault();
          selectionState.clearSelection();
          selectionState.setFocusedTask(null);
        }
        return;
      }

      if (key === 'c') {
        event.preventDefault();
        openOverlay({ kind: 'create-task', laneId: lanes[0]?.id });
        return;
      }

      // Priority shortcuts: 1=Urgent, 2=High, 3=Medium, 4=Low
      if (PRIORITY_KEY_MAP[key]) {
        const targetIds =
          selectedIds.length > 0
            ? selectedIds
            : focusedTaskId
              ? [focusedTaskId]
              : [];
        if (targetIds.length === 0) return;
        event.preventDefault();
        const nextPriority = PRIORITY_KEY_MAP[key];
        for (const id of targetIds) {
          const item = tasks.find((t) => t.id === id);
          if (item && item.priority !== nextPriority) {
            void updateTask({ ...item, priority: nextPriority });
          }
        }
        return;
      }

      if (key === 'f' && focusedTaskId) {
        event.preventDefault();
        openOverlay({ kind: 'focus-mode', taskId: focusedTaskId });
        return;
      }

      if (key === 'f2' && focusedTaskId && onRenameFocused) {
        event.preventDefault();
        onRenameFocused(focusedTaskId);
        return;
      }

      if (key === 'enter' && focusedTaskId) {
        event.preventDefault();
        openOverlay({ kind: 'task-sheet', taskId: focusedTaskId });
        return;
      }

      const isDown = event.key === 'ArrowDown' || key === 'j';
      const isUp = event.key === 'ArrowUp' || key === 'k';
      const isRight = event.key === 'ArrowRight' || key === 'l';
      const isLeft = event.key === 'ArrowLeft' || key === 'h';

      if (!isDown && !isUp && !isRight && !isLeft) return;
      if (tasks.length === 0) return;

      event.preventDefault();

      // Build ordered columns (in List mode, single flattened sequence)
      const columns: TaskItem[][] =
        layout === 'list'
          ? [lanes.flatMap((l) => tasks.filter((t) => t.lane_id === l.id))]
          : lanes
              .map((l) => tasks.filter((t) => t.lane_id === l.id))
              .filter((col) => col.length > 0);

      if (columns.length === 0 || columns.every((c) => c.length === 0)) return;

      let colIdx = -1;
      let rowIdx = -1;
      if (focusedTaskId) {
        for (let c = 0; c < columns.length; c += 1) {
          const r = columns[c].findIndex((t) => t.id === focusedTaskId);
          if (r >= 0) {
            colIdx = c;
            rowIdx = r;
            break;
          }
        }
      }

      if (colIdx < 0 || rowIdx < 0) {
        const firstTask = columns[0][0];
        if (firstTask) {
          selectionState.setFocusedTask(firstTask.id);
          scrollTaskIntoView(firstTask.id);
        }
        return;
      }

      if (isDown) {
        const nextRow = Math.min(columns[colIdx].length - 1, rowIdx + 1);
        const next = columns[colIdx][nextRow];
        selectionState.setFocusedTask(next.id);
        scrollTaskIntoView(next.id);
      } else if (isUp) {
        const nextRow = Math.max(0, rowIdx - 1);
        const next = columns[colIdx][nextRow];
        selectionState.setFocusedTask(next.id);
        scrollTaskIntoView(next.id);
      } else if (isRight && layout === 'kanban') {
        const nextCol = Math.min(columns.length - 1, colIdx + 1);
        const nextRow = Math.min(columns[nextCol].length - 1, rowIdx);
        const next = columns[nextCol][nextRow];
        selectionState.setFocusedTask(next.id);
        scrollTaskIntoView(next.id);
      } else if (isLeft && layout === 'kanban') {
        const nextCol = Math.max(0, colIdx - 1);
        const nextRow = Math.min(columns[nextCol].length - 1, rowIdx);
        const next = columns[nextCol][nextRow];
        selectionState.setFocusedTask(next.id);
        scrollTaskIntoView(next.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, layout, lanes, tasks, openOverlay, updateTask, onRenameFocused]);
}

function scrollTaskIntoView(taskId: string) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-task-id="${taskId}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
