import { create } from 'zustand';

import type { SplitPaneView } from '@/lib/types';

export const SPLIT_VIEW_MIN_VIEWPORT = 1000;
export const SPLIT_VIEW_MIN_PANE_PX = 420;
export const SPLIT_VIEW_MIN_RATIO = 0.3;
export const SPLIT_VIEW_MAX_RATIO = 0.7;

const STORAGE_KEY = 'ferro-board.split-view';

interface PersistedSplitPrefs {
  enabled: boolean;
  ratio: number;
  rightView: SplitPaneView;
}

const DEFAULT_PREFS: PersistedSplitPrefs = {
  enabled: false,
  ratio: 0.52,
  rightView: 'time-block',
};

export function canUseSplitView(viewportWidth: number): boolean {
  return viewportWidth >= SPLIT_VIEW_MIN_VIEWPORT;
}

export function clampSplitRatio(
  ratio: number,
  containerWidth?: number,
  minPanePx: number = SPLIT_VIEW_MIN_PANE_PX,
): number {
  let min = SPLIT_VIEW_MIN_RATIO;
  let max = SPLIT_VIEW_MAX_RATIO;
  if (containerWidth && containerWidth > 0) {
    const dynamicMin = minPanePx / containerWidth;
    min = Math.max(SPLIT_VIEW_MIN_RATIO, Math.min(0.49, dynamicMin));
    max = Math.min(SPLIT_VIEW_MAX_RATIO, Math.max(0.51, 1 - dynamicMin));
  }
  return Number(Math.max(min, Math.min(max, ratio)).toFixed(4));
}

function loadPrefs(): PersistedSplitPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PersistedSplitPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      ratio: clampSplitRatio(typeof parsed.ratio === 'number' ? parsed.ratio : DEFAULT_PREFS.ratio),
      rightView: parsed.rightView ?? DEFAULT_PREFS.rightView,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function persistPrefs(prefs: PersistedSplitPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

interface SplitViewStore extends PersistedSplitPrefs {
  activePane: 'left' | 'right';
  isResizing: boolean;
  setEnabled: (enabled: boolean) => void;
  toggle: () => void;
  setRatio: (ratio: number, containerWidth?: number) => void;
  setRightView: (view: SplitPaneView) => void;
  setActivePane: (pane: 'left' | 'right') => void;
  setIsResizing: (resizing: boolean) => void;
}

export const useSplitViewStore = create<SplitViewStore>((set, get) => {
  const initial = loadPrefs();
  return {
    ...initial,
    activePane: 'left',
    isResizing: false,

    setEnabled: (enabled) => {
      const next = { enabled, ratio: get().ratio, rightView: get().rightView };
      persistPrefs(next);
      set({ enabled, activePane: enabled ? get().activePane : 'left' });
    },

    toggle: () => {
      const enabled = !get().enabled;
      const next = { enabled, ratio: get().ratio, rightView: get().rightView };
      persistPrefs(next);
      set({ enabled, activePane: enabled ? get().activePane : 'left' });
    },

    setRatio: (ratio, containerWidth) => {
      const clamped = clampSplitRatio(ratio, containerWidth);
      const next = { enabled: get().enabled, ratio: clamped, rightView: get().rightView };
      persistPrefs(next);
      set({ ratio: clamped });
    },

    setRightView: (rightView) => {
      const next = { enabled: get().enabled, ratio: get().ratio, rightView };
      persistPrefs(next);
      set({ rightView });
    },

    setActivePane: (activePane) => {
      if (get().activePane !== activePane) set({ activePane });
    },

    setIsResizing: (isResizing) => {
      if (get().isResizing !== isResizing) set({ isResizing });
    },
  };
});
