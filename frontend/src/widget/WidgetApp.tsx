import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  Square,
  Timer,
  X,
} from 'lucide-react';

import { FerroLogo } from '@/components/FerroLogo';
import { ThemeProvider } from '@/design-system/ThemeProvider';
import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { FocusSyncPayload, Priority, Project, TaskItem } from '@/lib/types';
import { useSettingsStore } from '@/stores/useSettingsStore';

const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function WidgetApp() {
  const t = useT();
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const applyExternalSettings = useSettingsStore((s) => s.applyExternalSettings);
  const widgetSettings = useSettingsStore((s) => s.widget);
  const setWidgetSettings = useSettingsStore((s) => s.setWidgetSettings);

  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [quickTitle, setQuickTitle] = useState('');
  const [adding, setAdding] = useState(false);

  const [focus, setFocus] = useState<{
    taskId: string | null;
    phase: 'work' | 'break';
    status: 'idle' | 'running' | 'paused' | 'completed';
    remainingSeconds: number;
    workMinutes: number;
    breakMinutes: number;
  }>({
    taskId: null,
    phase: 'work',
    status: 'idle',
    remainingSeconds: 25 * 60,
    workMinutes: 25,
    breakMinutes: 5,
  });

  const inputRef = useRef<HTMLInputElement>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const [projList, allTasks] = await Promise.all([
        api.listProjects(false),
        api.listAllTasks(),
      ]);
      setProjects(projList);
      setTasks(allTasks);
    } catch {
      // non-fatal during startup
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-window', 'widget');
    void hydrateSettings();
    void loadWorkspace();

    let unlistenSettings: (() => void) | undefined;
    let unlistenDb: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    let unlistenVault: (() => void) | undefined;

    void api
      .onVaultSwitched(() => {
        setProjects([]);
        setTasks([]);
        void loadWorkspace();
      })
      .then((fn) => {
        unlistenVault = fn;
      });

    void api
      .onSettingsChanged((next) => applyExternalSettings(next))
      .then((fn) => {
        unlistenSettings = fn;
      });
    void api
      .onDbChanged(() => {
        void loadWorkspace();
      })
      .then((fn) => {
        unlistenDb = fn;
      });
    void api
      .onStateChanged((payload) => {
        if (payload.source !== 'widget') {
          void loadWorkspace();
        }
      })
      .then((fn) => {
        unlistenState = fn;
      });
    void api
      .onFocusSync((payload: FocusSyncPayload) => {
        if (payload.source === 'widget') return;
        setFocus({
          taskId: payload.taskId,
          phase: payload.phase,
          status: payload.status,
          remainingSeconds: payload.remainingSeconds,
          workMinutes: payload.workMinutes,
          breakMinutes: payload.breakMinutes,
        });
      })
      .then((fn) => {
        unlistenFocus = fn;
      });

    return () => {
      unlistenSettings?.();
      unlistenDb?.();
      unlistenState?.();
      unlistenFocus?.();
      unlistenVault?.();
    };
  }, [applyExternalSettings, hydrateSettings, loadWorkspace]);

  // Local countdown mirror when timer is running
  useEffect(() => {
    if (focus.status !== 'running') return;
    const id = window.setInterval(() => {
      setFocus((prev) => {
        if (prev.status !== 'running') return prev;
        if (prev.remainingSeconds <= 1) {
          return { ...prev, status: 'completed', remainingSeconds: 0 };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [focus.status]);

  const topTasks = useMemo(() => {
    return tasks
      .filter((item) => !item.archived_at && item.status !== 'done')
      .sort((a, b) => {
        const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (pr !== 0) return pr;
        const da = a.due_date ?? '9999-12-31';
        const db = b.due_date ?? '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return a.number - b.number;
      })
      .slice(0, 5);
  }, [tasks]);

  const projectKeyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.key);
    return map;
  }, [projects]);

  const emitFocus = (next: typeof focus) => {
    setFocus(next);
    void api.broadcastFocusState({
      source: 'widget',
      ...next,
      timestamp: Date.now(),
    });
  };

  const handleTogglePlayPause = () => {
    if (focus.status === 'running') {
      emitFocus({ ...focus, status: 'paused' });
    } else {
      const nextRemaining =
        focus.status === 'idle' || focus.status === 'completed'
          ? focus.workMinutes * 60
          : focus.remainingSeconds;
      const targetTaskId = focus.taskId ?? topTasks[0]?.id ?? null;
      emitFocus({
        ...focus,
        taskId: targetTaskId,
        phase: 'work',
        status: 'running',
        remainingSeconds: nextRemaining,
      });
    }
  };

  const handleStopFocus = () => {
    emitFocus({
      ...focus,
      phase: 'work',
      status: 'idle',
      remainingSeconds: focus.workMinutes * 60,
    });
  };

  const handleTogglePin = async () => {
    const next = !widgetSettings.alwaysOnTop;
    setWidgetSettings({ alwaysOnTop: next });
    await api.setWidgetAlwaysOnTop(next);
  };

  const handleCompleteTask = async (task: TaskItem) => {
    try {
      await api.setTaskStatus(task.id, 'done');
      await api.broadcastStateChange('widget', 'task_completed');
      await loadWorkspace();
    } catch {
      // ignore transient error
    }
  };

  const handleQuickAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || adding || projects.length === 0) return;
    setAdding(true);
    try {
      const proj = projects[0];
      const lanes = await api.listLanes(proj.id);
      const targetLane =
        lanes.find((l) => l.status === 'todo') ??
        lanes.find((l) => l.status !== 'done') ??
        lanes[0];
      if (!targetLane) return;
      await api.createTask(targetLane.id, title, true);
      setQuickTitle('');
      await api.broadcastStateChange('widget', 'task_created');
      await loadWorkspace();
    } finally {
      setAdding(false);
    }
  };

  const activeProject = projects[0] ?? null;
  const opacity = Math.min(1, Math.max(0.5, widgetSettings.opacityPercent / 100));

  return (
    <ThemeProvider activeProject={activeProject} applyWindowVibrancy={false}>
      <div className="h-full w-full bg-transparent p-3">
        <div
          className="flex h-full w-full flex-col overflow-hidden"
          style={{
            background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
            opacity,
            borderRadius: '20px',
            border: '1px solid var(--fb-outline-variant)',
            filter: 'drop-shadow(0 8px 18px rgba(0,0,0,0.22))',
            backdropFilter: 'var(--fb-overlay-blur, blur(24px))',
            WebkitBackdropFilter: 'var(--fb-overlay-blur, blur(24px))',
          }}
        >
          {/* Draggable Header */}
          <header
            data-tauri-drag-region
            className="flex shrink-0 select-none items-center justify-between gap-2 px-3 py-2"
            style={{
              borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
            }}
          >
            <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
              <FerroLogo size={18} />
              <span
                className="truncate text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
                data-tauri-drag-region
              >
                {t('widget.title')}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                variant={widgetSettings.alwaysOnTop ? 'tonal' : 'ghost'}
                size="icon"
                className="h-6 w-6"
                aria-label={t('widget.alwaysOnTop')}
                title={t('widget.alwaysOnTop')}
                onClick={() => void handleTogglePin()}
              >
                {widgetSettings.alwaysOnTop ? <Pin size={12} /> : <PinOff size={12} />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={t('widget.openMain')}
                title={t('widget.openMain')}
                onClick={() => void api.showMainWindow()}
              >
                <ExternalLink size={12} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={t('common.close')}
                title={t('common.close')}
                onClick={() => void api.hideWidgetWindow()}
              >
                <X size={13} />
              </Button>
            </div>
          </header>

          {/* Compact Pomodoro / Active Timer Bar */}
          <div
            className="mx-2.5 mt-2.5 flex items-center justify-between gap-2 px-3 py-2"
            style={{
              background:
                focus.status === 'running'
                  ? 'var(--fb-primary-container)'
                  : 'var(--fb-surface-container-low)',
              borderRadius: '14px',
              border: '1px solid var(--fb-outline-variant)',
            }}
          >
            <div className="flex items-center gap-2">
              <Timer
                size={14}
                style={{
                  color:
                    focus.status === 'running'
                      ? 'var(--fb-primary)'
                      : 'var(--fb-on-surface-variant)',
                }}
              />
              <span
                className="tabular-nums text-base font-bold tracking-tight"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {formatClock(focus.remainingSeconds)}
              </span>
              <Badge variant={focus.status === 'running' ? 'accent' : 'outline'} className="text-[9px]">
                {focus.phase === 'work' ? t('focus.workPhase') : t('focus.breakPhase')}
              </Badge>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant={focus.status === 'running' ? 'tonal' : 'primary'}
                size="icon"
                className="h-7 w-7"
                aria-label={focus.status === 'running' ? t('focus.pause') : t('focus.start')}
                onClick={handleTogglePlayPause}
              >
                {focus.status === 'running' ? <Pause size={13} /> : <Play size={13} />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={t('focus.reset')}
                onClick={handleStopFocus}
              >
                <Square size={12} />
              </Button>
            </div>
          </div>

          {/* Top 3-5 Priority Tasks */}
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 py-2.5">
            <div className="flex items-center justify-between px-1">
              <span
                className="text-[11px] font-semibold"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('widget.topTasks')}
              </span>
              <span
                className="tabular-nums text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {topTasks.length}
              </span>
            </div>

            {topTasks.length === 0 ? (
              <div
                className="flex flex-1 items-center justify-center p-4 text-center text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('widget.allDone')}
              </div>
            ) : (
              topTasks.map((task) => {
                const pk = projectKeyMap.get(task.project_id) ?? 'TASK';
                return (
                  <div
                    key={task.id}
                    className="fb-card flex items-center gap-2 px-2.5 py-2"
                    style={{ borderRadius: '12px' }}
                  >
                    <button
                      type="button"
                      onClick={() => void handleCompleteTask(task)}
                      aria-label={`${t('status.done')}: ${task.title}`}
                      className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors hover:border-[var(--fb-primary)]"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--fb-outline)',
                        color: 'var(--fb-primary)',
                      }}
                    >
                      <Check size={10} className="opacity-0 hover:opacity-100" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-xs font-medium"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {task.title}
                      </div>
                      <div
                        className="flex items-center gap-1.5 text-[10px]"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: PRIORITY_COLOR[task.priority] }}
                        />
                        <span className="tabular-nums">
                          {pk}-{task.number}
                        </span>
                        {task.due_date ? (
                          <span className="tabular-nums">· {task.due_date.slice(0, 10)}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 1-Line Quick Add Footer */}
          <form
            onSubmit={(e) => void handleQuickAdd(e)}
            className="flex shrink-0 items-center gap-1.5 px-2.5 py-2"
            style={{
              borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={t('widget.quickAddPlaceholder')}
              aria-label={t('widget.quickAddPlaceholder')}
              className="fb-input h-8 min-w-0 flex-1 px-2.5 text-xs"
            />
            <Button
              variant="primary"
              size="icon"
              type="submit"
              className="h-8 w-8 shrink-0"
              disabled={adding || !quickTitle.trim() || projects.length === 0}
              aria-label={t('common.add')}
            >
              <Plus size={14} />
            </Button>
          </form>
        </div>
      </div>
    </ThemeProvider>
  );
}

export default WidgetApp;
