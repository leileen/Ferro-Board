import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { SmartTaskInput } from '@/components/SmartTaskInput';
import { SpaceBackdrop } from '@/design-system/SpaceBackdrop';
import { ThemeProvider } from '@/design-system/ThemeProvider';
import { Button, Dialog, Input } from '@/design-system/primitives';
import { isEditableTarget } from '@/features/board/useBoardKeyboardNav';
import { FocusModeOverlay } from '@/features/focus/FocusModeOverlay';
import { playSoftChime } from '@/features/focus/chime';
import { ImportWizardDialog } from '@/features/import-wizard/ImportWizardDialog';
import { AgentActivityDrawer } from '@/features/mcp-hub/AgentActivityDrawer';
import { AiArchitectDialog } from '@/features/architect/AiArchitectDialog';
import { AiSummaryDialog } from '@/features/mcp-hub/AiSummaryDialog';
import { OnboardingDialog } from '@/features/onboarding/OnboardingDialog';
import { QuickGuideDialog } from '@/features/quick-guide/QuickGuideDialog';
import { ProjectSettingsDialog } from '@/features/settings/ProjectSettingsDialog';
import { SettingsDialog } from '@/features/settings/SettingsDialog';
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog';
import { TaskDetailPanel } from '@/features/task-panel/TaskDetailPanel';
import { UpdateDialog } from '@/features/updater/UpdateDialog';
import { APP_RELEASE_VERSION, WhatsNewDialog } from '@/features/whats-new/WhatsNewDialog';
import { DemoSandboxHost } from '@/features/changelog/DemoSandboxHost';
import { SpotlightTourOverlay } from '@/features/changelog/SpotlightTourOverlay';
import { useT } from '@/i18n';
import type { SmartTaskParseResult } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import {
  broadcastFocusState,
  broadcastTimerSync,
  createTaskFromTemplate,
  listTaskTemplates,
  moveTask,
  onAutomationExecuted,
  onCompanionOpenDailyReview,
  onCompanionOpenSettings,
  onCompanionPrefsChanged,
  onCompanionRequestTimerSync,
  onCompanionVisibilityChanged,
  onDbChanged,
  onDomainEvent,
  onFocusSync,
  onRecurrenceSpawned,
  onStateChanged,
  onTimerSync,
  sendDesktopNotification,
  showCompanion,
  undoRecurringSpawn,
} from '@/lib/tauri';
import type { TaskTemplate, TimerSyncPayload } from '@/lib/types';
import { useCompanionStore } from '@/stores/useCompanionStore';
import { useFocusStore } from '@/stores/useFocusStore';
import { useLanSyncStore } from '@/stores/useLanSyncStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { canUseSplitView, useSplitViewStore } from '@/stores/useSplitViewStore';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useUpdaterStore } from '@/stores/useUpdaterStore';
import { useVaultStore } from '@/stores/useVaultStore';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { useSavedViewsStore } from '@/stores/useSavedViewsStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { VaultSwitcherModal } from '@/features/vaults/VaultSwitcherModal';

const DailyReviewDialog = lazy(() =>
  import('@/features/daily-review/DailyReviewDialog').then((m) => ({
    default: m.DailyReviewDialog,
  })),
);

