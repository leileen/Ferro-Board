import { formatLocalIsoDate } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type {
  Cycle,
  HeatmapDay,
  Priority,
  Project,
  TaskItem,
  TimeBlock,
} from '@/lib/types';
import type { UndoExecutor, UndoOperation } from '@/stores/useUndoStore';

export type HomeMode = 'day' | 'week' | 'focus' | 'cards';

export const PRIORITY_WEIGHT: Record<Priority, number> = {
  urgent: 200,
  high: 150,
  medium: 80,
  low: 30,
  none: 0,
};

export const PRIORITY_DOT_COLOR: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

export const PRIORITY_CYCLE: Priority[] = [
  'none',
  'low',
  'medium',
  'high',
  'urgent',
];

export interface WeekDayGroup {
  date: string;
  isToday: boolean;
  tasks: TaskItem[];
}

export interface HomeTaskBuckets {
  totalOpenCount: number;
  projectOpenCounts: Record<string, number>;
  openTasks: TaskItem[];
  overdue: TaskItem[];
  affectedOverdueProjects: number;
  dueToday: TaskItem[];
  upcomingThisWeek: TaskItem[];
  inProgress: TaskItem[];
  todaySection: TaskItem[];
  upcomingSection: TaskItem[];
  topFocus: TaskItem[];
  focusQueue: TaskItem[];
  weekGroups: WeekDayGroup[];
}

function compareByPriorityThenNumber(a: TaskItem, b: TaskItem): number {
  const pa = PRIORITY_WEIGHT[a.priority] ?? 0;
  const pb = PRIORITY_WEIGHT[b.priority] ?? 0;
  if (pa !== pb) return pb - pa;
  if (a.status === 'doing' && b.status !== 'doing') return -1;
  if (b.status === 'doing' && a.status !== 'doing') return 1;
  return a.number - b.number;
}

