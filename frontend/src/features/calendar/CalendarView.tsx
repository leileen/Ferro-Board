import { lazy, memo, Suspense, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Repeat,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { paletteHex } from '@/design-system/spaceTheme';
import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useLocaleStore, useT, type TranslationKey } from '@/i18n';
import type { Priority, Project, TaskItem } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  addDays,
  addMonths,
  computeCycleBarsForWeek,
  formatCalendarHeader,
  getMonthGrid,
  getWeekGrid,
  toLocalIsoDate,
  type CalendarDay,
} from './calendarUtils';

const TimeBlockingView = lazy(() =>
  import('./TimeBlockingView').then((m) => ({ default: m.TimeBlockingView })),
);

const WEEKDAY_KEYS: TranslationKey[] = [
  'calendar.weekday.mon',
  'calendar.weekday.tue',
  'calendar.weekday.wed',
  'calendar.weekday.thu',
  'calendar.weekday.fri',
  'calendar.weekday.sat',
  'calendar.weekday.sun',
];

const PRIORITY_DOT: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

const CYCLE_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

function taskDotColor(task: TaskItem, projectColor: string): string {
  if (task.priority !== 'none') return PRIORITY_DOT[task.priority];
  return projectColor;
}

interface DraggableTaskPillProps {
  task: TaskItem;
  projectKey: string;
  dotColor: string;
  compact?: boolean;
  isRecurring?: boolean;
  onOpen: () => void;
  isOverlay?: boolean;
}

function DraggableTaskPill({
  task,
  projectKey,
  dotColor,
  compact = false,
  isRecurring = false,
  onOpen,
  isOverlay = false,
}: DraggableTaskPillProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `cal-task::${task.id}`,
    disabled: isOverlay,
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="fb-btn flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-left text-[11px] font-medium"
      style={{
        background: isOverlay ? 'var(--fb-overlay-bg)' : 'var(--fb-card-bg)',
        color: 'var(--fb-on-surface)',
        border: '1px solid var(--fb-card-border)',
        borderRadius: '10px',
        opacity: isDragging ? 0.35 : task.status === 'done' ? 0.62 : 1,
        boxShadow: isOverlay ? 'var(--fb-shadow-elevated)' : 'var(--fb-shadow-card)',
        textDecoration: task.status === 'done' ? 'line-through' : 'none',
      }}
      title={`${projectKey}-${task.number}: ${task.title}`}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: dotColor }}
      />
      {!compact ? (
        <span
          className="tabular-nums shrink-0 text-[10px]"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {projectKey}-{task.number}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{task.title}</span>
      {isRecurring ? (
        <Repeat
          size={10}
          className="shrink-0 opacity-75"
          aria-label="Recurring task"
        />
      ) : null}
    </button>
  );
}

interface CalendarDayCellProps {
  day: CalendarDay;
  tasks: TaskItem[];
  projectKey: string;
  projectColor: string;
  isWeekMode: boolean;
  recurrenceIds: Set<string>;
  onAddTask: (isoDate: string) => void;
  onOpenTask: (taskId: string) => void;
}