import { NotificationInboxPopover } from './components/shell/NotificationInboxPopover';
import { CommandPalette } from './components/shell/CommandPalette';
import { Sidebar } from './components/shell/Sidebar';
import { Titlebar } from './components/shell/Titlebar';
import { ToastHost } from './components/shell/ToastHost';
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
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const settingsHydrated = useSettingsStore((s) => s.hydrated);
  const onboardingCompleted = useSettingsStore((s) => s.onboardingCompleted);
  const lastSeenVersion = useSettingsStore((s) => s.lastSeenVersion);
  const autoCheckUpdates = useSettingsStore((s) => s.updater.autoCheckOnLaunch);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const hydrateCompanion = useCompanionStore((s) => s.hydrate);
  const focusStatus = useFocusStore((s) => s.status);
  const onboardingCheckedRef = useRef(false);
  const updaterCheckedRef = useRef(false);
  const applyingRemoteFocusRef = useRef(false);
  const companionVisibleRef = useRef(false);

  const [isCompact, setIsCompact] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < COMPACT_BREAKPOINT,
  );
  const [sidebarOpen, setSidebarOpen] = useState(
    () =>
      typeof window === 'undefined' || window.innerWidth >= COMPACT_BREAKPOINT,
  );

  const [newProjectName, setNewProjectName] = useState('');
  const [projectTemplates, setProjectTemplates] = useState<import('@/lib/types').ProjectTemplate[]>([]);
  const [selectedProjectTemplateId, setSelectedProjectTemplateId] = useState('');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskParsed, setNewTaskParsed] = useState<SmartTaskParseResult | null>(null);
  const [newTaskLaneId, setNewTaskLaneId] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [taskTemplates, setTaskTemplates] = useState<TaskTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const labels = useWorkspaceStore((s) => s.labels);
  const setTaskLabels = useWorkspaceStore((s) => s.setTaskLabels);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? null;

  useEffect(() => {
    void hydrateSettings();
    void hydrateCompanion();
    void useVaultStore.getState().hydrate();
    void useLanSyncStore.getState().hydrate();
    void bootstrap();

    let cleanActivity: (() => void) | undefined;
    let cleanPaired: (() => void) | undefined;
    void api.onLanSyncActivity((ev) => {
      useLanSyncStore.getState().handleActivity(ev);
    }).then((unlisten) => {
      cleanActivity = unlisten;
    });
    void api.onLanSyncDevicePaired((dev) => {
      useLanSyncStore.getState().handleDevicePaired(dev);
    }).then((unlisten) => {
      cleanPaired = unlisten;
    });

    return () => {
      cleanActivity?.();
      cleanPaired?.();
    };
  }, [hydrateSettings, hydrateCompanion, bootstrap]);

  // Windows 10/11 native parity: tag <html> with data-os, data-maximized, data-window-focused
  // and reveal main window only after first paint to eliminate startup white flash.
  useEffect(() => {
    let active = true;
    const root = document.documentElement;
    root.setAttribute('data-window-focused', document.hasFocus() ? 'true' : 'false');

    const syncMaximized = () => {
      if (!api.isTauri()) return;
      void api.isWindowMaximized().then((max) => {
        if (active) root.setAttribute('data-maximized', max ? 'true' : 'false');
      }).catch(() => {});
    };

    const onFocus = () => root.setAttribute('data-window-focused', 'true');
    const onBlur = () => root.setAttribute('data-window-focused', 'false');

    void api.getOsPlatformInfo().then((info) => {
      if (active) root.setAttribute('data-os', info.os);
    });
    syncMaximized();

    window.addEventListener('resize', syncMaximized);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (active && api.isTauri()) {
          void api.showMainWindow().catch(() => {});
        }
      });
    });

    return () => {
      active = false;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('resize', syncMaximized);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // First-run onboarding check & one-time What's New modal after upgrade
  useEffect(() => {
    if (isLoading || !settingsHydrated || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (!onboardingCompleted) {
      openOverlay({ kind: 'onboarding' });
    } else if (lastSeenVersion !== APP_RELEASE_VERSION) {
      openOverlay({ kind: 'whats-new' });
    }
  }, [isLoading, settingsHydrated, onboardingCompleted, lastSeenVersion, openOverlay]);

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

  // Sync Focus DND flag to Rust scheduler
  useEffect(() => {
    void api.setFocusDndActive(focusStatus === 'running');
  }, [focusStatus]);

  // Global Pomodoro / Focus Mode ticker (single-source audio + deduped notifications)
  useEffect(() => {
    if (focusStatus !== 'running') return;
    const interval = window.setInterval(() => {
      const event = useFocusStore.getState().tick();
      if (!event) return;
      const focusState = useFocusStore.getState();
      // Audio chime ALWAYS plays solely from main (never duplicated in companion)
      if (focusState.soundEnabled) playSoftChime();
      const taskTitle = event.taskId
        ? useWorkspaceStore.getState().allTasks.find((item) => item.id === event.taskId)?.title ??
          useWorkspaceStore.getState().tasks.find((item) => item.id === event.taskId)?.title ??
          null
        : null;
      void broadcastTimerSync({
        source: 'main',
        reason: event.phase === 'work' ? 'done' : 'break_done',
        taskId: focusState.taskId,
        taskTitle,
        phase: focusState.phase,
        status: focusState.status,
        remainingSeconds: focusState.remainingSeconds,
        elapsedWorkSeconds: focusState.elapsedWorkSeconds,
        workMinutes: focusState.workMinutes,
        breakMinutes: focusState.breakMinutes,
        startedAtMs: focusState.startedAtMs,
        timestamp: Date.now(),
      });
      if (event.phase === 'work') {
        if (event.taskId && event.elapsedWorkSeconds > 0) {
          void logTime(
            event.taskId,
            event.elapsedWorkSeconds,
            'Pomodoro Focus Session',
          );
          focusState.recordLogged(event.taskId, event.elapsedWorkSeconds);
        }
        // Only send OS toast when desktop companion isn't already showing visual notification
        if (!companionVisibleRef.current) {
          void sendDesktopNotification(
            t('focus.notificationWorkDoneTitle'),
            t('focus.notificationWorkDoneBody'),
          );
        }
      } else if (!companionVisibleRef.current) {
        void sendDesktopNotification(
          t('focus.notificationBreakDoneTitle'),
          t('focus.notificationBreakDoneBody'),
        );
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [focusStatus, logTime, t]);

  useEffect(() => {
    let unlistenDb: (() => void) | undefined;
    let unlistenDomain: (() => void) | undefined;
    let unlistenRec: (() => void) | undefined;
    let unlistenAuto: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    let unsubFocusStore: (() => void) | undefined;
    let unlistenCompPrefs: (() => void) | undefined;
    let unlistenCompVis: (() => void) | undefined;
    let unlistenTimerSync: (() => void) | undefined;
    let unlistenReqTimer: (() => void) | undefined;
    let unlistenCompReview: (() => void) | undefined;
    let unlistenCompSettings: (() => void) | undefined;
    let unlistenVaultSwitched: (() => void) | undefined;

    void api
      .onVaultSwitched((payload) => {
        // Hard-reset ALL in-memory Zustand stores before loading the new Vault.
        useVaultStore.getState().applySwitchedPayload(payload);
        useWorkspaceStore.getState().resetForVaultSwitch();
        useUndoStore.getState().clear();
        useBoardSelectionStore.getState().clearSelection();
        useSavedViewsStore.getState().selectView(null);
        usePresentationStore.getState().closeOverlay();
        if (payload.accentColor) {
          document.documentElement.style.setProperty('--fb-vault-accent', payload.accentColor);
        }
        void (async () => {
          await useWorkspaceStore.getState().bootstrap();
          await useSavedViewsStore.getState().hydrate();
          await useVaultStore.getState().hydrate();
        })();
      })
      .then((fn) => {
        unlistenVaultSwitched = fn;
      });

    const emitCurrentTimer = (reason: TimerSyncPayload['reason']) => {
      const state = useFocusStore.getState();
      const ws = useWorkspaceStore.getState();
      const taskTitle = state.taskId
        ? ws.allTasks.find((item) => item.id === state.taskId)?.title ??
          ws.tasks.find((item) => item.id === state.taskId)?.title ??
          null
        : null;
      void broadcastTimerSync({
        source: 'main',
        reason,
        taskId: state.taskId,
        taskTitle,
        phase: state.phase,
        status: state.status,
        remainingSeconds: state.remainingSeconds,
        elapsedWorkSeconds: state.elapsedWorkSeconds,
        workMinutes: state.workMinutes,
        breakMinutes: state.breakMinutes,
        startedAtMs: state.startedAtMs,
        timestamp: Date.now(),
      });
    };

    void onCompanionPrefsChanged((prefs) => {
      useCompanionStore.getState().applyExternalPrefs(prefs);
    }).then((fn) => {
      unlistenCompPrefs = fn;
    });
    void onCompanionVisibilityChanged((visible) => {
      companionVisibleRef.current = visible;
      useCompanionStore.getState().setDesktopVisible(visible);
    }).then((fn) => {
      unlistenCompVis = fn;
    });
    void onCompanionRequestTimerSync(() => {
      emitCurrentTimer('sync');
    }).then((fn) => {
      unlistenReqTimer = fn;
    });
    void onCompanionOpenDailyReview(() => {
      openOverlay({ kind: 'daily-review' });
    }).then((fn) => {
      unlistenCompReview = fn;
    });
    void onCompanionOpenSettings((tab) => {
      openOverlay({ kind: 'settings', tab: tab || 'companion' });
    }).then((fn) => {
      unlistenCompSettings = fn;
    });
    void onTimerSync((payload) => {
      if (payload.source === 'main') return;
      applyingRemoteFocusRef.current = true;
      useFocusStore.setState({
        taskId: payload.taskId,
        phase: payload.phase,
        status: payload.status,
        remainingSeconds: payload.remainingSeconds,
        elapsedWorkSeconds: payload.elapsedWorkSeconds,
        workMinutes: payload.workMinutes,
        breakMinutes: payload.breakMinutes,
        startedAtMs: payload.startedAtMs,
        lastSyncReason: payload.reason,
      });
      applyingRemoteFocusRef.current = false;
    }).then((fn) => {
      unlistenTimerSync = fn;
    });

    void onDbChanged((payload) => {
      void handleExternalDbChange(payload.dataVersion);
    }).then((fn) => {
      unlistenDb = fn;
    });
    void onDomainEvent((event) => {
      if (event.type === 'agentRunStateChanged') {
        void useWorkspaceStore.getState().refreshAgentTelemetry();
      } else if (event.type === 'focusControlRequested') {
        const fs = useFocusStore.getState();
        if (event.action === 'start') {
          if (event.minutes && event.minutes >= 1) {
            fs.setPreset(event.minutes, fs.breakMinutes);
          }
          fs.start(event.taskId ?? fs.taskId);
        } else if (event.action === 'pause') {
          fs.pause();
        } else if (event.action === 'resume') {
          fs.start(fs.taskId);
        } else if (event.action === 'stop') {
          fs.reset();
        }
      }
    }).then((fn) => {
      unlistenDomain = fn;
    });
    void useWorkspaceStore.getState().refreshAgentTelemetry();
    void onStateChanged((payload) => {
      if (payload.source !== 'main') {
        void handleExternalDbChange(payload.dataVersion);
      }
    }).then((fn) => {
      unlistenState = fn;
    });
    void onFocusSync((payload) => {
      if (payload.source === 'main') return;
      applyingRemoteFocusRef.current = true;
      useFocusStore.setState({
        taskId: payload.taskId,
        phase: payload.phase,
        status: payload.status,
        remainingSeconds: payload.remainingSeconds,
        workMinutes: payload.workMinutes,
        breakMinutes: payload.breakMinutes,
        startedAtMs: payload.status === 'running' ? Date.now() : null,
      });
      applyingRemoteFocusRef.current = false;
    }).then((fn) => {
      unlistenFocus = fn;
    });
    unsubFocusStore = useFocusStore.subscribe((state, prev) => {
      if (applyingRemoteFocusRef.current) return;
      const discreteChange =
        state.status !== prev.status ||
        state.phase !== prev.phase ||
        state.taskId !== prev.taskId ||
        state.workMinutes !== prev.workMinutes ||
        state.breakMinutes !== prev.breakMinutes ||
        Math.abs(state.remainingSeconds - prev.remainingSeconds) > 2;
      if (!discreteChange) return;

      const reason =
        (state.lastSyncReason as TimerSyncPayload['reason']) || 'sync';
      emitCurrentTimer(reason);
      void broadcastFocusState({
        source: 'main',
        taskId: state.taskId,
        phase: state.phase,
        status: state.status,
        remainingSeconds: state.remainingSeconds,
        workMinutes: state.workMinutes,
        breakMinutes: state.breakMinutes,
        timestamp: Date.now(),
      });

      // Auto-pop Desktop Companion when Focus transitions to running
      if (state.status === 'running' && prev.status !== 'running') {
        const comp = useCompanionStore.getState().prefs;
        if (comp.enabled && comp.autoPopOnFocus && comp.desktopMode !== 'widget') {
          void showCompanion();
        }
      }
    });
    void onRecurrenceSpawned((payload) => {
      void refreshActiveProject();
      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('recurrence.spawnedToast', {
          title: payload.spawnedTaskTitle,
          date: payload.nextDueDate,
        }),
        durationMs: 9000,
        action: {
          label: t('recurrence.undo'),
          onClick: async () => {
            await undoRecurringSpawn(payload.spawnedTaskId);
            await refreshActiveProject();
          },
        },
      });
    }).then((fn) => {
      unlistenRec = fn;
    });
    void onAutomationExecuted((payload) => {
      void refreshActiveProject();
      const undo = payload.undoAction;
      useToastStore.getState().pushToast({
        tone: 'info',
        message: `${payload.ruleName}: ${payload.taskTitle} (${payload.actionSummary})`,
        durationMs: 7000,
        action:
          undo?.kind === 'move_to_lane'
            ? {
                label: t('common.undo'),
                onClick: async () => {
                  await moveTask(undo.taskId, undo.laneId, 0);
                  await refreshActiveProject();
                },
              }
            : undefined,
      });
    }).then((fn) => {
      unlistenAuto = fn;
    });
    return () => {
      unlistenDb?.();
      unlistenDomain?.();
      unlistenRec?.();
      unlistenAuto?.();
      unlistenState?.();
      unlistenFocus?.();
      unsubFocusStore?.();
      unlistenCompPrefs?.();
      unlistenCompVis?.();
      unlistenTimerSync?.();
      unlistenReqTimer?.();
      unlistenCompReview?.();
      unlistenCompSettings?.();
      unlistenVaultSwitched?.();
    };
  }, [handleExternalDbChange, openOverlay, refreshActiveProject, t]);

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

  // Register CAS conflict toast handler & global Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z shortcuts
  useEffect(() => {
    useUndoStore.getState().setOnConflict(() => {
      useToastStore.getState().pushToast({
        tone: 'warning',
        message: t('undo.casConflict'),
        durationMs: 6000,
      });
    });

    const buildExecutor = () => ({
      getTask: (id: string) => api.getTask(id),
      updateTask: (task: import('@/lib/types').TaskItem, flag: boolean) => api.updateTask(task, flag),
      moveTask: (id: string, l: string, i: number, flag: boolean) => api.moveTask(id, l, i, flag),
      setTaskLabels: (id: string, ls: string[], flag: boolean) => api.setTaskLabels(id, ls, flag),
      archiveTask: (id: string, flag: boolean) => api.archiveTask(id, flag),
      restoreTask: (id: string, flag: boolean) => api.restoreTask(id, flag),
      cancelScheduledTaskDelete: (id: string) => api.cancelScheduledTaskDelete(id),
      scheduleTaskDelete: (id: string) => api.scheduleTaskDelete(id),
      createTask: (l: string, ti: string, top: boolean, flag: boolean) => api.createTask(l, ti, top, flag),
      deleteTask: (id: string, flag: boolean) => api.deleteTask(id, flag),
      upsertTimeBlock: (b: import('@/lib/types').TimeBlock) => api.upsertTimeBlock(b),
      deleteTimeBlock: (id: string) => api.deleteTimeBlock(id),
      refreshAll: () => refreshActiveProject(),
    });

    const onUndoKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const modEarly = event.ctrlKey || event.metaKey;
      if (modEarly && event.shiftKey && event.key.toLowerCase() === 'w') {
        event.preventDefault();
        usePresentationStore.getState().toggleOverlay({ kind: 'vault-switcher' });
        return;
      }
      if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (useSplitViewStore.getState().enabled) {
          event.preventDefault();
          useSplitViewStore
            .getState()
            .setActivePane(event.key === 'ArrowLeft' ? 'left' : 'right');
        }
        return;
      }
      if (isEditableTarget(event.target)) return;
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (mod && event.key === '\\') {
        event.preventDefault();
        const splitState = useSplitViewStore.getState();
        if (!splitState.enabled && !canUseSplitView(window.innerWidth)) {
          useToastStore.getState().pushToast({
            tone: 'warning',
            message: t('splitView.tooNarrow'),
          });
          return;
        }
        splitState.toggle();
        return;
      }
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        void useUndoStore
          .getState()
          .undo(buildExecutor())
          .then((res) => {
            if (res.ok && res.entry) {
              useToastStore.getState().pushToast({
                tone: 'info',
                message: t('undo.undoneToast', { label: res.entry.label }),
                durationMs: 3500,
              });
            }
          });
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        void useUndoStore
          .getState()
          .redo(buildExecutor())
          .then((res) => {
            if (res.ok && res.entry) {
              useToastStore.getState().pushToast({
                tone: 'info',
                message: t('undo.redoneToast', { label: res.entry.label }),
                durationMs: 3500,
              });
            }
          });
      }
    };
    const onToggleSplitEvent = () => {
      const splitState = useSplitViewStore.getState();
      if (!splitState.enabled && !canUseSplitView(window.innerWidth)) {
        useToastStore.getState().pushToast({
          tone: 'warning',
          message: t('splitView.tooNarrow'),
        });
        return;
      }
      splitState.toggle();
    };
    window.addEventListener('keydown', onUndoKey);
    window.addEventListener('ferro:toggle-split-view', onToggleSplitEvent);
    return () => {
      window.removeEventListener('keydown', onUndoKey);
      window.removeEventListener('ferro:toggle-split-view', onToggleSplitEvent);
      useUndoStore.getState().setOnConflict(null);
    };
  }, [refreshActiveProject, t]);

  useEffect(() => {
    if (activeOverlay?.kind === 'create-task') {
      setNewTaskTitle('');
      setNewTaskParsed(null);
      setNewTaskLaneId(activeOverlay.laneId ?? lanes[0]?.id ?? '');
      setNewTaskDueDate(activeOverlay.dueDate ?? '');
      setSelectedTemplateId('');
      void listTaskTemplates().then(setTaskTemplates);
    } else if (activeOverlay?.kind === 'create-project') {
      setNewProjectName('');
      setSelectedProjectTemplateId('');
      void api.listProjectTemplates().then(setProjectTemplates);
    }
  }, [activeOverlay, lanes]);

  const handleCreateProject = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newProjectName.trim()) return;
    if (selectedProjectTemplateId) {
      try {
        const created = await api.createProjectFromTemplate(
          newProjectName.trim(),
          selectedProjectTemplateId,
        );
        await useWorkspaceStore.getState().bootstrap();
        await useWorkspaceStore.getState().selectProject(created.id);
        closeOverlay();
      } catch (err) {
        useToastStore.getState().pushToast({
          tone: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }
    const created = await createProject(newProjectName.trim());
    if (created) closeOverlay();
  };

  const handleCreateTask = async (event: React.FormEvent) => {
    event.preventDefault();
    let laneId = newTaskLaneId || lanes[0]?.id;
    if (!laneId || !newTaskTitle.trim()) return;
    const cleanTitle = newTaskParsed?.cleanTitle || newTaskTitle.trim();
    const finalDue = newTaskDueDate.trim() || newTaskParsed?.dueDate || null;
    const finalPriority = newTaskParsed?.priority ?? null;
    const finalLabelIds = newTaskParsed?.labelIds ?? [];

    if (newTaskParsed?.projectId && newTaskParsed.projectId !== activeProjectId) {
      const targetLanes = await api.listLanes(newTaskParsed.projectId);
      if (targetLanes[0]) laneId = targetLanes[0].id;
    }

    if (selectedTemplateId) {
      const created = await createTaskFromTemplate({
        laneId,
        title: cleanTitle,
        templateId: selectedTemplateId,
        dueDate: finalDue,
        priorityOverride: finalPriority,
      });
      if (created) {
        if (finalLabelIds.length > 0) {
          await setTaskLabels(created.id, finalLabelIds);
        }
        await refreshActiveProject();
        closeOverlay();
      }
      return;
    }
    const created = await createTask(laneId, cleanTitle, false);
    if (created && (finalDue || finalPriority)) {
      await updateTask({
        ...created,
        priority: finalPriority ?? created.priority,
        due_date: finalDue ?? created.due_date,
      });
    }
    if (created && finalLabelIds.length > 0) {
      await setTaskLabels(created.id, finalLabelIds);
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
          unreadNotifications={unreadNotifications}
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
      <WhatsNewDialog />
      <AgentActivityDrawer />
      <AiSummaryDialog />
      <VaultSwitcherModal />
      <NotificationInboxPopover onUnreadChange={setUnreadNotifications} />
      {activeOverlay?.kind === 'daily-review' ? (
        <Suspense fallback={null}>
          <DailyReviewDialog />
        </Suspense>
      ) : null}
      <ToastHost />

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
          {projectTemplates.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="new-project-template"
                className="text-xs font-medium"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('templates.fromProjectTemplate')}
              </label>
              <select
                id="new-project-template"
                value={selectedProjectTemplateId}
                onChange={(e) => setSelectedProjectTemplateId(e.target.value)}
                className="fb-input h-9 px-3 text-sm"
              >
                <option value="">{t('templates.none')}</option>
                {projectTemplates.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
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
          <div className="flex flex-col gap-1.5">
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('task.title')}
            </span>
            <SmartTaskInput
              autoFocus
              required
              showHint
              value={newTaskTitle}
              onChange={setNewTaskTitle}
              onParsedChange={setNewTaskParsed}
              labels={labels}
              projects={projects}
              placeholder={t('board.taskTitle')}
              resetToken={activeOverlay?.kind === 'create-task' ? 'open' : 'closed'}
            />
          </div>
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
          {taskTemplates.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="new-task-template"
                className="text-xs font-medium"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('templates.fromTemplate')}
              </label>
              <select
                id="new-task-template"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="fb-input h-9 px-3 text-sm"
              >
                <option value="">{t('templates.none')}</option>
                {taskTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
              {selectedTemplateId ? (
                <p
                  className="m-0 text-[11px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {(() => {
                    const tpl = taskTemplates.find((item) => item.id === selectedTemplateId);
                    if (!tpl) return null;
                    return t('templates.previewHint', {
                      priority: t(`priority.${tpl.defaultPriority}`),
                      count: tpl.defaultSubtasks.length,
                    });
                  })()}
                </p>
              ) : null}
            </div>
          ) : null}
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

      <SpotlightTourOverlay />
      <DemoSandboxHost />
      {activeOverlay?.kind === 'ai-architect' ? (
        <AiArchitectDialog
          open
          projectId={activeOverlay.projectId}
          initialDocRelPath={activeOverlay.docRelPath}
          onClose={closeOverlay}
        />
      ) : null}
    </ThemeProvider>
  );
}

export default AppShell;
