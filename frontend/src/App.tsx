import { useEffect, useRef, useState } from 'react';

import { SpaceBackdrop } from '@/design-system/SpaceBackdrop';
import { ThemeProvider } from '@/design-system/ThemeProvider';
import { Button, Dialog, Input } from '@/design-system/primitives';
import { FocusModeOverlay } from '@/features/focus/FocusModeOverlay';
import { playSoftChime } from '@/features/focus/chime';
import { ImportWizardDialog } from '@/features/import-wizard/ImportWizardDialog';
import { OnboardingDialog } from '@/features/onboarding/OnboardingDialog';
import { QuickGuideDialog } from '@/features/quick-guide/QuickGuideDialog';
import { ProjectSettingsDialog } from '@/features/settings/ProjectSettingsDialog';
import { SettingsDialog } from '@/features/settings/SettingsDialog';
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog';
import { TaskDetailPanel } from '@/features/task-panel/TaskDetailPanel';
import { UpdateDialog } from '@/features/updater/UpdateDialog';
import { useT } from '@/i18n';
import { onDbChanged, sendDesktopNotification } from '@/lib/tauri';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useUpdaterStore } from '@/stores/useUpdaterStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { CommandPalette } from './components/shell/CommandPalette';
import { Sidebar } from './components/shell/Sidebar';
import { Titlebar } from './components/shell/Titlebar';
import { WorkspaceStage } from './components/shell/WorkspaceStage';

const COMPACT_BREAKPOINT = 1100;