const CalendarDayCell = memo(function CalendarDayCell({
  day,
  tasks,
  projectKey,
  projectColor,
  isWeekMode,
  recurrenceIds,
  onAddTask,
  onOpenTask,
}: CalendarDayCellProps) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({
    id: `cal-day::${day.iso}`,
  });

  const maxVisible = isWeekMode ? 14 : 3;
  const visible = tasks.slice(0, maxVisible);
  const hiddenCount = Math.max(0, tasks.length - visible.length);

  return (
    <div
      ref={setNodeRef}
      data-calendar-date={day.iso}
      className="group relative flex min-w-0 flex-col gap-1 p-1.5 transition-colors"
      style={{
        minHeight: isWeekMode ? '22rem' : '6.8rem',
        background: isOver
          ? 'var(--fb-primary-container)'
          : day.inCurrentMonth || isWeekMode
            ? 'transparent'
            : 'rgba(120, 120, 128, 0.045)',
        borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
        borderRight: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
      }}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className="tabular-nums inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px]"
          style={{
            background: day.isToday ? 'var(--fb-primary)' : 'transparent',
            color: day.isToday
              ? 'var(--fb-on-primary)'
              : day.inCurrentMonth || isWeekMode
                ? 'var(--fb-on-surface)'
                : 'var(--fb-on-surface-variant)',
            fontWeight: day.isToday ? 700 : 500,
            opacity: day.inCurrentMonth || isWeekMode || day.isToday ? 1 : 0.6,
          }}
        >
          {day.dayOfMonth}
        </span>

        <button
          type="button"
          onClick={() => onAddTask(day.iso)}
          aria-label={t('calendar.addTaskOnDay', { date: day.iso })}
          title={t('calendar.addTaskOnDay', { date: day.iso })}
          className="fb-btn flex h-5 w-5 cursor-pointer items-center justify-center border-0 bg-transparent p-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
          style={{
            color: 'var(--fb-on-surface-variant)',
            borderRadius: 'var(--fb-radius-pill)',
          }}
        >
          <Plus size={13} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {visible.map((task) => (
          <DraggableTaskPill
            key={task.id}
            task={task}
            projectKey={projectKey}
            dotColor={taskDotColor(task, projectColor)}
            compact={!isWeekMode}
            isRecurring={recurrenceIds.has(task.id)}
            onOpen={() => onOpenTask(task.id)}
          />
        ))}
        {hiddenCount > 0 ? (
          <span
            className="px-1.5 text-[10px] font-medium"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('calendar.moreCount', { count: hiddenCount })}
          </span>
        ) : null}
      </div>
    </div>
  );
});

interface UnscheduledDropZoneProps {
  tasks: TaskItem[];
  projectKey: string;
  projectColor: string;
  onOpenTask: (taskId: string) => void;
}

function UnscheduledDropZone({
  tasks,
  projectKey,
  projectColor,
  onOpenTask,
}: UnscheduledDropZoneProps) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: 'cal-unscheduled' });

  return (
    <aside
      ref={setNodeRef}
      aria-label={t('calendar.unscheduled')}
      className="fb-lane flex w-56 shrink-0 flex-col overflow-hidden p-3 xl:w-64"
      style={{
        background: isOver ? 'var(--fb-primary-container)' : undefined,
      }}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <span
          className="fb-section-heading text-xs"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {t('calendar.unscheduled')}
        </span>
        <Badge variant="default" className="tabular-nums">
          {tasks.length}
        </Badge>
      </div>

      {tasks.length === 0 ? (
        <div
          className="flex flex-1 items-center justify-center rounded-[var(--fb-radius-card)] p-4 text-center text-xs"
          style={{
            color: 'var(--fb-on-surface-variant)',
            border: '1px dashed var(--fb-outline-variant)',
          }}
        >
          {isOver ? t('calendar.dropToUnschedule') : t('calendar.noUnscheduled')}
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {tasks.map((task) => (
            <DraggableTaskPill
              key={task.id}
              task={task}
              projectKey={projectKey}
              dotColor={taskDotColor(task, projectColor)}
              onOpen={() => onOpenTask(task.id)}
            />
          ))}
        </div>
      )}
    </aside>
  );
}

interface CalendarViewProps {
  project: Project;
}

