import { useMemo } from 'react';
import { create } from 'zustand';

import type { BoardPrefs } from '@/lib/types';

const STORAGE_KEY = 'ferro-board.board-prefs';

export const DEFAULT_BOARD_PREFS: BoardPrefs = {
  layout: 'kanban',
  swimlane: 'none',
  density: 'comfortable',
  showTaskId: true,
  showPriority: true,
  showDueDate: true,
  showLabels: true,
  showModule: true,
  showBacklogColumn: true,
  liveMarkdownPreview: true,
};

interface StoredPrefs {
  defaults: BoardPrefs;
  perProject: Record<string, Partial<BoardPrefs>>;
}

function loadPrefs(): StoredPrefs {
  if (typeof window === 'undefined') {
    return { defaults: DEFAULT_BOARD_PREFS, perProject: {} };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { defaults: DEFAULT_BOARD_PREFS, perProject: {} };
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    return {
      defaults: { ...DEFAULT_BOARD_PREFS, ...parsed.defaults },
      perProject: parsed.perProject ?? {},
    };
  } catch {
    return { defaults: DEFAULT_BOARD_PREFS, perProject: {} };
  }
}

function persistPrefs(state: StoredPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

interface BoardPrefsStore extends StoredPrefs {
  getForProject: (projectId: string | null) => BoardPrefs;
  updateDefault: (patch: Partial<BoardPrefs>) => void;
  updateForProject: (projectId: string, patch: Partial<BoardPrefs>) => void;
  resetProjectPrefs: (projectId: string) => void;
}

export const useBoardPrefsStore = create<BoardPrefsStore>((set, get) => {
  const initial = loadPrefs();
  return {
    ...initial,
    getForProject: (projectId) => {
      const { defaults, perProject } = get();
      if (!projectId) return defaults;
      return { ...defaults, ...perProject[projectId] };
    },
    updateDefault: (patch) =>
      set((state) => {
        const next = {
          defaults: { ...state.defaults, ...patch },
          perProject: state.perProject,
        };
        persistPrefs(next);
        return next;
      }),
    updateForProject: (projectId, patch) =>
      set((state) => {
        const next = {
          defaults: state.defaults,
          perProject: {
            ...state.perProject,
            [projectId]: {
              ...state.perProject[projectId],
              ...patch,
            },
          },
        };
        persistPrefs(next);
        return next;
      }),
    resetProjectPrefs: (projectId) =>
      set((state) => {
        const copy = { ...state.perProject };
        delete copy[projectId];
        const next = { defaults: state.defaults, perProject: copy };
        persistPrefs(next);
        return next;
      }),
  };
});

/**
 * Stable React hook for Zustand v5 + React 19: selects stable slices (`defaults` and `perProject[id]`)
 * and merges them in `useMemo` to prevent infinite re-render loops.
 */
export function useProjectBoardPrefs(projectId: string | null): BoardPrefs {
  const defaults = useBoardPrefsStore((s) => s.defaults);
  const override = useBoardPrefsStore((s) =>
    projectId ? s.perProject[projectId] : undefined,
  );
  return useMemo(
    () => (override ? { ...defaults, ...override } : defaults),
    [defaults, override],
  );
}
