import { useCallback, useEffect, useMemo, useState } from 'react';

import { useLocaleStore, useT } from '@/i18n';
import { addDaysIso, todayIso } from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  OriginRect,
  Priority,
  TaskItem,
  TaskLabel,
} from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { HomeHeader } from './HomeHeader';
import { HomeMiniTimeline } from './HomeMiniTimeline';
import { HomeOverdueBanner } from './HomeOverdueBanner';
import { HomePomodoroCard } from './HomePomodoroCard';
import { HomeProjectFilters } from './HomeProjectFilters';
import { HomePulseCard } from './HomePulseCard';
import { HomeQuickAdd } from './HomeQuickAdd';
import { HomeTaskList } from './HomeTaskList';
import { HomeTopFocus } from './HomeTopFocus';
import {
  buildHomeUndoExecutor,
  buildMoveAllOverdueToTodayOps,
  computeHomeTaskBuckets,
  type HomeMode,
} from './homeUtils';

export function HomeView() {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);

  // Primitive/stable selectors only (React 19 + Zustand v5 safe).
  // NEVER subscribe to useFocusStore.remainingSeconds here!
  const projects = useWorkspaceStore((s) => s.projects);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const timeEntries = useWorkspaceStore((s) => s.timeEntries);
  const pins = useWorkspaceStore((s) => s.pins);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const setTaskStatus = useWorkspaceStore((s) => s.setTaskStatus);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  // Only taskId & status — completely isolated from 1s Pomodoro ticks
  const activeFocusTaskId = useFocusStore((s) => s.taskId);
  const activeFocusStatus = useFocusStore((s) => s.status);
  const activeFocusRunning = activeFocusStatus === 'running';

  const [mode, setMode] = useState<HomeMode>('day');
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<
    string | null
  >(null);
  const [allLabels, setAllLabels] = useState<TaskLabel[]>([]);
  const [localPinnedFocus, setLocalPinnedFocus] = useState<string[]>([]);

  const today = todayIso();
  const weekEnd = addDaysIso(7);

  // Load cross-project labels so rows show accurate label pills across all projects
  useEffect(() => {
    let alive = true;
    const activeProjects = projects.filter((p) => !p.archived);
    void Promise.all(
      activeProjects.map((p) => api.listLabels(p.id).catch(() => [] as TaskLabel[])),
    ).then((groups) => {
      if (alive) setAllLabels(groups.flat());
    });
    return () => {
      alive = false;
    };
  }, [projects]);

  const pinnedIds = useMemo(() => {
    const set = new Set<string>(localPinnedFocus);
    for (const p of pins) {
      if (p.kind === 'task') set.add(p.item_id);
    }
    return set;
  }, [localPinnedFocus, pins]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const labelMap = useMemo(
    () => new Map(allLabels.map((l) => [l.id, l])),
    [allLabels],
  );

  const taskSecondsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of timeEntries) {
      if (entry.seconds > 0) {
        map.set(entry.task_id, (map.get(entry.task_id) ?? 0) + entry.seconds);
      }
    }
    return map;
  }, [timeEntries]);

  const buckets = useMemo(
    () =>
      computeHomeTaskBuckets(allTasks, projects, {
        selectedProjectId: selectedProjectFilter,
        today,
        weekEnd,
        pinnedTaskIds: pinnedIds,
      }),
    [allTasks, projects, selectedProjectFilter, today, weekEnd, pinnedIds],
  );

  const handleOpenTask = useCallback(
    (task: TaskItem, originRect?: OriginRect) => {
      void selectProject(task.project_id).then(() => {
        openOverlay({ kind: 'task-sheet', taskId: task.id, originRect });
      });
    },
    [selectProject, openOverlay],
  );

  const handleFocusTask = useCallback((task: TaskItem) => {
    const store = useFocusStore.getState();
    if (store.taskId === task.id && store.status === 'running') {
      store.pause();
    } else if (store.taskId === task.id && store.status === 'paused') {
      store.resume();
    } else {
      store.start(task.id);
    }
  }, []);

  const handleCompleteTask = useCallback(
    (task: TaskItem) => {
      void setTaskStatus(task.id, 'done', true).then((updated) => {
        if (!updated) return;
        const latestUndo = useUndoStore.getState().past.at(-1);
        useToastStore.getState().pushToast({
          tone: 'success',
          message: t('home.completedToast', { title: task.title }),
          durationMs: 6000,
          action: latestUndo
            ? {
                label: t('common.undo'),
                onClick: async () => {
                  await useUndoStore
                    .getState()
                    .undoEntryById(
                      latestUndo.id,
                      buildHomeUndoExecutor(refreshActiveProject),
                    );
                },
              }
            : undefined,
        });
      });
    },
    [setTaskStatus, refreshActiveProject, t],
  );

  const handleMoveTomorrow = useCallback(
    (task: TaskItem) => {
      const tomorrow = addDaysIso(1);
      void updateTask({ ...task, due_date: tomorrow }, true).then((updated) => {
        if (!updated) return;
        const latestUndo = useUndoStore.getState().past.at(-1);
        useToastStore.getState().pushToast({
          tone: 'info',
          message: t('home.movedTomorrowToast', { title: task.title }),
          durationMs: 6000,
          action: latestUndo
            ? {
                label: t('common.undo'),
                onClick: async () => {
                  await useUndoStore
                    .getState()
                    .undoEntryById(
                      latestUndo.id,
                      buildHomeUndoExecutor(refreshActiveProject),
                    );
                },
              }
            : undefined,
        });
      });
    },
    [updateTask, refreshActiveProject, t],
  );

  const handleChangePriority = useCallback(
    (task: TaskItem, priority: Priority) => {
      void updateTask({ ...task, priority }, true);
    },
    [updateTask],
  );

  const handleRenameTask = useCallback(
    (task: TaskItem, nextTitle: string) => {
      void updateTask({ ...task, title: nextTitle }, true);
    },
    [updateTask],
  );

  const handleBeginRename = useCallback(() => {
    beginMutation('home-inline-rename');
  }, [beginMutation]);

  const handleEndRename = useCallback(() => {
    endMutation('home-inline-rename');
  }, [endMutation]);

  const handleMoveAllOverdueToToday = useCallback(async () => {
    const { operations, updatedTasks } = buildMoveAllOverdueToTodayOps(
      buckets.overdue,
      today,
    );
    if (updatedTasks.length === 0) return;

    for (const nextTask of updatedTasks) {
      await api.updateTask(nextTask, false);
    }

    const undoEntry = useUndoStore.getState().push({
      label: t('home.movedAllToTodayToast', { count: updatedTasks.length }),
      operations,
    });

    await refreshActiveProject();

    useToastStore.getState().pushToast({
      tone: 'success',
      message: t('home.movedAllToTodayToast', { count: updatedTasks.length }),
      durationMs: 9000,
      action: undoEntry
        ? {
            label: t('common.undo'),
            onClick: async () => {
              await useUndoStore
                .getState()
                .undoEntryById(
                  undoEntry.id,
                  buildHomeUndoExecutor(refreshActiveProject),
                );
            },
          }
        : undefined,
    });
  }, [buckets.overdue, today, refreshActiveProject, t]);

  const handleTogglePinFocus = useCallback((taskId: string) => {
    setLocalPinnedFocus((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId],
    );
  }, []);

  const cardsTasks = useMemo(
    () => [
      ...buckets.topFocus,
      ...buckets.todaySection.filter(
        (item) => !buckets.topFocus.some((tf) => tf.id === item.id),
      ),
      ...buckets.upcomingSection.filter(
        (item) => !buckets.topFocus.some((tf) => tf.id === item.id),
      ),
    ],
    [buckets.topFocus, buckets.todaySection, buckets.upcomingSection],
  );

  const quickAddDefaultProject =
    selectedProjectFilter ?? activeProjectId ?? projects[0]?.id ?? '';

  return (
    <div className="fb-home-container flex-1 overflow-y-auto px-6 py-5">
      <div className="flex flex-col gap-4">
        <HomeHeader
          today={today}
          openCount={buckets.totalOpenCount}
          mode={mode}
          onModeChange={setMode}
        />

        <HomeQuickAdd
          projects={projects}
          labels={allLabels}
          defaultProjectId={quickAddDefaultProject}
        />

        {/* Responsive 2-Column Bento Command Center (auto-stacks < 1040px) */}
        <div className="fb-bento-grid">
          {/* Left Column: Action Stream (65%) */}
          <div className="flex min-w-0 flex-col gap-4">
            <HomeProjectFilters
              projects={projects}
              selectedProjectId={selectedProjectFilter}
              totalOpenCount={buckets.totalOpenCount}
              projectOpenCounts={buckets.projectOpenCounts}
              onSelect={setSelectedProjectFilter}
            />

            {mode !== 'focus' ? (
              <HomeOverdueBanner
                overdueTasks={buckets.overdue}
                affectedProjects={buckets.affectedOverdueProjects}
                projectMap={projectMap}
                labelMap={labelMap}
                today={today}
                activeFocusTaskId={activeFocusTaskId}
                activeFocusRunning={activeFocusRunning}
                onTriageDailyReview={() => openOverlay({ kind: 'daily-review' })}
                onMoveAllToToday={handleMoveAllOverdueToToday}
                onComplete={handleCompleteTask}
                onOpen={handleOpenTask}
                onFocus={handleFocusTask}
                onMoveTomorrow={handleMoveTomorrow}
                onChangePriority={handleChangePriority}
                onRename={handleRenameTask}
                onBeginRename={handleBeginRename}
                onEndRename={handleEndRename}
              />
            ) : null}

            {mode !== 'cards' ? (
              <HomeTopFocus
                tasks={buckets.topFocus}
                projectMap={projectMap}
                today={today}
                pinnedIds={pinnedIds}
                taskSecondsMap={taskSecondsMap}
                onOpen={handleOpenTask}
                onTogglePin={handleTogglePinFocus}
              />
            ) : null}

            <HomeTaskList
              mode={mode}
              todaySection={buckets.todaySection}
              upcomingSection={buckets.upcomingSection}
              focusQueue={buckets.focusQueue}
              weekGroups={buckets.weekGroups}
              cardsTasks={cardsTasks}
              projectMap={projectMap}
              labelMap={labelMap}
              today={today}
              locale={locale}
              activeFocusTaskId={activeFocusTaskId}
              activeFocusRunning={activeFocusRunning}
              onComplete={handleCompleteTask}
              onOpen={handleOpenTask}
              onFocus={handleFocusTask}
              onMoveTomorrow={handleMoveTomorrow}
              onChangePriority={handleChangePriority}
              onRename={handleRenameTask}
              onBeginRename={handleBeginRename}
              onEndRename={handleEndRename}
            />
          </div>

          {/* Right Column: Living Context Rail (35%) */}
          <div className="flex min-w-0 flex-col gap-3">
            <HomePomodoroCard
              allTasks={allTasks}
              projectMap={projectMap}
              suggestedTaskId={buckets.topFocus[0]?.id ?? null}
              onOpenTask={handleOpenTask}
            />

            <HomeMiniTimeline
              today={today}
              allTasks={allTasks}
              todayCandidates={
                buckets.topFocus.length > 0
                  ? [...buckets.topFocus, ...buckets.todaySection]
                  : buckets.todaySection
              }
              projectMap={projectMap}
              onOpenTask={handleOpenTask}
            />

            <HomePulseCard
              today={today}
              projects={projects}
              allTasks={allTasks}
              timeEntries={timeEntries}
              todayDueCount={buckets.dueToday.length}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