export function computeHomeTaskBuckets(
  allTasks: TaskItem[],
  projects: Pick<Project, 'id' | 'archived'>[],
  opts: {
    selectedProjectId: string | null;
    today: string;
    weekEnd: string;
    pinnedTaskIds?: ReadonlySet<string>;
  },
): HomeTaskBuckets {
  const { selectedProjectId, today, weekEnd, pinnedTaskIds } = opts;
  const archivedProjectIds = new Set(
    projects.filter((p) => p.archived).map((p) => p.id),
  );

  const projectOpenCounts: Record<string, number> = {};
  const allActiveOpen: TaskItem[] = [];

  for (const task of allTasks) {
    if (task.archived_at) continue;
    if (task.status === 'done') continue;
    if (archivedProjectIds.has(task.project_id)) continue;
    allActiveOpen.push(task);
    projectOpenCounts[task.project_id] =
      (projectOpenCounts[task.project_id] ?? 0) + 1;
  }

  const openTasks = selectedProjectId
    ? allActiveOpen.filter((item) => item.project_id === selectedProjectId)
    : allActiveOpen;

  const overdue: TaskItem[] = [];
  const overdueProjectSet = new Set<string>();
  const dueToday: TaskItem[] = [];
  const upcomingThisWeek: TaskItem[] = [];
  const inProgress: TaskItem[] = [];
  const todayMap = new Map<string, TaskItem>();
  const undatedOpen: TaskItem[] = [];

  for (const task of openTasks) {
    const due = task.due_date ? task.due_date.slice(0, 10) : null;
    const isOverdue = Boolean(due && due < today);

    if (isOverdue) {
      overdue.push(task);
      overdueProjectSet.add(task.project_id);
      continue;
    }

    if (due === today) {
      dueToday.push(task);
      todayMap.set(task.id, task);
    } else if (due && due > today && due <= weekEnd) {
      upcomingThisWeek.push(task);
    } else if (!due) {
      undatedOpen.push(task);
    }

    if (task.status === 'doing') {
      inProgress.push(task);
      todayMap.set(task.id, task);
    }
  }

  overdue.sort((a, b) => {
    const da = (a.due_date ?? '').slice(0, 10);
    const db = (b.due_date ?? '').slice(0, 10);
    if (da !== db) return da.localeCompare(db);
    return compareByPriorityThenNumber(a, b);
  });

  dueToday.sort(compareByPriorityThenNumber);
  inProgress.sort(compareByPriorityThenNumber);

  const todaySection = Array.from(todayMap.values()).sort(
    compareByPriorityThenNumber,
  );

  upcomingThisWeek.sort((a, b) => {
    const da = (a.due_date ?? '').slice(0, 10);
    const db = (b.due_date ?? '').slice(0, 10);
    if (da !== db) return da.localeCompare(db);
    return compareByPriorityThenNumber(a, b);
  });

  const upcomingSection: TaskItem[] = [
    ...upcomingThisWeek.filter((item) => !todayMap.has(item.id)),
    ...undatedOpen
      .filter((item) => !todayMap.has(item.id))
      .sort(compareByPriorityThenNumber),
  ];

  // Top 3 Focus selection (deterministic scoring)
  const scoreFocus = (task: TaskItem): number => {
    const due = task.due_date ? task.due_date.slice(0, 10) : null;
    const isPinned = pinnedTaskIds?.has(task.id) ? 1000 : 0;
    const isDoing = task.status === 'doing' ? 400 : 0;
    const isDueToday = due === today ? 300 : 0;
    const prio = PRIORITY_WEIGHT[task.priority] ?? 0;
    const isOverdue = due && due < today ? 10 : 0;
    return isPinned + isDoing + isDueToday + prio + isOverdue;
  };

  const focusCandidates = [...openTasks].sort((a, b) => {
    const sa = scoreFocus(a);
    const sb = scoreFocus(b);
    if (sa !== sb) return sb - sa;
    return a.number - b.number;
  });

  const topFocus = focusCandidates.slice(0, 3);
  const topFocusIds = new Set(topFocus.map((t) => t.id));

  let focusQueue = todaySection.filter((t) => !topFocusIds.has(t.id));
  if (focusQueue.length === 0) {
    focusQueue = openTasks
      .filter(
        (t) =>
          !topFocusIds.has(t.id) &&
          !(t.due_date && t.due_date.slice(0, 10) < today) &&
          (t.priority === 'urgent' || t.priority === 'high'),
      )
      .sort(compareByPriorityThenNumber);
  }

  // Week grouping by due_date
  const weekMap = new Map<string, TaskItem[]>();
  for (const task of [...dueToday, ...upcomingThisWeek]) {
    const date = (task.due_date ?? '').slice(0, 10);
    if (!date) continue;
    const bucket = weekMap.get(date) ?? [];
    bucket.push(task);
    weekMap.set(date, bucket);
  }
  const weekGroups: WeekDayGroup[] = Array.from(weekMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, tasks]) => ({
      date,
      isToday: date === today,
      tasks: tasks.sort(compareByPriorityThenNumber),
    }));

  return {
    totalOpenCount: allActiveOpen.length,
    projectOpenCounts,
    openTasks,
    overdue,
    affectedOverdueProjects: overdueProjectSet.size,
    dueToday,
    upcomingThisWeek,
    inProgress,
    todaySection,
    upcomingSection,
    topFocus,
    focusQueue,
    weekGroups,
  };
}

export function buildMoveAllOverdueToTodayOps(
  overdueTasks: TaskItem[],
  today: string,
): { operations: UndoOperation[]; updatedTasks: TaskItem[] } {
  const operations: UndoOperation[] = [];
  const updatedTasks: TaskItem[] = [];
  for (const task of overdueTasks) {
    if ((task.due_date ?? '').slice(0, 10) === today) continue;
    operations.push({
      kind: 'task-fields',
      taskId: task.id,
      before: { due_date: task.due_date },
      after: { due_date: today },
    });
    updatedTasks.push({ ...task, due_date: today });
  }
  return { operations, updatedTasks };
}

export function buildHomeUndoExecutor(
  refreshAll: () => Promise<void>,
): UndoExecutor {
  return {
    getTask: (id: string) => api.getTask(id),
    updateTask: (task: TaskItem, isUndoRedo: boolean) =>
      api.updateTask(task, isUndoRedo),
    moveTask: (id: string, laneId: string, idx: number, isUndoRedo: boolean) =>
      api.moveTask(id, laneId, idx, isUndoRedo),
    setTaskLabels: (id: string, labelIds: string[], isUndoRedo: boolean) =>
      api.setTaskLabels(id, labelIds, isUndoRedo),
    archiveTask: (id: string, isUndoRedo: boolean) =>
      api.archiveTask(id, isUndoRedo),
    restoreTask: (id: string, isUndoRedo: boolean) =>
      api.restoreTask(id, isUndoRedo),
    cancelScheduledTaskDelete: (id: string) =>
      api.cancelScheduledTaskDelete(id),
    scheduleTaskDelete: (id: string) => api.scheduleTaskDelete(id),
    createTask: (
      laneId: string,
      title: string,
      atTop: boolean,
      isUndoRedo: boolean,
    ) => api.createTask(laneId, title, atTop, isUndoRedo),
    deleteTask: (id: string, isUndoRedo: boolean) =>
      api.deleteTask(id, isUndoRedo),
    upsertTimeBlock: (block: TimeBlock) => api.upsertTimeBlock(block),
    deleteTimeBlock: (id: string) => api.deleteTimeBlock(id),
    refreshAll,
  };
}

