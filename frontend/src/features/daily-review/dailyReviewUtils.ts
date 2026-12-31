import { formatLocalIsoDate } from '@/lib/smartTaskParser';
import type { Project, RecurrenceRule, TaskItem, TimeEntry } from '@/lib/types';

/**
 * Computes total focused seconds within local wall-clock 00:00:00–23:59:59 of `now`,
 * merging overlapping intervals so concurrent/duplicate timers are never double-counted.
 */
export function computeLocalDayFocusSeconds(
  entries: TimeEntry[],
  now: Date = new Date(),
): number {
  const dayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const dayEnd = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();
  const nowMs = now.getTime();

  const intervals: [number, number][] = [];
  for (const entry of entries) {
    const rawStart = entry.started_at;
    const rawEnd = entry.ended_at ?? Math.min(nowMs, dayEnd);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart) {
      continue;
    }
    const start = Math.max(rawStart, dayStart);
    const end = Math.min(rawEnd, dayEnd);
    if (end > start) {
      intervals.push([start, end]);
    }
  }

  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [curStart, curEnd] = intervals[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1]) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }

  const totalMs = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return Math.round(totalMs / 1000);
}

export interface DailyReviewSelection {
  tasks: TaskItem[];
  skippedRecurringCount: number;
  completedTodayCount: number;
}

/**
 * Selects overdue/today unfinished tasks while excluding archived projects
 * and recurring source tasks (to avoid spawning duplicate instances on rollover).
 */
export function selectDailyReviewTasks(
  tasks: TaskItem[],
  projects: Pick<Project, 'id' | 'archived'>[],
  recurrenceRules: Record<string, RecurrenceRule>,
  now: Date = new Date(),
): DailyReviewSelection {
  const todayLocal = formatLocalIsoDate(now);
  const archivedProjects = new Set(
    projects.filter((p) => p.archived).map((p) => p.id),
  );
  const dayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const dayEnd = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();

  const dueTasks: TaskItem[] = [];
  let skippedRecurringCount = 0;
  let completedTodayCount = 0;

  for (const task of tasks) {
    if (task.archived_at) continue;
    if (archivedProjects.has(task.project_id)) continue;

    if (
      task.status === 'done' &&
      task.completed_at !== null &&
      task.completed_at >= dayStart &&
      task.completed_at <= dayEnd
    ) {
      completedTodayCount += 1;
      continue;
    }

    if (task.status === 'done') continue;
    if (!task.due_date || task.due_date.slice(0, 10) > todayLocal) continue;

    if (recurrenceRules[task.id]) {
      skippedRecurringCount += 1;
      continue;
    }

    dueTasks.push(task);
  }

  dueTasks.sort((a, b) => {
    const da = a.due_date ?? '';
    const db = b.due_date ?? '';
    if (da !== db) return da.localeCompare(db);
    return a.number - b.number;
  });

  return { tasks: dueTasks, skippedRecurringCount, completedTodayCount };
}
