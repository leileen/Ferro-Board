import { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2 } from 'lucide-react';

import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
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
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { TaskCard } from './TaskCard';

interface SwimlaneRow {
  key: string;
  title: string;
  match: (task: TaskItem) => boolean;
  moveDto: SwimlaneMoveDto | null;
}

const PRIORITY_ROWS: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];

function laneContainerId(laneId: string, rowKey: string) {
  return `container::${laneId}::${rowKey}`;
}

function taskDragId(taskId: string, rowKey: string) {
  return `task::${taskId}::${rowKey}`;
}

function parseTaskDragId(id: string): { taskId: string; rowKey: string } | null {
  if (!id.startsWith('task::')) return null;
  const parts = id.split('::');
  if (parts.length < 3) return null;
  return { taskId: parts[1], rowKey: parts.slice(2).join('::') };
}

function parseContainerId(id: string): { laneId: string; rowKey: string } | null {
  if (!id.startsWith('container::')) return null;
  const parts = id.split('::');
  if (parts.length < 3) return null;
  return { laneId: parts[1], rowKey: parts.slice(2).join('::') };
}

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
  lane: Lane;
  count: number;
  canReorder: boolean;
  canDelete: boolean;
  onStartQuickAdd: () => void;
  onDelete: () => void;
}

