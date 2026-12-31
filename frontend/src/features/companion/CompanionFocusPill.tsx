import { memo, useEffect, useRef, useState } from 'react';

import type { CompanionPersona, CompanionTimerDisplay } from '@/lib/types';

import {
  evaluateFocusMilestone,
  getMilestoneNudge,
  type FocusMilestone,
} from './companionDialogue';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface CompanionFocusPillProps {
  status: 'idle' | 'running' | 'paused' | 'completed';
  phase: 'work' | 'break';
  workMinutes: number;
  breakMinutes: number;
  anchorRemainingSeconds: number;
  anchorElapsedSeconds: number;
  startedAtMs: number | null;
  taskTitle: string | null;
  persona: CompanionPersona;
  locale: 'en' | 'vi';
  timerDisplay: CompanionTimerDisplay;
  onToggleDisplay: () => void;
  onMilestone?: (message: string) => void;
}

export const CompanionFocusPill = memo(function CompanionFocusPill({
  status,
  phase,
  workMinutes,
  breakMinutes,
  anchorRemainingSeconds,
  anchorElapsedSeconds,
  startedAtMs,
  taskTitle,
  persona,
  locale,
  timerDisplay,
  onToggleDisplay,
  onMilestone,
}: CompanionFocusPillProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const firedRef = useRef<Set<FocusMilestone>>(new Set());
  const prevElapsedRef = useRef(anchorElapsedSeconds);

  // Reset milestone dedup when a fresh session starts/resets
  useEffect(() => {
    if (status === 'idle' || (status === 'running' && anchorElapsedSeconds === 0)) {
      firedRef.current.clear();
      prevElapsedRef.current = 0;
    }
  }, [status, phase, anchorElapsedSeconds]);

  // Purely local 1-second tick ONLY while running (zero IPC per second!)
  useEffect(() => {
    if (status !== 'running') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const deltaSec =
    status === 'running' && startedAtMs !== null
      ? Math.max(0, Math.floor((nowMs - startedAtMs) / 1000))
      : 0;

  const remaining =
    status === 'running'
      ? Math.max(0, anchorRemainingSeconds - deltaSec)
      : anchorRemainingSeconds;
  const elapsed =
    phase === 'work' && status === 'running'
      ? anchorElapsedSeconds + deltaSec
      : anchorElapsedSeconds;

  const totalPhaseSec = (phase === 'work' ? workMinutes : breakMinutes) * 60;

  useEffect(() => {
    if (status !== 'running' || phase !== 'work' || !onMilestone) return;
    const hit = evaluateFocusMilestone(
      prevElapsedRef.current,
      elapsed,
      totalPhaseSec,
      firedRef.current,
    );
    prevElapsedRef.current = elapsed;
    if (hit) {
      onMilestone(getMilestoneNudge(hit, persona, locale, taskTitle));
    }
  }, [elapsed, status, phase, totalPhaseSec, persona, locale, taskTitle, onMilestone]);

  const displayText =
    timerDisplay === 'elapsed' ? formatClock(elapsed) : formatClock(remaining);

  return (
    <button
      type="button"
      onClick={onToggleDisplay}
      title={
        timerDisplay === 'elapsed'
          ? locale === 'vi'
            ? 'Bấm để xem thời gian còn lại'
            : 'Click to show remaining time'
          : locale === 'vi'
            ? 'Bấm để xem thời gian đã chạy'
            : 'Click to show elapsed time'
      }
      className="fc-glass-surface flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold tabular-nums transition-transform hover:scale-105 active:scale-95"
      style={{
        color: 'var(--fb-on-surface)',
      }}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full"
        style={{
          background:
            status === 'running'
              ? phase === 'break'
                ? '#10b981'
                : 'var(--fb-primary)'
              : status === 'paused'
                ? '#f59e0b'
                : 'var(--fb-outline)',
        }}
      />
      <span>{displayText}</span>
    </button>
  );
});
