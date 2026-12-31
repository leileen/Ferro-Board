import { useEffect, useMemo, useState } from 'react';

import { Button, Dialog, Input } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { todayIso } from '@/lib/format';
import type { Project, TaskStatus } from '@/lib/types';
import {
  useBoardPrefsStore,
  useProjectBoardPrefs,
} from '@/stores/useBoardPrefsStore';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import {
  DEFAULT_SAVED_VIEW_FILTERS,
  matchesDuePreset,
  useSavedViewsStore,
} from '@/stores/useSavedViewsStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { BoardToolbar, type BoardFilters } from './BoardToolbar';
import { BulkActionBar } from './BulkActionBar';
import { KanbanBoard } from './KanbanBoard';
import { ListView } from './ListView';
import { useBoardKeyboardNav } from './useBoardKeyboardNav';

interface BoardViewProps {
  project: Project;
  paneId?: 'left' | 'right';
  isActivePane?: boolean;
}

export function BoardView({
  project,
  paneId = 'left',
  isActivePane = true,
}: BoardViewProps) {
  const t = useT();
  const lanes = useWorkspaceStore((s) => s.lanes);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const labels = useWorkspaceStore((s) => s.labels);
  const modules = useWorkspaceStore((s) => s.modules);
  const cycles = useWorkspaceStore((s) => s.cycles);
  const timeEntries = useWorkspaceStore((s) => s.timeEntries);
  const blockedTaskIds = useWorkspaceStore((s) => s.blockedTaskIds);
  const activeView = useWorkspaceStore((s) => s.activeView);
  const createLane = useWorkspaceStore((s) => s.createLane);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const clearSelection = useBoardSelectionStore((s) => s.clearSelection);
  const pruneMissing = useBoardSelectionStore((s) => s.pruneMissing);

  const prefs = useProjectBoardPrefs(project.id);
  const updateForProject = useBoardPrefsStore((s) => s.updateForProject);

  const [filters, setFilters] = useState<BoardFilters>({
    ...DEFAULT_SAVED_VIEW_FILTERS,
  });
  const [inlineEditingTaskId, setInlineEditingTaskId] = useState<string | null>(null);

  const pendingFilters = useSavedViewsStore((s) => s.pendingFilters);
  const consumePendingFilters = useSavedViewsStore((s) => s.consumePendingFilters);
  const saveView = useSavedViewsStore((s) => s.saveView);

  useEffect(() => {
    if (!pendingFilters) return;
    const next = consumePendingFilters();
    if (next) setFilters(next);
  }, [pendingFilters, consumePendingFilters]);

  const laneDialogOpen = activeOverlay?.kind === 'add-lane';
  const [newLaneName, setNewLaneName] = useState('');
  const [newLaneStatus, setNewLaneStatus] = useState<TaskStatus>('doing');

  const blockedSet = useMemo(() => new Set(blockedTaskIds), [blockedTaskIds]);
  const todayLocal = todayIso();

  const filteredTasks = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (q) {
        const keyStr = `${project.key}-${task.number}`.toLowerCase();
        if (
          !task.title.toLowerCase().includes(q) &&
          !task.notes.toLowerCase().includes(q) &&
          !keyStr.includes(q)
        ) {
          return false;
        }
      }
      if (filters.priority !== 'all' && task.priority !== filters.priority) {
        return false;
      }
      if (filters.labelId && !task.label_ids.includes(filters.labelId)) {
        return false;
      }
      if (filters.moduleId && task.module_id !== filters.moduleId) {
        return false;
      }
      if (filters.cycleId && task.cycle_id !== filters.cycleId) {
        return false;
      }
      if (!matchesDuePreset(task.due_date, filters.duePreset, todayLocal)) {
        return false;
      }
      if (filters.agent === 'claimed' && !task.agent) {
        return false;
      }
      if (filters.agent === 'blocked' && !blockedSet.has(task.id)) {
        return false;
      }
      return true;
    });
  }, [tasks, filters, project.key, blockedSet, todayLocal]);

  const visibleLanes = useMemo(
    () =>
      prefs.showBacklogColumn
        ? lanes
        : lanes.filter((l) => l.status !== 'backlog'),
    [lanes, prefs.showBacklogColumn],
  );

  // Clear selection when switching projects
  useEffect(() => {
    clearSelection();
  }, [project.id, clearSelection]);

  // Prune deleted/filtered tasks from selection
  useEffect(() => {
    pruneMissing(new Set(tasks.map((item) => item.id)));
  }, [tasks, pruneMissing]);

  useBoardKeyboardNav({
    enabled: activeView === 'board' && isActivePane,
    layout: prefs.layout,
    lanes: visibleLanes,
    tasks: filteredTasks,
    onRenameFocused: (taskId) => setInlineEditingTaskId(taskId),
  });

  const handleSaveView = async (name: string, icon: string) => {
    const saved = await saveView({
      id: '',
      name,
      icon,
      projectId: project.id,
      layout: prefs.layout,
      filters: { ...filters },
    });
    if (saved) {
      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('savedViews.savedToast', { name: saved.name }),
      });
    }
  };

  const handleAddLaneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLaneName.trim()) return;
    const created = await createLane(newLaneName.trim(), newLaneStatus);
    if (created) {
      setNewLaneName('');
      closeOverlay();
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <BoardToolbar
        projectName={project.name}
        projectKey={project.key}
        taskCount={filteredTasks.length}
        laneCount={lanes.length}
        labels={labels}
        modules={modules}
        cycles={cycles}
        filters={filters}
        prefs={prefs}
        onFiltersChange={(patch) =>
          setFilters((prev) => ({ ...prev, ...patch }))
        }
        onPrefsChange={(patch) => updateForProject(project.id, patch)}
        onSaveView={(name, icon) => void handleSaveView(name, icon)}
        onNewTask={() =>
          openOverlay({ kind: 'create-task', laneId: lanes[0]?.id })
        }
        onAddLane={() => openOverlay({ kind: 'add-lane' })}
        onOpenProjectSettings={() =>
          openOverlay({ kind: 'project-settings', projectId: project.id })
        }
      />

      {prefs.layout === 'kanban' ? (
        <KanbanBoard
          paneId={paneId}
          projectKey={project.key}
          lanes={lanes}
          tasks={filteredTasks}
          labels={labels}
          modules={modules}
          blockedTaskIds={blockedTaskIds}
          timeEntries={timeEntries}
          prefs={prefs}
          inlineEditingTaskId={inlineEditingTaskId}
          onChangeInlineEditingTaskId={setInlineEditingTaskId}
        />
      ) : (
        <ListView
          projectKey={project.key}
          lanes={lanes}
          tasks={filteredTasks}
          labels={labels}
          modules={modules}
          timeEntries={timeEntries}
        />
      )}

      <BulkActionBar
        lanes={lanes}
        tasks={tasks}
        labels={labels}
        cycles={cycles}
      />

      <Dialog
        open={laneDialogOpen}
        onClose={closeOverlay}
        title={t('board.addLane')}
        maxWidth="24rem"
      >
        <form onSubmit={(e) => void handleAddLaneSubmit(e)} className="flex flex-col gap-4">
          <Input
            autoFocus
            label={t('board.laneName')}
            value={newLaneName}
            onChange={(e) => setNewLaneName(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="new-lane-status"
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              Status
            </label>
            <select
              id="new-lane-status"
              value={newLaneStatus}
              onChange={(e) => setNewLaneStatus(e.target.value as TaskStatus)}
              className="fb-input h-9 px-3 text-sm"
            >
              <option value="todo">{t('status.todo')}</option>
              <option value="doing">{t('status.doing')}</option>
              <option value="done">{t('status.done')}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeOverlay}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit">
              {t('common.create')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