function SortableLaneHeader({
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
      id: `lane::${lane.id}`,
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
          {count}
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
  projectKey: string;
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  modules: Module[];
  blockedTaskIds: string[];
  timeEntries: TimeEntry[];
  prefs: BoardPrefs;
}

export function KanbanBoard({
  projectKey,
  lanes,
  tasks,
  labels,
  modules,
  blockedTaskIds,
  timeEntries,
  prefs,
}: KanbanBoardProps) {
  const t = useT();
  const moveTask = useWorkspaceStore((s) => s.moveTask);
  const moveTaskToSwimlane = useWorkspaceStore((s) => s.moveTaskToSwimlane);
  const moveLane = useWorkspaceStore((s) => s.moveLane);
  const deleteLane = useWorkspaceStore((s) => s.deleteLane);
  const createTask = useWorkspaceStore((s) => s.createTask);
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
    openOverlay({ kind: 'task-sheet', taskId });
  };

  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [quickAddLaneId, setQuickAddLaneId] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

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

  const handleDragStart = (event: DragStartEvent) => {
    beginMutation('drag');
    setActiveDragId(String(event.active.id));
  };

  const handleDragCancel = () => {
    setActiveDragId(null);
    endMutation('drag');
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    try {
      if (!over || active.id === over.id) return;
      const activeId = String(active.id);
      const overId = String(over.id);

      // Lane header reorder (excludes backlog)
      if (activeId.startsWith('lane::') && overId.startsWith('lane::')) {
        const boardLanes = lanes.filter((l) => l.status !== 'backlog');
        const fromId = activeId.slice(6);
        const toId = overId.slice(6);
        const targetIndex = boardLanes.findIndex((l) => l.id === toId);
        if (targetIndex >= 0) {
          await moveLane(fromId, targetIndex);
        }
        return;
      }

      const dragged = parseTaskDragId(activeId);
      if (!dragged) return;

      let targetLaneId: string | null = null;
      let targetRowKey = dragged.rowKey;
      let targetIndex = 0;

      const overContainer = parseContainerId(overId);
      const overTask = parseTaskDragId(overId);

      if (overContainer) {
        targetLaneId = overContainer.laneId;
        targetRowKey = overContainer.rowKey;
        targetIndex = tasks.filter((item) => item.lane_id === targetLaneId).length;
      } else if (overTask) {
        const targetTaskObj = tasks.find((item) => item.id === overTask.taskId);
        if (!targetTaskObj) return;
        targetLaneId = targetTaskObj.lane_id;
        targetRowKey = overTask.rowKey;
        const laneList = tasks.filter(
          (item) => item.lane_id === targetLaneId && item.id !== dragged.taskId,
        );
        const idx = laneList.findIndex((item) => item.id === overTask.taskId);
        targetIndex = idx >= 0 ? idx : laneList.length;
      } else {
        return;
      }

      const draggedTaskObj = tasks.find((item) => item.id === dragged.taskId);
      const targetLaneObj = lanes.find((l) => l.id === targetLaneId);
      const movingBlockedToDoing =
        Boolean(draggedTaskObj) &&
        draggedTaskObj?.status !== 'doing' &&
        targetLaneObj?.status === 'doing' &&
        blockedSet.has(dragged.taskId);

      const targetRow = rows.find((r) => r.key === targetRowKey);
      if (prefs.swimlane !== 'none' && targetRow?.moveDto && targetRowKey !== dragged.rowKey) {
        let dto = targetRow.moveDto;
        if (dto.kind === 'label' && dragged.rowKey.startsWith('lbl-') && dragged.rowKey !== 'lbl-none') {
          dto = { ...dto, fromLabelId: dragged.rowKey.slice(4) };
        }
        await moveTaskToSwimlane(dragged.taskId, targetLaneId, targetIndex, dto);
      } else {
        await moveTask(dragged.taskId, targetLaneId, targetIndex);
      }

      if (movingBlockedToDoing) {
        void api
          .listTaskBlockers(dragged.taskId)
          .then((blockers) => {
            if (blockers.length === 0) return;
            const keys = blockers.map((b) => b.taskKey).join(', ');
            useToastStore.getState().pushToast({
              tone: 'warning',
              message: t('links.blockedDragWarning', { blockers: keys }),
              durationMs: 6000,
            });
          })
          .catch(() => {
            // Non-fatal toast helper
          });
      }
    } finally {
      endMutation('drag');
    }
  };

  const activeTask = useMemo(() => {
    if (!activeDragId) return null;
    const parsed = parseTaskDragId(activeDragId);
    if (!parsed) return null;
    return tasks.find((item) => item.id === parsed.taskId) ?? null;
  }, [activeDragId, tasks]);

  const handleQuickAddSubmit = async (laneId: string) => {
    const trimmed = quickAddTitle.trim();
    if (!trimmed) {
      setQuickAddLaneId(null);
      return;
    }
    const created = await createTask(laneId, trimmed, false);
    if (created) {
      setQuickAddTitle('');
      setQuickAddLaneId(null);
    }
  };

  const handleDeleteLane = async (lane: Lane) => {
    const fallback = lanes.find((l) => l.id !== lane.id);
    if (!fallback) return;
    await deleteLane(lane.id, fallback.id);
  };

  const boardLaneIds = lanes
    .filter((l) => l.status !== 'backlog')
    .map((l) => `lane::${l.id}`);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={(e) => void handleDragEnd(e)}
      onDragCancel={handleDragCancel}
    >
      <div className="flex flex-1 flex-col gap-4 overflow-auto px-5 pb-5 pt-1">
        <SortableContext
          items={boardLaneIds}
          strategy={horizontalListSortingStrategy}
        >
          {prefs.swimlane === 'none' ? (
            <div className="flex flex-1 gap-3.5 pb-2">
              {visibleLanes.map((lane, laneIdx) => {
                const laneTasks = tasksByLane.get(lane.id) ?? [];
                const cId = laneContainerId(lane.id, 'all');
                const isAdding = quickAddLaneId === lane.id;
                return (
                  <section
                    key={lane.id}
                    aria-label={lane.name}
                    className="fb-lane fb-stagger-item flex h-full min-h-[240px] w-[288px] shrink-0 flex-col overflow-hidden p-3"
                    style={{ '--stagger-i': laneIdx } as React.CSSProperties}
                  >
                    <SortableLaneHeader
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
                      items={laneTasks.map((item) => taskDragId(item.id, 'all'))}
                      strategy={verticalListSortingStrategy}
                    >
                      <DroppableCell
                        id={cId}
                        isEmpty={laneTasks.length === 0 && !isAdding}
                        emptyLabel={t('board.emptyLane')}
                      >
                        {laneTasks.map((task, taskIdx) => (
                          <TaskCard
                            key={task.id}
                            dragId={taskDragId(task.id, 'all')}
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
                            onToggleSelect={() => toggleSelect(task.id)}
                            onOpen={(e) =>
                              handleCardOpen(
                                e,
                                task.id,
                                laneTasks.map((item) => item.id),
                              )
                            }
                            onToggleTimer={() => handleToggleTimer(task.id)}
                          />
                        ))}

                        {isAdding ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleQuickAddSubmit(lane.id);
                            }}
                            className="flex flex-col gap-2 pt-1"
                          >
                            <input
                              autoFocus
                              value={quickAddTitle}
                              onChange={(e) => setQuickAddTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setQuickAddLaneId(null);
                              }}
                              placeholder={t('board.taskTitle')}
                              className="fb-input h-9 px-3 text-sm"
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
                        const cId = laneContainerId(lane.id, row.key);
                        return (
                          <div
                            key={cId}
                            className="fb-lane flex min-h-[88px] w-[288px] shrink-0 flex-col p-2.5"
                          >
                            <SortableContext
                              items={cellTasks.map((item) =>
                                taskDragId(item.id, row.key),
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
                                    dragId={taskDragId(task.id, row.key)}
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
                                    onToggleSelect={() => toggleSelect(task.id)}
                                    onOpen={(e) =>
                                      handleCardOpen(
                                        e,
                                        task.id,
                                        cellTasks.map((item) => item.id),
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

      <DragOverlay>
        {activeTask ? (
          <div className="w-72">
            <TaskCard
              dragId="overlay"
              task={activeTask}
              projectKey={projectKey}
              labels={labels}
              module={activeTask.module_id ? modulesById.get(activeTask.module_id) : undefined}
              blocked={blockedSet.has(activeTask.id)}
              timeEntries={timeEntriesByTask.get(activeTask.id) ?? []}
              prefs={prefs}
              onOpen={() => {}}
              onToggleTimer={() => {}}
              isOverlay
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