export interface SparklineDay {
  date: string;
  label: string;
  count: number;
  ratio: number;
  isToday: boolean;
}

export function computeSevenDaySparkline(
  allTasks: TaskItem[],
  heatmapDays: HeatmapDay[] | null,
  locale: string,
  now: Date = new Date(),
): SparklineDay[] {
  const heatmapByDate = new Map<string, number>();
  if (heatmapDays) {
    for (const d of heatmapDays) {
      heatmapByDate.set(d.date, d.tasksCompleted);
    }
  }

  const raw: { date: string; label: string; count: number; isToday: boolean }[] =
    [];
  const todayIso = formatLocalIsoDate(now);

  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offset,
    );
    const iso = formatLocalIsoDate(day);
    const startMs = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      0,
      0,
      0,
      0,
    ).getTime();
    const endMs = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      23,
      59,
      59,
      999,
    ).getTime();

    const localCount = allTasks.reduce((acc, task) => {
      if (
        !task.archived_at &&
        task.status === 'done' &&
        task.completed_at !== null &&
        task.completed_at >= startMs &&
        task.completed_at <= endMs
      ) {
        return acc + 1;
      }
      return acc;
    }, 0);

    const hmCount = heatmapByDate.get(iso);
    const count = hmCount !== undefined ? Math.max(hmCount, localCount) : localCount;
    const label = day.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US', {
      weekday: 'narrow',
    });

    raw.push({
      date: iso,
      label,
      count,
      isToday: iso === todayIso,
    });
  }

  const maxCount = Math.max(0, ...raw.map((r) => r.count));
  return raw.map((r) => ({
    ...r,
    ratio: maxCount > 0 ? r.count / maxCount : 0,
  }));
}

export interface ActiveCycleSummary {
  cycle: Cycle;
  total: number;
  done: number;
  percent: number;
}

export function pickActiveCycle(
  cycles: Cycle[],
  allTasks: TaskItem[],
  today: string,
): ActiveCycleSummary | null {
  if (cycles.length === 0) return null;

  const running = cycles
    .filter((c) => c.start_date <= today && c.end_date >= today)
    .sort((a, b) => a.end_date.localeCompare(b.end_date));

  const upcoming = cycles
    .filter((c) => c.start_date > today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));

  const ended = cycles
    .filter((c) => c.end_date < today)
    .sort((a, b) => b.end_date.localeCompare(a.end_date));

  const picked = running[0] ?? upcoming[0] ?? ended[0];
  if (!picked) return null;

  const cycleTasks = allTasks.filter(
    (t) => !t.archived_at && t.cycle_id === picked.id,
  );
  const total = cycleTasks.length;
  const done = cycleTasks.filter((t) => t.status === 'done').length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return { cycle: picked, total, done, percent };
}

export interface TimelineWindow {
  startHour: number;
  endHour: number;
  hours: number[];
}

export function computeTimelineWindow(currentHour: number): TimelineWindow {
  const safeHour = Math.max(0, Math.min(23, Math.floor(currentHour)));
  const startHour = Math.max(6, Math.min(17, safeHour - 1));
  const endHour = startHour + 6;
  const hours: number[] = [];
  for (let h = startHour; h < endHour; h += 1) {
    hours.push(h);
  }
  return { startHour, endHour, hours };
}

export function countCompletedTodayLocal(
  allTasks: TaskItem[],
  now: Date = new Date(),
): number {
  const startMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const endMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();
  let count = 0;
  for (const task of allTasks) {
    if (
      !task.archived_at &&
      task.status === 'done' &&
      task.completed_at !== null &&
      task.completed_at >= startMs &&
      task.completed_at <= endMs
    ) {
      count += 1;
    }
  }
  return count;
}
