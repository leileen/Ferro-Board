import { useMemo, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2 } from 'lucide-react';

import { SmartTaskInput } from '@/components/SmartTaskInput';
import {
  makeBoardCellId,
  makeBoardTaskId,
  makeLaneDragId,
} from '@/components/shell/RootDragCoordinator';
import { Badge, Button, RollingNumber, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { SmartTaskParseResult } from '@/lib/smartTaskParser';
import type {
  BoardPrefs,
  Lane,
  Module,
  Priority,
  SwimlaneMoveDto,
  TaskItem,
  TaskLabel,
  TimeEntry,
} from '@/lib/types';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { TaskCard } from './TaskCard';

interface SwimlaneRow {
  key: string;
  title: string;
  match: (task: TaskItem) => boolean;
  moveDto: SwimlaneMoveDto | null;
}

const PRIORITY_ROWS: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];

interface DroppableCellProps {
  id: string;
  children: React.ReactNode;
  isEmpty: boolean;
  emptyLabel: string;
}

function DroppableCell({ id, children, isEmpty, emptyLabel }: DroppableCellProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className="flex min-h-[72px] flex-1 flex-col gap-2 overflow-y-auto p-1 transition-colors"
      style={{
        borderRadius: 'var(--fb-radius-card)',
        background: isOver ? 'var(--fb-primary-container)' : 'transparent',
      }}
    >
      {children}
      {isEmpty ? (
        <div
          className="flex h-16 items-center justify-center text-[11px]"
          style={{
            color: 'var(--fb-on-surface-variant)',
            border: '1px dashed var(--fb-outline-variant)',
            borderRadius: 'var(--fb-radius-card)',
          }}
        >
          {emptyLabel}
        </div>
      ) : null}
    </div>
  );
}

interface SortableLaneHeaderProps {
  paneId: 'left' | 'right';
  lane: Lane;
  count: number;
  canReorder: boolean;
  canDelete: boolean;
  onStartQuickAdd: () => void;
  onDelete: () => void;
}

