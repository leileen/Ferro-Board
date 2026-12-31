import { memo } from 'react';
import {
  FastForward,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from 'lucide-react';

import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { Project, TaskItem } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';

const RING_RADIUS = 44;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface HomePomodoroCardProps {
  allTasks: TaskItem[];
  projectMap: Map<string, Project>;
  suggestedTaskId: string | null;
  onOpenTask: (task: TaskItem) => void;
}

/**
 * Isolated Pomodoro widget wrapped in React.memo.
 * Only this subtree subscribes to `remainingSeconds` so the 1s timer tick
 * NEVER re-renders HomeView or the left-column Action Stream.
 */
export const HomePomodoroCard = memo(function HomePomodoroCard({
  allTasks,
  projectMap,
  suggestedTaskId,
  onOpenTask,
}: HomePomodoroCardProps) {
  const t = useT();
  const specular = useSpecularHighlight<HTMLElement>();
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const taskId = useFocusStore((s) => s.taskId);
  const phase = useFocusStore((s) => s.phase);
  const status = useFocusStore((s) => s.status);
  const workMinutes = useFocusStore((s) => s.workMinutes);
  const breakMinutes = useFocusStore((s) => s.breakMinutes);
  const remainingSeconds = useFocusStore((s) => s.remainingSeconds);
  const completedSessions = useFocusStore((s) => s.completedSessions);

  const setPreset = useFocusStore((s) => s.setPreset);
  const start = useFocusStore((s) => s.start);
  const pause = useFocusStore((s) => s.pause);
  const resume = useFocusStore((s) => s.resume);
  const reset = useFocusStore((s) => s.reset);
  const skipBreak = useFocusStore((s) => s.skipBreak);

  const activeTask = taskId
    ? allTasks.find((item) => item.id === taskId) ?? null
    : null;
  const activeProject = activeTask
    ? projectMap.get(activeTask.project_id)
    : undefined;

  const totalPhaseSeconds =
    (phase === 'work' ? workMinutes : breakMinutes) * 60;
  const progress =
    totalPhaseSeconds > 0
      ? Math.min(1, Math.max(0, 1 - remainingSeconds / totalPhaseSeconds))
      : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const clockText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <section
      aria-label={t('home.timerTitle')}
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      className="bento-card flex flex-col gap-3 p-3.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Timer size={14} style={{ color: 'var(--fb-primary)' }} />
          <h2
            className="fb-section-heading m-0 text-xs"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('home.timerTitle')}
          </h2>
          <Badge
            variant={phase === 'work' ? 'accent' : 'success'}
            dot
            className="px-2 py-0 text-[10px]"
          >
            {phase === 'work' ? t('focus.workPhase') : t('focus.breakPhase')}
          </Badge>
        </div>

        <div className="flex items-center gap-1">
          {completedSessions > 0 ? (
            <Badge variant="outline" className="tabular-nums px-1.5 py-0 text-[10px]">
              {t('home.timerCompletedSessions', { count: completedSessions })}
            </Badge>
          ) : null}
          <Tooltip content={t('home.timerOpenFullscreen')}>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              aria-label={t('home.timerOpenFullscreen')}
              onClick={() => openOverlay({ kind: 'focus-mode', taskId: taskId ?? undefined })}
            >
              <Maximize2 size={12} />
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Ring + clock */}
      <div className="flex items-center gap-3.5">
        <div className="relative flex h-[104px] w-[104px] shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 104 104"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="52"
              cy="52"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--fb-surface-container-highest)"
              strokeWidth={6.5}
            />
            <circle
              cx="52"
              cy="52"
              r={RING_RADIUS}
              fill="none"
              stroke={
                phase === 'work' ? 'var(--fb-primary)' : 'var(--fb-success)'
              }
              strokeWidth={6.5}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              style={{
                transition: 'stroke-dashoffset 600ms linear, stroke 220ms ease',
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="tabular-nums text-[22px] font-bold leading-none tracking-tight"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {clockText}
            </span>
            <span
              className="mt-1 text-[9.5px]"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {status === 'running'
                ? phase === 'work'
                  ? t('home.focusingBtn')
                  : t('focus.breakPhase')
                : status === 'paused'
                  ? t('focus.pause')
                  : t('home.timerIdle')}
            </span>
          </div>
        </div>

        {/* Right info column: Active task + presets */}
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {activeTask ? (
            <button
              type="button"
              onClick={() => onOpenTask(activeTask)}
              className="flex min-w-0 cursor-pointer flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-left"
            >
              {activeProject ? (
                <span
                  className="tabular-nums text-[10px] font-semibold"
                  style={{ color: 'var(--fb-primary)' }}
                >
                  {activeProject.key}-{activeTask.number}
                </span>
              ) : null}
              <span
                className="line-clamp-2 text-xs font-semibold leading-snug"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {activeTask.title}
              </span>
            </button>
          ) : (
            <p
              className="m-0 text-xs leading-snug"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('home.timerSelectTask')}
            </p>
          )}

          {/* Presets */}
          <div className="flex items-center gap-1.5">
            {(
              [
                { w: 25, b: 5, label: '25/5' },
                { w: 50, b: 10, label: '50/10' },
              ] as const
            ).map((preset) => {
              const active =
                workMinutes === preset.w && breakMinutes === preset.b;
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={status === 'running'}
                  onClick={() => setPreset(preset.w, preset.b)}
                  className="fb-btn tabular-nums h-6 cursor-pointer border-0 px-2.5 text-[10.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                  style={{
                    borderRadius: 'var(--fb-radius-pill)',
                    background: active
                      ? 'var(--fb-primary-container)'
                      : 'var(--fb-state-hover)',
                    color: active
                      ? 'var(--fb-on-primary-container)'
                      : 'var(--fb-on-surface-variant)',
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2">
        {status === 'idle' || status === 'completed' ? (
          <Button
            variant="primary"
            size="sm"
            className="h-8 flex-1"
            onClick={() => start(taskId ?? suggestedTaskId)}
          >
            <Play size={13} fill="currentColor" />
            <span>
              {phase === 'break' && status === 'completed'
                ? t('focus.breakPhase')
                : t('focus.start')}
            </span>
          </Button>
        ) : status === 'running' ? (
          <Button
            variant="primary"
            size="sm"
            className="h-8 flex-1"
            onClick={pause}
          >
            <Pause size={13} />
            <span>{t('focus.pause')}</span>
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            className="h-8 flex-1"
            onClick={resume}
          >
            <Play size={13} fill="currentColor" />
            <span>{t('focus.resume')}</span>
          </Button>
        )}

        {phase === 'break' ? (
          <Tooltip content={t('focus.skipBreak')}>
            <Button
              variant="tonal"
              size="icon"
              className="h-8 w-8 shrink-0"
              aria-label={t('focus.skipBreak')}
              onClick={skipBreak}
            >
              <FastForward size={13} />
            </Button>
          </Tooltip>
        ) : null}

        <Tooltip content={t('focus.reset')}>
          <Button
            variant="secondary"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={t('focus.reset')}
            onClick={reset}
          >
            <RotateCcw size={13} />
          </Button>
        </Tooltip>
      </div>
    </section>
  );
});