function AppShell() {
  const t = useT();
  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);
  const handleExternalDbChange = useWorkspaceStore(
    (s) => s.handleExternalDbChange,
  );
  const createProject = useWorkspaceStore((s) => s.createProject);
  const createTask = useWorkspaceStore((s) => s.createTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const logTime = useWorkspaceStore((s) => s.logTime);

  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const settingsHydrated = useSettingsStore((s) => s.hydrated);
  const onboardingCompleted = useSettingsStore((s) => s.onboardingCompleted);
  const autoCheckUpdates = useSettingsStore((s) => s.updater.autoCheckOnLaunch);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const focusStatus = useFocusStore((s) => s.status);
  const onboardingCheckedRef = useRef(false);
  const updaterCheckedRef = useRef(false);

  const [isCompact, setIsCompact] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < COMPACT_BREAKPOINT,
  );
  const [sidebarOpen, setSidebarOpen] = useState(
    () =>
      typeof window === 'undefined' || window.innerWidth >= COMPACT_BREAKPOINT,
  );

  const [newProjectName, setNewProjectName] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskLaneId, setNewTaskLaneId] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? null;

  useEffect(() => {
    void hydrateSettings();
    void bootstrap();
  }, [hydrateSettings, bootstrap]);

  // First-run onboarding check (runs once after settings & DB finish loading)
  useEffect(() => {
    if (isLoading || !settingsHydrated || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (!onboardingCompleted) {
      openOverlay({ kind: 'onboarding' });
    }
  }, [isLoading, settingsHydrated, onboardingCompleted, openOverlay]);

  // Silent auto-check for updates on launch (never interrupts user with errors)
  useEffect(() => {
    if (isLoading || !settingsHydrated || !autoCheckUpdates || updaterCheckedRef.current) {
      return;
    }
    updaterCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      void useUpdaterStore
        .getState()
        .checkForUpdates(true)
        .then((hasUpdate) => {
          if (hasUpdate && usePresentationStore.getState().activeOverlay === null) {
            usePresentationStore.getState().openOverlay({ kind: 'update-dialog' });
          }
        });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [isLoading, settingsHydrated, autoCheckUpdates]);

  // Global Pomodoro / Focus Mode ticker
  useEffect(() => {
    if (focusStatus !== 'running') return;
    const interval = window.setInterval(() => {
      const event = useFocusStore.getState().tick();
      if (!event) return;
      const focusState = useFocusStore.getState();
      if (focusState.soundEnabled) playSoftChime();
      if (event.phase === 'work') {
        if (event.taskId && event.elapsedWorkSeconds > 0) {
          void logTime(
            event.taskId,
            event.elapsedWorkSeconds,
            'Pomodoro Focus Session',
          );
          focusState.recordLogged(event.taskId, event.elapsedWorkSeconds);
        }
        void sendDesktopNotification(
          t('focus.notificationWorkDoneTitle'),
          t('focus.notificationWorkDoneBody'),
        );
      } else {
        void sendDesktopNotification(
          t('focus.notificationBreakDoneTitle'),
          t('focus.notificationBreakDoneBody'),
        );
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [focusStatus, logTime, t]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void onDbChanged((payload) => {
      void handleExternalDbChange(payload.dataVersion);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [handleExternalDbChange]);

  useEffect(() => {
    const onResize = () => {
      const compact = window.innerWidth < COMPACT_BREAKPOINT;
      setIsCompact((prev) => {
        if (prev !== compact) {
          setSidebarOpen(!compact);
        }
        return compact;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (activeOverlay?.kind === 'create-task') {
      setNewTaskTitle('');
      setNewTaskLaneId(activeOverlay.laneId ?? lanes[0]?.id ?? '');
      setNewTaskDueDate(activeOverlay.dueDate ?? '');
    } else if (activeOverlay?.kind === 'create-project') {
      setNewProjectName('');
    }
  }, [activeOverlay, lanes]);

  const handleCreateProject = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newProjectName.trim()) return;
    const created = await createProject(newProjectName.trim());
    if (created) closeOverlay();
  };

  const handleCreateTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const laneId = newTaskLaneId || lanes[0]?.id;
    if (!laneId || !newTaskTitle.trim()) return;
    const created = await createTask(laneId, newTaskTitle.trim(), false);
    if (created && newTaskDueDate.trim()) {
      await updateTask({ ...created, due_date: newTaskDueDate.trim() });
    }
    if (created) closeOverlay();
  };

  return (
    <ThemeProvider activeProject={activeProject}>
      <SpaceBackdrop />

      <div className="fb-shell relative flex h-full w-full flex-col overflow-hidden">
        <Titlebar
          activeProject={activeProject}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
        />

        <div className="fb-main-row relative flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            open={sidebarOpen}
            isCompact={isCompact}
            onCloseCompact={() => setSidebarOpen(false)}
          />
          <WorkspaceStage activeProject={activeProject} />
        </div>
      </div>

      {/* Presentation-mutex overlays (only 1 renders open at any moment) */}
      <CommandPalette />
      <TaskDetailPanel />
      <SettingsDialog />
      <ProjectSettingsDialog />
      <OnboardingDialog />
      <QuickGuideDialog />
      <ShortcutsDialog />
      <FocusModeOverlay />
      <ImportWizardDialog />
      <UpdateDialog />

      <Dialog
        open={activeOverlay?.kind === 'create-project'}
        onClose={closeOverlay}
        title={t('nav.newProject')}
        maxWidth="26rem"
      >
        <form onSubmit={(e) => void handleCreateProject(e)} className="flex flex-col gap-4">
          <Input
            autoFocus
            label="Project name"
            placeholder="e.g. Ferro Board"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            required
          />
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

      <Dialog
        open={activeOverlay?.kind === 'create-task'}
        onClose={closeOverlay}
        title={t('board.newTask')}
        maxWidth="26rem"
      >
        <form onSubmit={(e) => void handleCreateTask(e)} className="flex flex-col gap-4">
          <Input
            autoFocus
            label={t('task.title')}
            placeholder={t('board.taskTitle')}
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="new-task-lane"
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('task.lane')}
            </label>
            <select
              id="new-task-lane"
              value={newTaskLaneId}
              onChange={(e) => setNewTaskLaneId(e.target.value)}
              className="fb-input h-9 px-3 text-sm"
            >
              {lanes.map((lane) => (
                <option key={lane.id} value={lane.id}>
                  {lane.name}
                </option>
              ))}
            </select>
          </div>
          <Input
            label={t('task.dueDate')}
            type="date"
            value={newTaskDueDate}
            onChange={(e) => setNewTaskDueDate(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeOverlay}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit" disabled={lanes.length === 0}>
              {t('common.create')}
            </Button>
          </div>
        </form>
      </Dialog>
    </ThemeProvider>
  );
}

export default AppShell;
