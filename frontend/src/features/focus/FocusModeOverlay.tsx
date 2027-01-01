import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { Badge, Button, RollingNumber } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatDuration } from '@/lib/format';
import * as api from '@/lib/tauri';
import type { TaskItem } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { playSoftChime } from './chime';
import { AMBIENT_SCENES, sharedSoundscape } from './soundscape';
import { useSettingsStore } from '@/stores/useSettingsStore';

const RING_RADIUS = 108;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function FocusModeOverlay() {
  const t = useT();
  const { designSystem, resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const tasks = useWorkspaceStore((s) => s.tasks);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const logTime = useWorkspaceStore((s) => s.logTime);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const taskId = useFocusStore((s) => s.taskId);
  const phase = useFocusStore((s) => s.phase);
  const status = useFocusStore((s) => s.status);
  const workMinutes = useFocusStore((s) => s.workMinutes);
  const breakMinutes = useFocusStore((s) => s.breakMinutes);
  const remainingSeconds = useFocusStore((s) => s.remainingSeconds);
  const elapsedWorkSeconds = useFocusStore((s) => s.elapsedWorkSeconds);
  const soundEnabled = useFocusStore((s) => s.soundEnabled);
  const completedSessions = useFocusStore((s) => s.completedSessions);
  const lastLoggedSeconds = useFocusStore((s) => s.lastLoggedSeconds);

  const setTaskId = useFocusStore((s) => s.setTaskId);
  const setPreset = useFocusStore((s) => s.setPreset);
  const start = useFocusStore((s) => s.start);
  const pause = useFocusStore((s) => s.pause);
  const resume = useFocusStore((s) => s.resume);
  const reset = useFocusStore((s) => s.reset);
  const skipBreak = useFocusStore((s) => s.skipBreak);
  const markFinishedEarly = useFocusStore((s) => s.markFinishedEarly);
  const recordLogged = useFocusStore((s) => s.recordLogged);
  const toggleSound = useFocusStore((s) => s.toggleSound);
  const deepWork = useSettingsStore((s) => s.deepWork);
  const setDeepWorkSettings = useSettingsStore((s) => s.setDeepWorkSettings);
  const ambientScene = deepWork?.ambientScene ?? 'off';
  const ambientVolume = deepWork?.ambientVolume ?? 40;

  const [subtasks, setSubtasks] = useState<TaskItem[]>([]);
  const [customMode, setCustomMode] = useState(false);
  const [workDraft, setWorkDraft] = useState(String(workMinutes));
  const [breakDraft, setBreakDraft] = useState(String(breakMinutes));

  const isOpen = activeOverlay?.kind === 'focus-mode';

  useEffect(() => {
    if (!soundEnabled || ambientScene === 'off') {
      sharedSoundscape.fadeOutAndSuspend(300);
      return;
    }
    if (status === 'running' && phase === 'work') {
      sharedSoundscape.play(ambientScene, ambientVolume);
    } else if (status === 'paused' || phase === 'break') {
      sharedSoundscape.fadeOutAndSuspend(500);
    } else if (!isOpen) {
      sharedSoundscape.stop(false);
    }
  }, [soundEnabled, ambientScene, ambientVolume, status, phase, isOpen]);

  // Seed active task when opened from TaskDetailPanel or keyboard shortcut
  useEffect(() => {
    if (!isOpen) return;
    if (activeOverlay.kind === 'focus-mode' && activeOverlay.taskId) {
      setTaskId(activeOverlay.taskId);
    }
    setWorkDraft(String(workMinutes));
    setBreakDraft(String(breakMinutes));
  }, [isOpen, activeOverlay, setTaskId, workMinutes, breakMinutes]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeOverlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, closeOverlay]);

  useEffect(() => {
    if (!isOpen || !taskId) {
      setSubtasks([]);
      return;
    }
    let alive = true;
    void api
      .listSubtasks(taskId)
      .then((list) => {
        if (alive) setSubtasks(list);
      })
      .catch(() => {
        if (alive) setSubtasks([]);
      });
    return () => {
      alive = false;
    };
  }, [isOpen, taskId]);

  if (!isOpen) return null;

  const isGlass = designSystem === 'liquid-glass';
  const activeTask = taskId
    ? tasks.find((item) => item.id === taskId) ??
      allTasks.find((item) => item.id === taskId) ??
      null
    : null;
  const activeProject = activeTask
    ? projects.find((p) => p.id === activeTask.project_id)
    : projects.find((p) => p.id === activeProjectId);
  const totalPhaseSeconds =
    (phase === 'work' ? workMinutes : breakMinutes) * 60;
  const progress =
    totalPhaseSeconds > 0
      ? Math.min(1, Math.max(0, 1 - remainingSeconds / totalPhaseSeconds))
      : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

  const handleFinishEarly = async () => {
    const event = markFinishedEarly();
    if (soundEnabled) playSoftChime();
    if (event.taskId && event.elapsedWorkSeconds > 0) {
      await logTime(
        event.taskId,
        Math.max(60, event.elapsedWorkSeconds),
        'Pomodoro Focus Session',
      );
      recordLogged(event.taskId, Math.max(60, event.elapsedWorkSeconds));
    }
    void api.sendDesktopNotification(
      t('focus.notificationWorkDoneTitle'),
      t('focus.notificationWorkDoneBody'),
    );
  };

  const handleToggleSubtask = async (sub: TaskItem) => {
    const nextStatus = sub.status === 'done' ? 'todo' : 'done';
    const updated = await api.setTaskStatus(sub.id, nextStatus);
    setSubtasks((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    await refreshActiveProject();
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Number.parseInt(workDraft, 10);
    const b = Number.parseInt(breakDraft, 10);
    if (Number.isFinite(w) && Number.isFinite(b) && w >= 1 && b >= 1) {
      setPreset(w, b);
    }
  };

  const formatClock = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('focus.title')}
      className="fixed inset-0 flex items-center justify-center overflow-y-auto p-3 sm:p-6"
      style={{
        zIndex: 'var(--fb-z-dialog)',
        background: isGlass
          ? 'rgba(12, 16, 28, 0.28)'
          : 'var(--m3-surface-container-low)',
        WebkitBackdropFilter: isGlass ? 'blur(26px) saturate(150%)' : undefined,
        backdropFilter: isGlass ? 'blur(26px) saturate(150%)' : undefined,
      }}
    >
      {/* Top right controls */}
      <div className="fixed right-3 top-3 z-20 flex items-center gap-2 sm:right-6 sm:top-6">
        <Button
          variant={isGlass ? 'secondary' : 'tonal'}
          size="sm"
          onClick={toggleSound}
          aria-pressed={soundEnabled}
        >
          {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          {soundEnabled ? t('focus.soundOn') : t('focus.soundOff')}
        </Button>
        <Button
          variant={isGlass ? 'secondary' : 'ghost'}
          size="icon"
          onClick={closeOverlay}
          aria-label={t('common.close')}
        >
          <X size={18} />
        </Button>
      </div>

      {/* Main island */}
      <div
        className={`relative my-auto flex max-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col items-center gap-4 overflow-y-auto px-5 py-5 sm:gap-5 sm:px-8 sm:py-7 ${
          isGlass ? 'fb-focus-island-glass' : 'fb-focus-island-m3'
        }`}
      >
        {/* Phase pill & sessions counter */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge variant={phase === 'work' ? 'accent' : 'success'} dot>
            {phase === 'work' ? t('focus.workPhase') : t('focus.breakPhase')}
          </Badge>
          {completedSessions > 0 ? (
            <Badge variant="outline" className="tabular-nums gap-1">
              <RollingNumber value={completedSessions} />
              <span>/ {t('focus.sessions', { count: completedSessions }).replace(String(completedSessions), '').trim()}</span>
            </Badge>
          ) : null}
        </div>

        {/* Preset pills */}
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <Button
            variant={
              !customMode && workMinutes === 25 && breakMinutes === 5
                ? 'primary'
                : 'secondary'
            }
            size="sm"
            disabled={status === 'running'}
            onClick={() => {
              setCustomMode(false);
              setPreset(25, 5);
            }}
          >
            {t('focus.preset25')}
          </Button>
          <Button
            variant={
              !customMode && workMinutes === 50 && breakMinutes === 10
                ? 'primary'
                : 'secondary'
            }
            size="sm"
            disabled={status === 'running'}
            onClick={() => {
              setCustomMode(false);
              setPreset(50, 10);
            }}
          >
            {t('focus.preset50')}
          </Button>
          <Button
            variant={customMode ? 'primary' : 'secondary'}
            size="sm"
            disabled={status === 'running'}
            onClick={() => {
              setCustomMode((v) => !v);
              setWorkDraft(String(workMinutes));
              setBreakDraft(String(breakMinutes));
            }}
          >
            {t('focus.custom')}
          </Button>
        </div>

        {customMode && status !== 'running' ? (
          <form
            onSubmit={handleApplyCustom}
            className="flex flex-wrap items-end justify-center gap-2.5"
          >
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('focus.workMinutes')}
              <input
                type="number"
                min={1}
                max={180}
                value={workDraft}
                onChange={(e) => setWorkDraft(e.target.value)}
                className="fb-input h-8 w-20 px-2.5 text-center text-xs tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('focus.breakMinutes')}
              <input
                type="number"
                min={1}
                max={60}
                value={breakDraft}
                onChange={(e) => setBreakDraft(e.target.value)}
                className="fb-input h-8 w-20 px-2.5 text-center text-xs tabular-nums"
              />
            </label>
            <Button variant="tonal" size="sm" type="submit">
              {t('common.save')}
            </Button>
          </form>
        ) : null}

        {/* Clock Ring (M3 thick tonal ring / Liquid Glass luminous ring) */}
        <div className="relative flex h-64 w-64 items-center justify-center">
          <svg
            viewBox="0 0 248 248"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="124"
              cy="124"
              r={RING_RADIUS}
              fill="none"
              stroke={
                isGlass
                  ? isDark
                    ? 'rgba(255, 255, 255, 0.2)'
                    : 'rgba(255, 255, 255, 0.44)'
                  : 'var(--fb-surface-container-highest)'
              }
              strokeWidth={isGlass ? 6 : 14}
            />
            <circle
              cx="124"
              cy="124"
              r={RING_RADIUS}
              fill="none"
              stroke={
                phase === 'work' ? 'var(--fb-primary)' : 'var(--fb-success)'
              }
              strokeWidth={isGlass ? 7 : 14}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              style={{
                transition: 'stroke-dashoffset 600ms linear, stroke 240ms ease',
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span
              className="tabular-nums text-6xl tracking-tight"
              style={{
                color: 'var(--fb-on-surface)',
                fontWeight: isGlass ? 600 : 800,
              }}
            >
              {formatClock(remainingSeconds)}
            </span>
            {elapsedWorkSeconds > 0 && phase === 'work' ? (
              <span
                className="tabular-nums text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {formatDuration(elapsedWorkSeconds)}
              </span>
            ) : null}
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {status === 'idle' || status === 'completed' ? (
            <Button
              variant="primary"
              size="lg"
              onClick={() => start(taskId)}
            >
              <Play size={16} />
              {phase === 'break' && status === 'completed'
                ? t('focus.breakPhase')
                : t('focus.start')}
            </Button>
          ) : status === 'running' ? (
            <Button variant="primary" size="lg" onClick={pause}>
              <Pause size={16} />
              {t('focus.pause')}
            </Button>
          ) : (
            <Button variant="primary" size="lg" onClick={resume}>
              <Play size={16} />
              {t('focus.resume')}
            </Button>
          )}

          {phase === 'work' && (status === 'running' || status === 'paused') ? (
            <Button
              variant="tonal"
              size="md"
              onClick={() => void handleFinishEarly()}
            >
              <CheckCircle2 size={15} />
              {t('focus.finishAndLog')}
            </Button>
          ) : null}

          {phase === 'break' ? (
            <Button variant="tonal" size="md" onClick={skipBreak}>
              <FastForward size={15} />
              {t('focus.skipBreak')}
            </Button>
          ) : null}

          <Button variant="ghost" size="icon" onClick={reset} aria-label={t('focus.reset')}>
            <RotateCcw size={16} />
          </Button>
        </div>

        {lastLoggedSeconds !== null ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium"
            style={{
              background: 'var(--fb-success-container)',
              color: 'var(--fb-on-success-container)',
            }}
          >
            <CheckCircle2 size={14} />
            <span>
              {t('focus.loggedNotice', {
                duration: formatDuration(lastLoggedSeconds),
              })}
            </span>
          </div>
        ) : null}

        {/* Active Task & Selector */}
        <div
          className="flex w-full flex-col gap-3 p-4"
          style={{
            background: isGlass
              ? isDark
                ? 'rgba(255, 255, 255, 0.1)'
                : 'rgba(255, 255, 255, 0.3)'
              : 'var(--fb-surface-container)',
            borderRadius: 'var(--fb-radius-card)',
            border: isGlass
              ? isDark
                ? '1px solid rgba(255, 255, 255, 0.18)'
                : '1px solid rgba(255, 255, 255, 0.48)'
              : 'none',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Timer size={15} style={{ color: 'var(--fb-primary)' }} />
              <span
                className="truncate text-sm font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {activeTask
                  ? `${activeProject?.key ?? 'TASK'}-${activeTask.number} · ${activeTask.title}`
                  : t('focus.noTaskSelected')}
              </span>
            </div>
            <select
              aria-label={t('focus.selectTask')}
              value={taskId ?? ''}
              onChange={(e) => setTaskId(e.target.value || null)}
              className="fb-input h-8 max-w-[14rem] px-2.5 text-xs"
            >
              <option value="">{t('focus.noTaskSelected')}</option>
              {tasks
                .filter((item) => !item.archived_at)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {activeProject?.key ?? 'TASK'}-{item.number} · {item.title}
                  </option>
                ))}
            </select>
          </div>

          {activeTask ? (
            <div className="flex flex-col gap-1.5">
              <span
                className="text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('focus.subtasks')} ({subtasks.filter((s) => s.status === 'done').length}/{subtasks.length})
              </span>
              {subtasks.length === 0 ? (
                <p
                  className="m-0 text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('focus.noSubtasks')}
                </p>
              ) : (
                <ul className="m-0 flex max-h-32 list-none flex-col gap-1 overflow-y-auto p-0">
                  {subtasks.map((sub) => (
                    <li
                      key={sub.id}
                      className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs"
                      style={{
                        background: isGlass
                          ? 'rgba(255, 255, 255, 0.1)'
                          : 'var(--fb-surface-container-highest)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={sub.status === 'done'}
                        onChange={() => void handleToggleSubtask(sub)}
                        className="h-4 w-4 cursor-pointer"
                        style={{ accentColor: 'var(--fb-primary)' }}
                      />
                      <span
                        className="truncate"
                        style={{
                          color: 'var(--fb-on-surface)',
                          textDecoration:
                            sub.status === 'done' ? 'line-through' : 'none',
                          opacity: sub.status === 'done' ? 0.65 : 1,
                        }}
                      >
                        {sub.title}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          <div
            data-tour-id="focus.soundscape"
            className="mt-2 flex flex-col gap-2 rounded-xl p-2.5"
            style={{
              background: isGlass
                ? 'rgba(255, 255, 255, 0.1)'
                : 'var(--fb-surface-container-highest)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--fb-on-surface-variant)' }}>
                Ambient Soundscape (Web Audio)
              </span>
              <div className="flex flex-wrap gap-1">
                {AMBIENT_SCENES.map((scene) => (
                  <button
                    key={scene}
                    type="button"
                    onClick={() => {
                      setDeepWorkSettings({ ambientScene: scene });
                      if (scene === 'off') sharedSoundscape.stop(true);
                      else sharedSoundscape.play(scene, ambientVolume);
                    }}
                    className="cursor-pointer rounded-full border-0 px-2 py-0.5 text-[10px] font-medium uppercase"
                    style={{
                      background: ambientScene === scene ? 'var(--fb-primary)' : 'transparent',
                      color: ambientScene === scene ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
                    }}
                  >
                    {scene}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              <span>Vol</span>
              <input
                type="range"
                min={0}
                max={100}
                value={ambientVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDeepWorkSettings({ ambientVolume: v });
                  sharedSoundscape.setVolume(v);
                }}
                className="flex-1"
              />
              <span className="tabular-nums w-8 text-right">{ambientVolume}%</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
