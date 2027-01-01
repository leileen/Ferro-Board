import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Check,
  ExternalLink,
  Ghost,
  MessageCircle,
  Moon,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react';

import { ThemeProvider } from '@/design-system/ThemeProvider';
import { CompanionBriefingPopover } from '@/features/companion/CompanionBriefingPopover';
import { PetChatPopover } from '@/features/companion/PetChatPopover';
import { CompanionFocusPill } from '@/features/companion/CompanionFocusPill';
import { PetAvatar } from '@/features/companion/PetAvatar';
import {
  getCompanionDialogue,
  getMilestoneNudge,
} from '@/features/companion/companionDialogue';
import { computeHomeTaskBuckets } from '@/features/home/homeUtils';
import { useT } from '@/i18n';
import { formatLocalIsoDate } from '@/lib/smartTaskParser';

function addDaysFromTodayIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatLocalIsoDate(d);
}
import * as api from '@/lib/tauri';
import type {
  PendingPetAskInfo,
  PetState,
  Project,
  TaskItem,
  TimerSyncPayload,
} from '@/lib/types';
import { useCompanionStore } from '@/stores/useCompanionStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

const SLEEP_W = 140;
const SLEEP_H = 68;
const EXPANDED_W = 316;
const EXPANDED_H = 200;
const POPOVER_W = 348;
const POPOVER_H = 440;

interface LocalTimerState {
  taskId: string | null;
  taskTitle: string | null;
  phase: 'work' | 'break';
  status: 'idle' | 'running' | 'paused' | 'completed';
  remainingSeconds: number;
  elapsedWorkSeconds: number;
  workMinutes: number;
  breakMinutes: number;
  startedAtMs: number | null;
}

const INITIAL_TIMER: LocalTimerState = {
  taskId: null,
  taskTitle: null,
  phase: 'work',
  status: 'idle',
  remainingSeconds: 25 * 60,
  elapsedWorkSeconds: 0,
  workMinutes: 25,
  breakMinutes: 5,
  startedAtMs: null,
};