function SortableLaneHeader({
  paneId,
  lane,
  count,
  canReorder,
  canDelete,
  onStartQuickAdd,
  onDelete,
}: SortableLaneHeaderProps) {
  const t = useT();
  const renameLane = useWorkspaceStore((s) => s.renameLane);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(lane.name);

  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({
      id: makeLaneDragId(paneId, lane.id),
      disabled: !canReorder || editing,
    });

  const startEdit = () => {
    setDraft(lane.name);
    setEditing(true);
    beginMutation('inline-rename');
  };

  const commitEdit = async () => {
    const trimmed = draft.trim();
    setEditing(false);
    endMutation('inline-rename');
    if (trimmed && trimmed !== lane.name) {
      await renameLane(lane.id, trimmed);
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="mb-2 flex items-center justify-between gap-1.5 px-1"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {canReorder ? (
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${lane.name}`}
            className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center bg-transparent border-0 p-0"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            <GripVertical size={13} />
          </button>
        ) : null}

        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commitEdit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitEdit();
              if (e.key === 'Escape') {
                setEditing(false);
                endMutation('inline-rename');
              }
            }}
            className="fb-input h-6 min-w-0 flex-1 px-2 text-xs font-semibold"
          />
        ) : (
          <h2
            onDoubleClick={startEdit}
            title="Double-click to rename"
            className="fb-section-heading m-0 cursor-text truncate text-[13px]"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {lane.name}
          </h2>
        )}

        <Badge
          variant="default"
          className="tabular-nums px-2 py-0 text-[11px]"
          style={{
            background: 'var(--fb-surface-container-highest)',
            fontWeight: 'var(--fb-weight-heading, 700)',
          }}
        >
          <RollingNumber value={count} />
        </Badge>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Tooltip content={t('board.newTask')}>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={onStartQuickAdd}
            aria-label={`Add task to ${lane.name}`}
          >
            <Plus size={14} />
          </Button>
        </Tooltip>
        {canDelete ? (
          <Tooltip content={t('common.delete')}>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={onDelete}
              aria-label={`Delete ${lane.name}`}
            >
              <Trash2 size={12} />
            </Button>
          </Tooltip>
        ) : null}
      </div>
    </div>
  );
}

interface KanbanBoardProps {
  paneId?: 'left' | 'right';
  projectKey: string;
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  modules: Module[];
  blockedTaskIds: string[];
  timeEntries: TimeEntry[];
  prefs: BoardPrefs;
  inlineEditingTaskId?: string | null;
  onChangeInlineEditingTaskId?: (taskId: string | null) => void;
}

export function KanbanBoard({
  paneId = 'left',
  projectKey,
  lanes,
  tasks,
  labels,
  modules,
  blockedTaskIds,
  timeEntries,
  prefs,
  inlineEditingTaskId = null,
  onChangeInlineEditingTaskId,
}: KanbanBoardProps) {
  const t = useT();
  const deleteLane = useWorkspaceStore((s) => s.deleteLane);
  const createTask = useWorkspaceStore((s) => s.createTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const setTaskLabels = useWorkspaceStore((s) => s.setTaskLabels);
  const startTimer = useWorkspaceStore((s) => s.startTimer);
  const stopTimer = useWorkspaceStore((s) => s.stopTimer);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);
  const recurrenceRules = useWorkspaceStore((s) => s.recurrenceRules);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const selectedIds = useBoardSelectionStore((s) => s.selectedIds);
  const focusedTaskId = useBoardSelectionStore((s) => s.focusedTaskId);
  const toggleSelect = useBoardSelectionStore((s) => s.toggleSelect);
  const selectRange = useBoardSelectionStore((s) => s.selectRange);
  const setFocusedTask = useBoardSelectionStore((s) => s.setFocusedTask);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const handleCardOpen = (
    event: React.MouseEvent | React.KeyboardEvent,
    taskId: string,
    groupIds: string[],
    originEl?: HTMLElement | null,
  ) => {
    if ('metaKey' in event && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      toggleSelect(taskId);
      return;
    }
    if ('shiftKey' in event && event.shiftKey) {
      event.preventDefault();
      selectRange(groupIds, taskId);
      return;
    }
    setFocusedTask(taskId);
    const rect = originEl?.getBoundingClientRect();
    openOverlay({
      kind: 'task-sheet',
      taskId,
      originRect: rect
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : undefined,
    });
  };

  const [quickAddLaneId, setQuickAddLaneId] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [quickAddParsed, setQuickAddParsed] = useState<SmartTaskParseResult | null>(null);
  const [laneLimits, setLaneLimits] = useState<Record<string, number>>({});
  const boardContainerRef = useRef<HTMLDivElement>(null);
  const [marquee, setMarquee] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const setSelectedIds = useBoardSelectionStore((s) => s.setSelectedIds);
  const clearSelection = useBoardSelectionStore((s) => s.clearSelection);

  const handleMarqueeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    // ONLY start marquee when clicking directly on empty board background (never conflicts with DnD cards/buttons/headers)
    if (
      !target ||
      target.closest(
        '[data-task-id], button, input, textarea, select, a, [role="button"], .fb-task-card, .fb-lane-header',
      )
    ) {
      return;
    }
    const container = boardContainerRef.current;
    if (!container) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = Math.abs(ev.clientX - startX);
      const dy = Math.abs(ev.clientY - startY);
      if (!moved && dx < 6 && dy < 6) return;
      moved = true;
      setMarquee({ x0: startX, y0: startY, x1: ev.clientX, y1: ev.clientY });
      const left = Math.min(startX, ev.clientX);
      const right = Math.max(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY);
      const bottom = Math.max(startY, ev.clientY);
      const hits: string[] = [];
      container.querySelectorAll<HTMLElement>('[data-task-id]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom) {
          const id = el.dataset.taskId;
          if (id) hits.push(id);
        }
      });
      setSelectedIds(hits);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMarquee(null);
      if (!moved) {
        clearSelection();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const visibleLanes = useMemo(
    () =>
      prefs.showBacklogColumn
        ? lanes
        : lanes.filter((l) => l.status !== 'backlog'),
    [lanes, prefs.showBacklogColumn],
  );

  const rows = useMemo<SwimlaneRow[]>(() => {
    if (prefs.swimlane === 'priority') {
      return PRIORITY_ROWS.map((priority) => ({
        key: `prio-${priority}`,
        title: t(`priority.${priority}`),
        match: (task) => task.priority === priority,
        moveDto: { kind: 'priority', priority },
      }));
    }
    if (prefs.swimlane === 'module') {
      const moduleRows: SwimlaneRow[] = modules
        .filter((m) => !m.archived)
        .map((m) => ({
          key: `mod-${m.id}`,
          title: m.name,
          match: (task) => task.module_id === m.id,
          moveDto: { kind: 'module', moduleId: m.id },
        }));
      moduleRows.push({
        key: 'mod-none',
        title: t('common.none'),
        match: (task) => !task.module_id,
        moveDto: { kind: 'module', moduleId: null },
      });
      return moduleRows;
    }
    if (prefs.swimlane === 'label') {
      const labelRows: SwimlaneRow[] = labels.map((l) => ({
        key: `lbl-${l.id}`,
        title: l.name,
        match: (task) => task.label_ids.includes(l.id),
        moveDto: { kind: 'label', fromLabelId: null, toLabelId: l.id },
      }));
      labelRows.push({
        key: 'lbl-none',
        title: t('common.none'),
        match: (task) => task.label_ids.length === 0,
        moveDto: { kind: 'label', fromLabelId: null, toLabelId: null },
      });
      return labelRows;
    }
    return [{ key: 'all', title: '', match: () => true, moveDto: null }];
  }, [prefs.swimlane, modules, labels, t]);

  const blockedSet = useMemo(() => new Set(blockedTaskIds), [blockedTaskIds]);

  const modulesById = useMemo(() => {
    const map = new Map<string, Module>();
    for (const m of modules) map.set(m.id, m);
    return map;
  }, [modules]);

  const timeEntriesByTask = useMemo(() => {
    const map = new Map<string, TimeEntry[]>();
    for (const e of timeEntries) {
      const list = map.get(e.task_id);
      if (list) list.push(e);
      else map.set(e.task_id, [e]);
    }
    return map;
  }, [timeEntries]);

  const tasksByLane = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const item of tasks) {
      const list = map.get(item.lane_id);
      if (list) list.push(item);
      else map.set(item.lane_id, [item]);
    }
    return map;
  }, [tasks]);

  const handleToggleTimer = (taskId: string) => {
    const running = timeEntries.some(
      (e) => e.task_id === taskId && e.ended_at === null,
    );
    if (running) void stopTimer(taskId);
    else void startTimer(taskId);
  };

  const handleQuickAddSubmit = async (laneId: string) => {
    const trimmed = quickAddTitle.trim();
    if (!trimmed) {
      setQuickAddLaneId(null);
      return;
    }
    const cleanTitle = quickAddParsed?.cleanTitle || trimmed;
    const created = await createTask(laneId, cleanTitle, false);
    if (created) {
      if (quickAddParsed?.priority || quickAddParsed?.dueDate) {
        await updateTask({
          ...created,
          priority: quickAddParsed.priority ?? created.priority,
          due_date: quickAddParsed.dueDate ?? created.due_date,
        });
      }
      if (quickAddParsed && quickAddParsed.labelIds.length > 0) {
        await setTaskLabels(created.id, quickAddParsed.labelIds);
      }
      setQuickAddTitle('');
      setQuickAddParsed(null);
      setQuickAddLaneId(null);
    }
  };

  const handleStartInlineEdit = (taskId: string) => {
    beginMutation('inline-task-rename');
    onChangeInlineEditingTaskId?.(taskId);
  };

  const handleCancelInlineEdit = () => {
    onChangeInlineEditingTaskId?.(null);
    endMutation('inline-task-rename');
  };

  const handleCommitInlineEdit = async (task: TaskItem, nextTitle: string) => {
    onChangeInlineEditingTaskId?.(null);
    endMutation('inline-task-rename');
    if (nextTitle.trim() && nextTitle.trim() !== task.title) {
      await updateTask({ ...task, title: nextTitle.trim() }, true);
    }
  };

  const handleDeleteLane = async (lane: Lane) => {
    const fallback = lanes.find((l) => l.id !== lane.id);
    if (!fallback) return;
    await deleteLane(lane.id, fallback.id);
  };

  const boardLaneIds = lanes
    .filter((l) => l.status !== 'backlog')
    .map((l) => makeLaneDragId(paneId, l.id));

  return (
      <div
        ref={boardContainerRef}
        onPointerDown={handleMarqueeStart}
        className="relative flex flex-1 flex-col gap-4 overflow-auto px-5 pb-5 pt-1"
      >
        {marquee ? (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed z-50 rounded-md"
            style={{
              left: 0,
              top: 0,
              transform: `translate3d(${Math.min(marquee.x0, marquee.x1)}px, ${Math.min(marquee.y0, marquee.y1)}px, 0)`,
              width: Math.abs(marquee.x1 - marquee.x0),
              height: Math.abs(marquee.y1 - marquee.y0),
              background: 'color-mix(in oklab, var(--fb-primary) 16%, transparent)',
              border: '1.5px solid var(--fb-primary)',
            }}
          />
        ) : null}
        <SortableContext
          items={boardLaneIds}
          strategy={horizontalListSortingStrategy}
        >
          {prefs.swimlane === 'none' ? (
            <div className="flex flex-1 gap-3.5 pb-2">
              {visibleLanes.map((lane, laneIdx) => {
                const laneTasks = tasksByLane.get(lane.id) ?? [];
                const limit = laneLimits[lane.id] ?? 60;
                const renderedTasks =
                  laneTasks.length > limit ? laneTasks.slice(0, limit) : laneTasks;
                const remainingCount = laneTasks.length - renderedTasks.length;
                const cId = makeBoardCellId(paneId, lane.id, 'all');
                const isAdding = quickAddLaneId === lane.id;
                return (
                  <section
                    key={lane.id}
                    aria-label={lane.name}
                    className="fb-lane fb-stagger-item flex h-full min-h-[240px] w-[288px] shrink-0 flex-col overflow-hidden p-3"
                    style={{ '--stagger-i': laneIdx } as React.CSSProperties}
                  >
                    <SortableLaneHeader
                      paneId={paneId}
                      lane={lane}
                      count={laneTasks.length}
                      canReorder={lane.status !== 'backlog'}
                      canDelete={lane.status !== 'backlog' && lanes.length > 2}
                      onStartQuickAdd={() => {
                        setQuickAddLaneId(lane.id);
                        setQuickAddTitle('');
                      }}
                      onDelete={() => void handleDeleteLane(lane)}
                    />

                    <SortableContext
                      items={renderedTasks.map((item) => makeBoardTaskId(paneId, item.id, 'all'))}
                      strategy={verticalListSortingStrategy}
                    >
                      <DroppableCell
                        id={cId}
                        isEmpty={laneTasks.length === 0 && !isAdding}
                        emptyLabel={t('board.emptyLane')}
                      >
                        {renderedTasks.map((task, taskIdx) => (
                          <TaskCard
                            key={task.id}
                            dragId={makeBoardTaskId(paneId, task.id, 'all')}
                            staggerIndex={laneIdx + taskIdx}
                            task={task}
                            projectKey={projectKey}
                            labels={labels}
                            module={task.module_id ? modulesById.get(task.module_id) : undefined}
                            blocked={blockedSet.has(task.id)}
                            isRecurring={Boolean(recurrenceRules[task.id])}
                            timeEntries={timeEntriesByTask.get(task.id) ?? []}
                            prefs={prefs}
                            selected={selectedSet.has(task.id)}
                            focused={focusedTaskId === task.id}
                            isInlineEditing={inlineEditingTaskId === task.id}
                            onStartInlineEdit={() => handleStartInlineEdit(task.id)}
                            onCommitInlineEdit={(nextTitle) =>
                              void handleCommitInlineEdit(task, nextTitle)
                            }
                            onCancelInlineEdit={handleCancelInlineEdit}
                            onQuickPriorityChange={(priority) =>
                              void updateTask({ ...task, priority }, true)
                            }
                            onQuickDueDateChange={(dueDate) =>
                              void updateTask({ ...task, due_date: dueDate }, true)
                            }
                            onToggleSelect={() => toggleSelect(task.id)}
                            onOpen={(e, originEl) =>
                              handleCardOpen(
                                e,
                                task.id,
                                laneTasks.map((item) => item.id),
                                originEl,
                              )
                            }
                            onToggleTimer={() => handleToggleTimer(task.id)}
                          />
                        ))}

                        {remainingCount > 0 ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="w-full justify-center text-[11px]"
                            onClick={() =>
                              setLaneLimits((prev) => ({
                                ...prev,
                                [lane.id]: (prev[lane.id] ?? 60) + 60,
                              }))
                            }
                          >
                            {t('board.loadMore', { count: remainingCount })}
                          </Button>
                        ) : null}

                        {isAdding ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleQuickAddSubmit(lane.id);
                            }}
                            className="flex flex-col gap-2 pt-1"
                          >
                            <SmartTaskInput
                              autoFocus
                              compact
                              value={quickAddTitle}
                              onChange={setQuickAddTitle}
                              onParsedChange={setQuickAddParsed}
                              labels={labels}
                              resetToken={quickAddLaneId ?? ''}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setQuickAddLaneId(null);
                              }}
                              placeholder={t('board.taskTitle')}
                              className="fb-input h-9 w-full px-3 text-sm"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setQuickAddLaneId(null)}
                              >
                                {t('common.cancel')}
                              </Button>
                              <Button variant="primary" size="sm" type="submit">
                                {t('common.add')}
                              </Button>
                            </div>
                          </form>
                        ) : null}
                      </DroppableCell>
                    </SortableContext>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {/* Lane column header strip */}
              <div className="flex gap-4">
                {visibleLanes.map((lane) => (
                  <div
                    key={lane.id}
                    className="w-[288px] shrink-0 px-2"
                  >
                    <SortableLaneHeader
                      paneId={paneId}
                      lane={lane}
                      count={(tasksByLane.get(lane.id) ?? []).length}
                      canReorder={lane.status !== 'backlog'}
                      canDelete={lane.status !== 'backlog' && lanes.length > 2}
                      onStartQuickAdd={() => {
                        setQuickAddLaneId(lane.id);
                        setQuickAddTitle('');
                      }}
                      onDelete={() => void handleDeleteLane(lane)}
                    />
                  </div>
                ))}
              </div>

              {/* Swimlane rows */}
              {rows.map((row) => {
                const rowTasks = tasks.filter(row.match);
                return (
                  <div key={row.key} className="flex flex-col gap-2">
                    <div className="sticky left-0 z-10 flex w-fit items-center gap-2 px-1">
                      <span
                        className="text-xs font-semibold"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {row.title}
                      </span>
                      <Badge variant="outline" className="tabular-nums">
                        {rowTasks.length}
                      </Badge>
                    </div>
                    <div className="flex gap-4">
                      {visibleLanes.map((lane) => {
                        const cellTasks = rowTasks.filter(
                          (item) => item.lane_id === lane.id,
                        );
                        const cId = makeBoardCellId(paneId, lane.id, row.key);
                        return (
                          <div
                            key={cId}
                            className="fb-lane flex min-h-[88px] w-[288px] shrink-0 flex-col p-2.5"
                          >
                            <SortableContext
                              items={cellTasks.map((item) =>
                                makeBoardTaskId(paneId, item.id, row.key),
                              )}
                              strategy={verticalListSortingStrategy}
                            >
                              <DroppableCell
                                id={cId}
                                isEmpty={cellTasks.length === 0}
                                emptyLabel={t('board.emptyLane')}
                              >
                                {cellTasks.map((task, cellIdx) => (
                                  <TaskCard
                                    key={`${task.id}-${row.key}`}
                                    dragId={makeBoardTaskId(paneId, task.id, row.key)}
                                    staggerIndex={cellIdx}
                                    task={task}
                                    projectKey={projectKey}
                                    labels={labels}
                                    module={
                                      task.module_id
                                        ? modulesById.get(task.module_id)
                                        : undefined
                                    }
                                    blocked={blockedSet.has(task.id)}
                                    isRecurring={Boolean(recurrenceRules[task.id])}
                                    timeEntries={timeEntriesByTask.get(task.id) ?? []}
                                    prefs={prefs}
                                    selected={selectedSet.has(task.id)}
                                    focused={focusedTaskId === task.id}
                                    isInlineEditing={inlineEditingTaskId === task.id}
                                    onStartInlineEdit={() => handleStartInlineEdit(task.id)}
                                    onCommitInlineEdit={(nextTitle) =>
                                      void handleCommitInlineEdit(task, nextTitle)
                                    }
                                    onCancelInlineEdit={handleCancelInlineEdit}
                                    onQuickPriorityChange={(priority) =>
                                      void updateTask({ ...task, priority }, true)
                                    }
                                    onQuickDueDateChange={(dueDate) =>
                                      void updateTask({ ...task, due_date: dueDate }, true)
                                    }
                                    onToggleSelect={() => toggleSelect(task.id)}
                                    onOpen={(e, originEl) =>
                                      handleCardOpen(
                                        e,
                                        task.id,
                                        cellTasks.map((item) => item.id),
                                        originEl,
                                      )
                                    }
                                    onToggleTimer={() => handleToggleTimer(task.id)}
                                  />
                                ))}
                              </DroppableCell>
                            </SortableContext>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SortableContext>
      </div>
  );
}