export function CalendarView({ project }: CalendarViewProps) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const locale = useLocaleStore((s) => s.locale);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const cycles = useWorkspaceStore((s) => s.cycles);
  const recurrenceRules = useWorkspaceStore((s) => s.recurrenceRules);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [mode, setMode] = useState<'month' | 'week' | 'time-block'>('month');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [unscheduledOpen, setUnscheduledOpen] = useState(true);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  const todayIsoStr = useMemo(() => toLocalIsoDate(new Date()), []);
  const recurrenceIds = useMemo(
    () => new Set(Object.keys(recurrenceRules)),
    [recurrenceRules],
  );
  const projectColor = project.theme_colors[0] ?? paletteHex(project.color);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const activeTasks = useMemo(
    () => tasks.filter((item) => !item.archived_at),
    [tasks],
  );

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const item of activeTasks) {
      if (!item.due_date) continue;
      const key = item.due_date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [activeTasks]);

  const unscheduledTasks = useMemo(
    () => activeTasks.filter((item) => !item.due_date),
    [activeTasks],
  );

  const weeks = useMemo(
    () =>
      mode === 'month'
        ? getMonthGrid(anchorDate, todayIsoStr)
        : [getWeekGrid(anchorDate, todayIsoStr)],
    [mode, anchorDate, todayIsoStr],
  );

  const headerTitle = formatCalendarHeader(
    anchorDate,
    mode === 'time-block' ? 'week' : mode,
    locale,
  );

  const cycleColorMap = useMemo(() => {
    const map = new Map<string, string>();
    cycles.forEach((c, idx) => {
      map.set(c.id, CYCLE_COLORS[idx % CYCLE_COLORS.length]);
    });
    return map;
  }, [cycles]);

  const activeTask = activeTaskId
    ? activeTasks.find((item) => item.id === activeTaskId) ?? null
    : null;

  const handleNavigate = (dir: -1 | 0 | 1) => {
    if (dir === 0) {
      setAnchorDate(new Date());
      return;
    }
    setAnchorDate((prev) =>
      mode === 'month' ? addMonths(prev, dir) : addDays(prev, dir * (mode === 'time-block' ? 1 : 7)),
    );
  };

  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (!id.startsWith('cal-task::')) return;
    beginMutation('calendar-drag');
    setActiveTaskId(id.slice('cal-task::'.length));
  };

  const handleDragCancel = () => {
    setActiveTaskId(null);
    endMutation('calendar-drag');
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveTaskId(null);
    try {
      const { active, over } = event;
      if (!over) return;
      const activeId = String(active.id);
      const overId = String(over.id);
      if (!activeId.startsWith('cal-task::')) return;

      const taskId = activeId.slice('cal-task::'.length);
      const targetTask = activeTasks.find((item) => item.id === taskId);
      if (!targetTask) return;

      if (overId.startsWith('cal-day::')) {
        const newDue = overId.slice('cal-day::'.length);
        if (targetTask.due_date?.slice(0, 10) !== newDue) {
          await updateTask({ ...targetTask, due_date: newDue });
        }
      } else if (overId === 'cal-unscheduled' && targetTask.due_date !== null) {
        await updateTask({ ...targetTask, due_date: null });
      }
    } finally {
      endMutation('calendar-drag');
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragCancel={handleDragCancel}
      onDragEnd={(e) => void handleDragEnd(e)}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
          <div className="flex items-center gap-3">
            <div>
              <h1
                className="fb-page-title m-0 capitalize"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {headerTitle}
              </h1>
              <p
                className="m-0 mt-0.5 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {project.name} · {cycles.length} {t('nav.cycles').toLowerCase()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month / Week / Time-Block segmented toggle */}
            <div className="fb-toolbar-group inline-flex items-center p-0.5">
              {(['month', 'week', 'time-block'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-active={mode === m ? 'true' : undefined}
                  onClick={() => setMode(m)}
                  className="fb-segment-select h-7 px-3 text-xs"
                >
                  {t(
                    m === 'month'
                      ? 'calendar.month'
                      : m === 'week'
                        ? 'calendar.week'
                        : 'calendar.timeBlock',
                  )}
                </button>
              ))}
            </div>

            {/* Navigation */}
            <div className="fb-toolbar-group inline-flex items-center gap-0.5 p-0.5">
              <Tooltip content={t('calendar.prev')}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label={t('calendar.prev')}
                  onClick={() => handleNavigate(-1)}
                >
                  <ChevronLeft size={14} />
                </Button>
              </Tooltip>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => handleNavigate(0)}
              >
                {t('calendar.today')}
              </Button>
              <Tooltip content={t('calendar.next')}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label={t('calendar.next')}
                  onClick={() => handleNavigate(1)}
                >
                  <ChevronRight size={14} />
                </Button>
              </Tooltip>
            </div>

            <Button
              variant={unscheduledOpen ? 'tonal' : 'secondary'}
              size="sm"
              className="h-8"
              onClick={() => setUnscheduledOpen((v) => !v)}
            >
              {unscheduledOpen ? (
                <PanelRightClose size={14} />
              ) : (
                <PanelRightOpen size={14} />
              )}
              {unscheduledOpen
                ? t('calendar.hideUnscheduled')
                : t('calendar.showUnscheduled', { count: unscheduledTasks.length })}
            </Button>
          </div>
        </div>

        {/* Main area: Time-Block View OR Calendar Grid + Collapsible Unscheduled Panel */}
        {mode === 'time-block' ? (
          <Suspense
            fallback={
              <div
                className="flex flex-1 items-center justify-center p-8 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('common.loading')}
              </div>
            }
          >
            <TimeBlockingView project={project} anchorDate={anchorDate} />
          </Suspense>
        ) : (
        <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden px-5 pb-5">
          <div className="fb-lane flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Weekday header row */}
            <div
              className="grid shrink-0 grid-cols-7"
              style={{ background: 'var(--fb-surface-container-low)' }}
            >
              {WEEKDAY_KEYS.map((key) => (
                <div
                  key={key}
                  className="px-2 py-2 text-center text-[11px] font-semibold"
                  style={{
                    color: 'var(--fb-on-surface-variant)',
                    borderRight:
                      '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                  }}
                >
                  {t(key)}
                </div>
              ))}
            </div>

            {/* Week rows + Cycle banner strips */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {weeks.map((week, weekIdx) => {
                const cycleBars = computeCycleBarsForWeek(week, cycles);
                return (
                  <div key={week[0].iso ?? weekIdx} className="relative flex flex-col">
                    {cycleBars.length > 0 ? (
                      <div
                        className="grid grid-cols-7 gap-y-0.5 px-1 py-1"
                        style={{
                          background: 'var(--fb-surface-container-low)',
                          borderTop:
                            '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                        }}
                      >
                        {cycleBars.map((bar) => {
                          const color =
                            cycleColorMap.get(bar.cycle.id) ?? '#6366f1';
                          return (
                            <div
                              key={`${bar.cycle.id}-${weekIdx}`}
                              style={{
                                gridColumn: `${bar.startCol + 1} / span ${bar.spanCols}`,
                                background: isDark ? `${color}30` : `${color}22`,
                                color: isDark
                                  ? `color-mix(in srgb, ${color} 78%, #ffffff)`
                                  : `color-mix(in srgb, ${color} 66%, #0f172a)`,
                                borderLeft: bar.isClippedStart
                                  ? 'none'
                                  : `3px solid ${color}`,
                                borderRadius: `${bar.isClippedStart ? 0 : 6}px ${bar.isClippedEnd ? 0 : 6}px ${bar.isClippedEnd ? 0 : 6}px ${bar.isClippedStart ? 0 : 6}px`,
                              }}
                              className="flex items-center gap-1.5 truncate px-2 py-0.5 text-[10px] font-semibold"
                              title={`${bar.cycle.name} (${bar.cycle.start_date} → ${bar.cycle.end_date})`}
                            >
                              <CalendarRange size={10} className="shrink-0" />
                              <span className="truncate">{bar.cycle.name}</span>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-7">
                      {week.map((day) => (
                        <CalendarDayCell
                          key={day.iso}
                          day={day}
                          tasks={tasksByDate.get(day.iso) ?? []}
                          projectKey={project.key}
                          projectColor={projectColor}
                          isWeekMode={mode === 'week'}
                          recurrenceIds={recurrenceIds}
                          onAddTask={(dueDate) =>
                            openOverlay({
                              kind: 'create-task',
                              laneId: lanes[0]?.id,
                              dueDate,
                            })
                          }
                          onOpenTask={(taskId) =>
                            openOverlay({ kind: 'task-sheet', taskId })
                          }
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {unscheduledOpen ? (
            <UnscheduledDropZone
              tasks={unscheduledTasks}
              projectKey={project.key}
              projectColor={projectColor}
              onOpenTask={(taskId) =>
                openOverlay({ kind: 'task-sheet', taskId })
              }
            />
          ) : null}
        </div>
        )}
      </div>

      <DragOverlay>
        {activeTask ? (
          <div className="w-48">
            <DraggableTaskPill
              task={activeTask}
              projectKey={project.key}
              dotColor={taskDotColor(activeTask, projectColor)}
              onOpen={() => {}}
              isOverlay
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
