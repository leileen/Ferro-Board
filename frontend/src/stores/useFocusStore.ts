import { create } from 'zustand';

export type FocusPhase = 'work' | 'break';
export type FocusStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface FocusCompletionEvent {
  phase: FocusPhase;
  taskId: string | null;
  elapsedWorkSeconds: number;
}

interface FocusStore {
  taskId: string | null;
  phase: FocusPhase;
  status: FocusStatus;
  workMinutes: number;
  breakMinutes: number;
  remainingSeconds: number;
  elapsedWorkSeconds: number;
  startedAtMs: number | null;
  lastSyncReason: string;
  soundEnabled: boolean;
  completedSessions: number;
  lastLoggedSeconds: number | null;
  lastLoggedTaskId: string | null;

  setTaskId: (taskId: string | null) => void;
  setPreset: (workMinutes: number, breakMinutes: number) => void;
  start: (taskId?: string | null) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  addMinutes: (deltaMinutes: number) => void;
  skipBreak: () => void;
  tick: () => FocusCompletionEvent | null;
  markFinishedEarly: () => FocusCompletionEvent;
  completePhase: () => void;
  recordLogged: (taskId: string, seconds: number) => void;
  clearLastLogged: () => void;
  toggleSound: () => void;
}

const clampMinutes = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(val)));

export const useFocusStore = create<FocusStore>((set, get) => ({
  taskId: null,
  phase: 'work',
  status: 'idle',
  workMinutes: 25,
  breakMinutes: 5,
  remainingSeconds: 25 * 60,
  elapsedWorkSeconds: 0,
  startedAtMs: null,
  lastSyncReason: 'sync',
  soundEnabled: true,
  completedSessions: 0,
  lastLoggedSeconds: null,
  lastLoggedTaskId: null,

  setTaskId: (taskId) => set({ taskId }),

  setPreset: (workMinutes, breakMinutes) => {
    const w = clampMinutes(workMinutes, 1, 180);
    const b = clampMinutes(breakMinutes, 1, 60);
    set((state) => ({
      workMinutes: w,
      breakMinutes: b,
      remainingSeconds:
        state.status === 'idle'
          ? (state.phase === 'work' ? w : b) * 60
          : state.remainingSeconds,
      elapsedWorkSeconds: state.status === 'idle' ? 0 : state.elapsedWorkSeconds,
    }));
  },

  start: (taskId) =>
    set((state) => ({
      taskId: taskId !== undefined ? taskId : state.taskId,
      phase: state.phase === 'break' && state.status === 'completed' ? 'break' : 'work',
      status: 'running',
      remainingSeconds:
        state.status === 'idle' || state.status === 'completed'
          ? (state.phase === 'break' && state.status === 'completed'
              ? state.breakMinutes
              : state.workMinutes) * 60
          : state.remainingSeconds,
      elapsedWorkSeconds:
        state.status === 'idle' || state.status === 'completed'
          ? 0
          : state.elapsedWorkSeconds,
      startedAtMs: Date.now(),
      lastSyncReason: 'start',
      lastLoggedSeconds: null,
    })),

  pause: () =>
    set((state) =>
      state.status === 'running'
        ? { status: 'paused', startedAtMs: null, lastSyncReason: 'pause' }
        : state,
    ),

  resume: () =>
    set((state) =>
      state.status === 'paused'
        ? { status: 'running', startedAtMs: Date.now(), lastSyncReason: 'resume' }
        : state,
    ),

  reset: () =>
    set((state) => ({
      phase: 'work',
      status: 'idle',
      remainingSeconds: state.workMinutes * 60,
      elapsedWorkSeconds: 0,
      startedAtMs: null,
      lastSyncReason: 'reset',
    })),

  addMinutes: (deltaMinutes) =>
    set((state) => {
      const deltaSec = Math.round(deltaMinutes) * 60;
      const nextRemaining = Math.max(60, state.remainingSeconds + deltaSec);
      const nextWork =
        state.phase === 'work'
          ? clampMinutes(state.workMinutes + Math.round(deltaMinutes), 1, 180)
          : state.workMinutes;
      const nextBreak =
        state.phase === 'break'
          ? clampMinutes(state.breakMinutes + Math.round(deltaMinutes), 1, 60)
          : state.breakMinutes;
      return {
        remainingSeconds: nextRemaining,
        workMinutes: nextWork,
        breakMinutes: nextBreak,
        startedAtMs: state.status === 'running' ? Date.now() : state.startedAtMs,
        lastSyncReason: 'plus5',
      };
    }),

  skipBreak: () =>
    set((state) => ({
      phase: 'work',
      status: 'idle',
      remainingSeconds: state.workMinutes * 60,
      elapsedWorkSeconds: 0,
      startedAtMs: null,
      lastSyncReason: 'reset',
    })),

  tick: () => {
    const state = get();
    if (state.status !== 'running') return null;

    const nextRemaining = Math.max(0, state.remainingSeconds - 1);
    const nextElapsed =
      state.phase === 'work'
        ? state.elapsedWorkSeconds + 1
        : state.elapsedWorkSeconds;

    if (nextRemaining > 0) {
      set({
        remainingSeconds: nextRemaining,
        elapsedWorkSeconds: nextElapsed,
      });
      return null;
    }

    const event: FocusCompletionEvent = {
      phase: state.phase,
      taskId: state.taskId,
      elapsedWorkSeconds:
        state.phase === 'work'
          ? Math.max(nextElapsed, state.workMinutes * 60)
          : 0,
    };

    if (state.phase === 'work') {
      set({
        phase: 'break',
        status: 'completed',
        remainingSeconds: state.breakMinutes * 60,
        elapsedWorkSeconds: 0,
        startedAtMs: null,
        lastSyncReason: 'done',
        completedSessions: state.completedSessions + 1,
      });
    } else {
      set({
        phase: 'work',
        status: 'idle',
        remainingSeconds: state.workMinutes * 60,
        elapsedWorkSeconds: 0,
        startedAtMs: null,
        lastSyncReason: 'break_done',
      });
    }
    return event;
  },

  markFinishedEarly: () => {
    const state = get();
    const event: FocusCompletionEvent = {
      phase: 'work',
      taskId: state.taskId,
      elapsedWorkSeconds:
        state.elapsedWorkSeconds > 0
          ? state.elapsedWorkSeconds
          : state.workMinutes * 60,
    };
    set({
      phase: 'break',
      status: 'idle',
      remainingSeconds: state.breakMinutes * 60,
      elapsedWorkSeconds: 0,
      startedAtMs: null,
      lastSyncReason: 'done',
      completedSessions: state.completedSessions + 1,
    });
    return event;
  },

  completePhase: () => {
    const state = get();
    if (state.phase === 'work') {
      set({
        phase: 'break',
        status: 'idle',
        remainingSeconds: state.breakMinutes * 60,
        elapsedWorkSeconds: 0,
      });
    } else {
      set({
        phase: 'work',
        status: 'idle',
        remainingSeconds: state.workMinutes * 60,
        elapsedWorkSeconds: 0,
      });
    }
  },

  recordLogged: (taskId, seconds) =>
    set({ lastLoggedTaskId: taskId, lastLoggedSeconds: seconds }),

  clearLastLogged: () =>
    set({ lastLoggedTaskId: null, lastLoggedSeconds: null }),

  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
}));