function CompanionShell() {
  const t = useT();

  const designSystem = useSettingsStore((s) => s.designSystem);
  const colorMode = useSettingsStore((s) => s.colorMode);
  const locale = useSettingsStore((s) => s.locale);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const applyExternalSettings = useSettingsStore((s) => s.applyExternalSettings);

  const skin = useCompanionStore((s) => s.prefs.skin);
  const persona = useCompanionStore((s) => s.prefs.persona);
  const corner = useCompanionStore((s) => s.prefs.corner);
  const ghostMode = useCompanionStore((s) => s.prefs.ghostMode);
  const ghostShortcut = useCompanionStore((s) => s.prefs.ghostShortcut);
  const sleepMode = useCompanionStore((s) => s.prefs.sleepMode);
  const localAiBriefing = useCompanionStore((s) => s.prefs.localAiBriefing);
  const timerDisplay = useCompanionStore((s) => s.prefs.timerDisplay);
  const hydrateCompanion = useCompanionStore((s) => s.hydrate);
  const applyExternalPrefs = useCompanionStore((s) => s.applyExternalPrefs);
  const updatePrefs = useCompanionStore((s) => s.updatePrefs);

  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [timer, setTimer] = useState<LocalTimerState>(INITIAL_TIMER);
  const [hovered, setHovered] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [pendingAsks, setPendingAsks] = useState<PendingPetAskInfo[]>([]);
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [mcpActiveCount, setMcpActiveCount] = useState(0);

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const bubbleTimerRef = useRef<number | null>(null);
  const readyFiredRef = useRef(false);

  const resolvedTheme: 'light' | 'dark' = useMemo(() => {
    if (colorMode === 'dark' || colorMode === 'light') return colorMode;
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    }
    return 'light';
  }, [colorMode]);

  const showBubble = useCallback((text: string, autoHideMs = 4200) => {
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
    }
    setBubbleText(text);
    if (autoHideMs > 0) {
      bubbleTimerRef.current = window.setTimeout(() => {
        bubbleTimerRef.current = null;
        setBubbleText(null);
      }, autoHideMs);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const [projList, allTasks, claims] = await Promise.all([
        api.listProjects(false),
        api.listAllTasks(),
        api.listActiveAgentClaims(),
      ]);
      setProjects(projList);
      setTasks(allTasks);
      setMcpActiveCount(claims.length);
    } catch {
      // non-fatal during startup
    }
  }, []);

  // Mark transparent window ready ONLY after React mounts and completes 2 paint frames (prevents white flash!)
  useEffect(() => {
    document.documentElement.setAttribute('data-window', 'companion');
    document.documentElement.style.background = 'transparent';

    let cancelled = false;
    void Promise.all([hydrateSettings(), hydrateCompanion(), loadWorkspace()]).then(() => {
      if (cancelled || readyFiredRef.current) return;
      readyFiredRef.current = true;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          void api.companionMarkReady();
          void api.requestTimerSync();
        });
      });
    });

    let unSettings: (() => void) | undefined;
    let unPrefs: (() => void) | undefined;
    let unDb: (() => void) | undefined;
    let unState: (() => void) | undefined;
    let unTimer: (() => void) | undefined;
    let unNudge: (() => void) | undefined;

    void api.onSettingsChanged((next) => applyExternalSettings(next)).then((fn) => {
      unSettings = fn;
    });
    void api.onCompanionPrefsChanged((next) => applyExternalPrefs(next)).then((fn) => {
      unPrefs = fn;
    });
    void api.onDbChanged(() => void loadWorkspace()).then((fn) => {
      unDb = fn;
    });
    void api
      .onStateChanged((payload) => {
        if (payload.source !== 'companion') void loadWorkspace();
      })
      .then((fn) => {
        unState = fn;
      });
    void api
      .onTimerSync((payload: TimerSyncPayload) => {
        if (payload.source === 'companion') return;
        setTimer({
          taskId: payload.taskId,
          taskTitle: payload.taskTitle,
          phase: payload.phase,
          status: payload.status,
          remainingSeconds: payload.remainingSeconds,
          elapsedWorkSeconds: payload.elapsedWorkSeconds,
          workMinutes: payload.workMinutes,
          breakMinutes: payload.breakMinutes,
          startedAtMs: payload.startedAtMs,
        });
        if (payload.reason === 'done') {
          setCelebrating(true);
          showBubble(
            getMilestoneNudge('work_done', useCompanionStore.getState().prefs.persona, useSettingsStore.getState().locale, payload.taskTitle),
            4500,
          );
          window.setTimeout(() => setCelebrating(false), 3200);
        } else if (payload.reason === 'break_done') {
          showBubble(
            getMilestoneNudge('break_done', useCompanionStore.getState().prefs.persona, useSettingsStore.getState().locale),
            4500,
          );
        }
      })
      .then((fn) => {
        unTimer = fn;
      });
    void api
      .onCompanionNudge((payload) => {
        showBubble(`${payload.title}: ${payload.body}`, 5500);
      })
      .then((fn) => {
        unNudge = fn;
      });
    let unVault: (() => void) | undefined;
    void api
      .onVaultSwitched(() => {
        setProjects([]);
        setTasks([]);
        setTimer(INITIAL_TIMER);
        setPendingAsks([]);
        void loadWorkspace();
      })
      .then((fn) => {
        unVault = fn;
      });

    let unDomain: (() => void) | undefined;
    void api.listPendingPetAsks().then((list) => {
      if (!cancelled && list.length > 0) {
        setPendingAsks(list);
        setPopoverOpen(false);
        setChatOpen(true);
      }
    }).catch(() => {});
    void api
      .onDomainEvent((evt) => {
        if (evt.type === 'petSay') {
          showBubble(evt.message, 5200);
          if (evt.mood === 'celebrating') {
            setCelebrating(true);
            window.setTimeout(() => setCelebrating(false), 3200);
          }
        } else if (evt.type === 'petAsk') {
          const item: PendingPetAskInfo = {
            askId: evt.askId,
            vaultId: evt.vaultId,
            question: evt.question,
            choices: evt.choices,
            timeoutSecs: evt.timeoutSecs,
            agentName: evt.agentName,
            createdAt: Date.now(),
          };
          setPendingAsks((prev) =>
            prev.some((a) => a.askId === item.askId) ? prev : [...prev, item],
          );
          setPopoverOpen(false);
          setChatOpen(true);
        } else if (evt.type === 'petAskResolved') {
          setPendingAsks((prev) => prev.filter((a) => a.askId !== evt.askId));
        } else if (evt.type === 'petStatusChanged') {
          const pct = evt.progressPct !== null ? ` (${evt.progressPct}%)` : '';
          showBubble(`${evt.label || evt.status}${pct}`, 4500);
        }
      })
      .then((fn) => {
        unDomain = fn;
      });

    return () => {
      cancelled = true;
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
      unSettings?.();
      unPrefs?.();
      unDb?.();
      unState?.();
      unTimer?.();
      unNudge?.();
      unVault?.();
      unDomain?.();
    };
  }, [applyExternalPrefs, applyExternalSettings, hydrateCompanion, hydrateSettings, loadWorkspace, showBubble]);

  // Refresh workspace tasks whenever Mini Briefing Popover opens
  useEffect(() => {
    if (popoverOpen) {
      void loadWorkspace();
    }
  }, [popoverOpen, loadWorkspace]);

  // Dynamic anchored window resizing so click-through stays snug and never jumps corner
  useEffect(() => {
    if (!api.isTauri()) return;
    if (sleepMode) {
      void api.resizeCompanionAnchored(SLEEP_W, SLEEP_H);
    } else if (chatOpen) {
      void api.setCompanionChatOpen(true, 360, pendingAsks.length > 0 ? 490 : 440);
    } else if (popoverOpen) {
      void api.resizeCompanionAnchored(POPOVER_W, POPOVER_H);
    } else if (hovered || Boolean(bubbleText)) {
      void api.resizeCompanionAnchored(EXPANDED_W, EXPANDED_H);
    } else {
      void api.setCompanionChatOpen(false);
    }
  }, [sleepMode, chatOpen, pendingAsks.length, popoverOpen, hovered, bubbleText]);

  const today = formatLocalIsoDate(new Date());
  const weekEnd = addDaysFromTodayIso(7);
  const buckets = useMemo(
    () =>
      computeHomeTaskBuckets(tasks, projects, {
        selectedProjectId: null,
        today,
        weekEnd,
      }),
    [tasks, projects, today, weekEnd],
  );

  const activeTask = timer.taskId
    ? tasks.find((item) => item.id === timer.taskId) ?? null
    : null;
  const activeTaskTitle = timer.taskTitle ?? activeTask?.title ?? null;

  const petState: PetState = ghostMode
    ? 'ghost'
    : sleepMode
      ? 'sleep'
      : celebrating
        ? 'celebrate'
        : mcpActiveCount > 0
          ? 'mcp'
          : timer.status === 'running' && timer.phase === 'break'
            ? 'break'
            : timer.status === 'running'
              ? 'focus'
              : buckets.overdue.length > 0
                ? 'overdue'
                : 'normal';

  const totalPhaseSec = (timer.phase === 'work' ? timer.workMinutes : timer.breakMinutes) * 60;
  const liveRemaining =
    timer.status === 'running' && timer.startedAtMs !== null
      ? Math.max(0, timer.remainingSeconds - Math.floor((Date.now() - timer.startedAtMs) / 1000))
      : timer.remainingSeconds;
  const progress =
    totalPhaseSec > 0 ? Math.min(1, Math.max(0, 1 - liveRemaining / totalPhaseSec)) : 0;

  const emitTimer = (reason: TimerSyncPayload['reason'], next: LocalTimerState) => {
    setTimer(next);
    void api.broadcastTimerSync({
      source: 'companion',
      reason,
      taskId: next.taskId,
      taskTitle: next.taskTitle,
      phase: next.phase,
      status: next.status,
      remainingSeconds: next.remainingSeconds,
      elapsedWorkSeconds: next.elapsedWorkSeconds,
      workMinutes: next.workMinutes,
      breakMinutes: next.breakMinutes,
      startedAtMs: next.startedAtMs,
      timestamp: Date.now(),
    });
  };

  const handleTogglePauseResume = () => {
    if (timer.status === 'running') {
      const elapsedDelta =
        timer.startedAtMs !== null
          ? Math.max(0, Math.floor((Date.now() - timer.startedAtMs) / 1000))
          : 0;
      emitTimer('pause', {
        ...timer,
        status: 'paused',
        remainingSeconds: Math.max(0, timer.remainingSeconds - elapsedDelta),
        elapsedWorkSeconds:
          timer.phase === 'work'
            ? timer.elapsedWorkSeconds + elapsedDelta
            : timer.elapsedWorkSeconds,
        startedAtMs: null,
      });
    } else {
      const nextRemaining =
        timer.status === 'idle' || timer.status === 'completed'
          ? timer.workMinutes * 60
          : timer.remainingSeconds;
      emitTimer(timer.status === 'paused' ? 'resume' : 'start', {
        ...timer,
        taskId: timer.taskId ?? buckets.topFocus[0]?.id ?? null,
        taskTitle: timer.taskTitle ?? buckets.topFocus[0]?.title ?? null,
        status: 'running',
        remainingSeconds: nextRemaining,
        startedAtMs: Date.now(),
      });
    }
  };

  const handlePlus5 = () => {
    const elapsedDelta =
      timer.status === 'running' && timer.startedAtMs !== null
        ? Math.max(0, Math.floor((Date.now() - timer.startedAtMs) / 1000))
        : 0;
    const baseRem = Math.max(0, timer.remainingSeconds - elapsedDelta);
    emitTimer('plus5', {
      ...timer,
      remainingSeconds: baseRem + 300,
      elapsedWorkSeconds:
        timer.phase === 'work'
          ? timer.elapsedWorkSeconds + elapsedDelta
          : timer.elapsedWorkSeconds,
      workMinutes: timer.phase === 'work' ? Math.min(180, timer.workMinutes + 5) : timer.workMinutes,
      breakMinutes: timer.phase === 'break' ? Math.min(60, timer.breakMinutes + 5) : timer.breakMinutes,
      startedAtMs: timer.status === 'running' ? Date.now() : null,
    });
    showBubble(locale === 'vi' ? 'Đã thêm +5 phút!' : 'Added +5 minutes!', 2500);
  };

  const handleDoneTask = async () => {
    const taskId = timer.taskId;
    if (taskId) {
      try {
        await api.setTaskStatus(taskId, 'done');
        await api.broadcastStateChange('companion', 'task_completed');
        await loadWorkspace();
      } catch {
        // non-fatal
      }
    }
    setCelebrating(true);
    emitTimer('done', {
      ...timer,
      phase: 'break',
      status: 'idle',
      remainingSeconds: timer.breakMinutes * 60,
      elapsedWorkSeconds: 0,
      startedAtMs: null,
    });
    showBubble(
      getCompanionDialogue({
        persona,
        locale,
        state: 'celebrate',
        completedTodayCount: 1,
      }),
      3500,
    );
    window.setTimeout(() => setCelebrating(false), 3200);
  };

  const handleStartFocusFromPopover = (task: TaskItem) => {
    setPopoverOpen(false);
    emitTimer('start', {
      ...timer,
      taskId: task.id,
      taskTitle: task.title,
      phase: 'work',
      status: 'running',
      remainingSeconds: timer.workMinutes * 60,
      elapsedWorkSeconds: 0,
      startedAtMs: Date.now(),
    });
  };

  const handlePetPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || sleepMode) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    draggingRef.current = false;
  };

  const handlePetPointerMove = (e: React.PointerEvent) => {
    if (!dragStartRef.current || draggingRef.current || !api.isTauri()) return;
    const dx = Math.abs(e.clientX - dragStartRef.current.x);
    const dy = Math.abs(e.clientY - dragStartRef.current.y);
    if (dx > 5 || dy > 5) {
      draggingRef.current = true;
      dragStartRef.current = null;
      setPopoverOpen(false);
      void getCurrentWindow()
        .startDragging()
        .finally(() => {
          draggingRef.current = false;
          window.setTimeout(() => {
            void api.snapCompanionNearestCorner();
          }, 80);
        });
    }
  };

  const handlePetPointerUp = () => {
    if (dragStartRef.current && !draggingRef.current) {
      if (sleepMode) {
        void api.toggleCompanionSleep();
      } else {
        setPopoverOpen((open) => !open);
      }
    }
    dragStartRef.current = null;
  };

  const handleMilestone = useCallback(
    (msg: string) => {
      showBubble(msg, 4000);
    },
    [showBubble],
  );

  const isRightSide = corner === 'tr' || corner === 'br';
  const isTopSide = corner === 'tl' || corner === 'tr';

  const currentDialogue = getCompanionDialogue({
    persona,
    locale,
    state: petState,
    overdueCount: buckets.overdue.length,
    dueTodayCount: buckets.dueToday.length,
    topFocusTitles: buckets.topFocus.map((item) => item.title),
    focusElapsedMinutes: Math.floor(timer.elapsedWorkSeconds / 60),
    mcpActiveCount,
    ghostShortcut,
  });

  if (sleepMode) {
    return (
      <div
        className="flex h-full w-full items-end justify-center overflow-hidden bg-transparent pb-0"
        onClick={() => void api.toggleCompanionSleep()}
        role="button"
        tabIndex={0}
        aria-label={t('companion.wake')}
        title={t('companion.wake')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') void api.toggleCompanionSleep();
        }}
      >
        <PetAvatar
          skin={skin}
          state="sleep"
          designSystem={designSystem}
          resolvedTheme={resolvedTheme}
          size={64}
          interactive={false}
        />
      </div>
    );
  }

  return (
    <div
      className={`flex h-full w-full flex-col gap-1.5 overflow-hidden bg-transparent p-3 ${
        isTopSide ? 'justify-start' : 'justify-end'
      } ${isRightSide ? 'items-end' : 'items-start'}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-testid="desktop-companion"
      data-corner={corner}
    >
      {/* Pet Chat 2-Way Popover (above when bottom-docked) */}
      {chatOpen && !isTopSide ? (
        <PetChatPopover
          locale={locale}
          projectId={projects[0]?.id ?? null}
          pendingAsks={pendingAsks}
          onAskResolved={(askId) =>
            setPendingAsks((prev) => prev.filter((a) => a.askId !== askId))
          }
          onActionExecuted={() => void loadWorkspace()}
          onClose={() => {
            setChatOpen(false);
            void api.setCompanionChatOpen(false);
          }}
        />
      ) : null}

      {/* Popover (positioned above when docked bottom, below when docked top) */}
      {!chatOpen && popoverOpen && !isTopSide ? (
        <CompanionBriefingPopover
          mode="desktop"
          persona={persona}
          locale={locale}
          overdueCount={buckets.overdue.length}
          dueTodayCount={buckets.dueToday.length}
          topFocus={buckets.topFocus}
          projects={projects}
          localAiBriefing={localAiBriefing}
          initialMessage={bubbleText ?? currentDialogue}
          sleepMode={sleepMode}
          onStartFocus={handleStartFocusFromPopover}
          onOpenDailyReview={() => {
            setPopoverOpen(false);
            void api.companionOpenDailyReview();
          }}
          onOpenSettings={() => {
            setPopoverOpen(false);
            void api.companionOpenSettings();
          }}
          onToggleDesktop={() => void api.hideCompanion()}
          onToggleSleep={() => {
            setPopoverOpen(false);
            void api.toggleCompanionSleep();
          }}
          onClose={() => setPopoverOpen(false)}
        />
      ) : null}

      {/* Ghost unlock hint or transient speech bubble */}
      {!popoverOpen && !chatOpen && (bubbleText || ghostMode) ? (
        <div
          className="fc-glass-surface fc-bubble-in flex max-w-[272px] items-start justify-between gap-2 px-3 py-1.5 text-[11.5px] leading-snug"
          style={{
            borderRadius: '14px',
            color: 'var(--fb-on-surface)',
            opacity: ghostMode ? 0.65 : 1,
          }}
        >
          <span>
            {ghostMode
              ? t('companion.ghostUnlockHint', { shortcut: ghostShortcut })
              : bubbleText}
          </span>
          {!ghostMode ? (
            <button
              type="button"
              onClick={() => setBubbleText(null)}
              aria-label={t('common.dismiss')}
              className="mt-0.5 shrink-0 cursor-pointer border-0 bg-transparent p-0 opacity-60 hover:opacity-100"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <X size={10} />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Hover action bar (task name + Pause / +5m / Done + quick tools) */}
      {hovered && !popoverOpen && !chatOpen && !ghostMode ? (
        <div
          className="fc-glass-surface fc-bubble-in flex max-w-[288px] flex-col gap-1 px-2.5 py-1.5"
          style={{ borderRadius: '16px', color: 'var(--fb-on-surface)' }}
        >
          {activeTaskTitle ? (
            <div className="truncate px-0.5 text-[11px] font-semibold">
              {activeTaskTitle}
            </div>
          ) : null}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleTogglePauseResume}
              className="flex h-6 cursor-pointer items-center gap-1 rounded-full border-0 px-2 text-[10.5px] font-semibold"
              style={{
                background: 'var(--fb-primary)',
                color: 'var(--fb-on-primary)',
              }}
            >
              {timer.status === 'running' ? <Pause size={10} /> : <Play size={10} />}
              {timer.status === 'running' ? t('companion.pause') : t('companion.resume')}
            </button>
            <button
              type="button"
              onClick={handlePlus5}
              className="flex h-6 cursor-pointer items-center gap-0.5 rounded-full border-0 px-2 text-[10.5px] font-semibold"
              style={{
                background: 'var(--fb-surface-container-high)',
                color: 'var(--fb-on-surface)',
              }}
            >
              <Plus size={10} />5
            </button>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                setChatOpen(true);
              }}
              aria-label="Pet Chat"
              title={locale === 'vi' ? 'Mở Pet Chat' : 'Open Pet Chat'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 p-0"
              style={{
                background: 'var(--fb-primary-container)',
                color: 'var(--fb-on-primary-container)',
              }}
            >
              <MessageCircle size={11} />
            </button>
            <button
              type="button"
              onClick={() => void handleDoneTask()}
              className="flex h-6 cursor-pointer items-center gap-1 rounded-full border-0 px-2 text-[10.5px] font-semibold"
              style={{
                background: 'var(--fb-success-container, rgba(20,108,46,0.18))',
                color: 'var(--fb-success, #146c2e)',
              }}
            >
              <Check size={10} />
              {t('companion.done')}
            </button>
            <button
              type="button"
              title={t('companion.ghostMode')}
              aria-label={t('companion.ghostMode')}
              onClick={() => void api.toggleCompanionGhost()}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent opacity-70 hover:opacity-100"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <Ghost size={11} />
            </button>
            <button
              type="button"
              title={t('companion.sleepPeek')}
              aria-label={t('companion.sleepPeek')}
              onClick={() => void api.toggleCompanionSleep()}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent opacity-70 hover:opacity-100"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <Moon size={11} />
            </button>
            <button
              type="button"
              title={t('companion.openMain')}
              aria-label={t('companion.openMain')}
              onClick={() => void api.showMainWindow()}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent opacity-70 hover:opacity-100"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <ExternalLink size={11} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main row: Pet + Focus Pill (auto-flips side by corner so nothing clips off-screen) */}
      <div
        className={`flex items-center gap-2 ${
          isRightSide ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <div
          onPointerDown={handlePetPointerDown}
          onPointerMove={handlePetPointerMove}
          onPointerUp={handlePetPointerUp}
          role="button"
          tabIndex={0}
          aria-label={t('companion.title')}
          className="flex h-[74px] w-[74px] shrink-0 cursor-grab items-center justify-center active:cursor-grabbing"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setPopoverOpen((o) => !o);
          }}
        >
          <PetAvatar
            skin={skin}
            state={petState}
            designSystem={designSystem}
            resolvedTheme={resolvedTheme}
            size={68}
            progress={progress}
            interactive={!ghostMode && !popoverOpen}
          />
        </div>

        <CompanionFocusPill
          status={timer.status}
          phase={timer.phase}
          workMinutes={timer.workMinutes}
          breakMinutes={timer.breakMinutes}
          anchorRemainingSeconds={timer.remainingSeconds}
          anchorElapsedSeconds={timer.elapsedWorkSeconds}
          startedAtMs={timer.startedAtMs}
          taskTitle={activeTaskTitle}
          persona={persona}
          locale={locale}
          timerDisplay={timerDisplay}
          onToggleDisplay={() =>
            void updatePrefs({
              timerDisplay: timerDisplay === 'remaining' ? 'elapsed' : 'remaining',
            })
          }
          onMilestone={handleMilestone}
        />
      </div>

      {/* Popover below when docked on top corners */}
      {chatOpen && isTopSide ? (
        <PetChatPopover
          locale={locale}
          projectId={projects[0]?.id ?? null}
          pendingAsks={pendingAsks}
          onAskResolved={(askId) =>
            setPendingAsks((prev) => prev.filter((a) => a.askId !== askId))
          }
          onActionExecuted={() => void loadWorkspace()}
          onClose={() => {
            setChatOpen(false);
            void api.setCompanionChatOpen(false);
          }}
        />
      ) : !chatOpen && popoverOpen && isTopSide ? (
        <CompanionBriefingPopover
          mode="desktop"
          persona={persona}
          locale={locale}
          overdueCount={buckets.overdue.length}
          dueTodayCount={buckets.dueToday.length}
          topFocus={buckets.topFocus}
          projects={projects}
          localAiBriefing={localAiBriefing}
          initialMessage={bubbleText ?? currentDialogue}
          sleepMode={sleepMode}
          onStartFocus={handleStartFocusFromPopover}
          onOpenDailyReview={() => {
            setPopoverOpen(false);
            void api.companionOpenDailyReview();
          }}
          onOpenSettings={() => {
            setPopoverOpen(false);
            void api.companionOpenSettings();
          }}
          onToggleDesktop={() => void api.hideCompanion()}
          onToggleSleep={() => {
            setPopoverOpen(false);
            void api.toggleCompanionSleep();
          }}
          onClose={() => setPopoverOpen(false)}
        />
      ) : null}
    </div>
  );
}

export function CompanionApp() {
  const projectsFallback = null;
  return (
    <ThemeProvider activeProject={projectsFallback} applyWindowVibrancy={false}>
      <CompanionShell />
    </ThemeProvider>
  );
}

export default CompanionApp;
