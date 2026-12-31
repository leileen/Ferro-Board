import { create } from 'zustand';

import * as api from '@/lib/tauri';
import type { CompanionPrefs, ShortcutStatus } from '@/lib/types';

const BROWSER_STORAGE_KEY = 'ferro-board.companion.v1';

export const DEFAULT_COMPANION_PREFS: CompanionPrefs = {
  enabled: true,
  skin: 'orb',
  persona: 'friendly',
  autoPopOnFocus: true,
  ghostMode: false,
  ghostShortcut: 'Alt+Shift+P',
  sleepMode: false,
  localAiBriefing: false,
  corner: 'br',
  lastPosition: null,
  desktopMode: 'pet',
  timerDisplay: 'remaining',
};

function mergePrefs(raw?: Partial<CompanionPrefs> | null): CompanionPrefs {
  if (!raw) return { ...DEFAULT_COMPANION_PREFS };
  return {
    enabled: raw.enabled ?? DEFAULT_COMPANION_PREFS.enabled,
    skin:
      raw.skin === 'bot' || raw.skin === 'cat' ? raw.skin : 'orb',
    persona:
      raw.persona === 'zen' || raw.persona === 'coach'
        ? raw.persona
        : 'friendly',
    autoPopOnFocus:
      raw.autoPopOnFocus ?? DEFAULT_COMPANION_PREFS.autoPopOnFocus,
    ghostMode: Boolean(raw.ghostMode),
    ghostShortcut:
      typeof raw.ghostShortcut === 'string' && raw.ghostShortcut.trim()
        ? raw.ghostShortcut.trim()
        : DEFAULT_COMPANION_PREFS.ghostShortcut,
    sleepMode: Boolean(raw.sleepMode),
    localAiBriefing: Boolean(raw.localAiBriefing),
    corner:
      raw.corner === 'tl' ||
      raw.corner === 'tr' ||
      raw.corner === 'bl' ||
      raw.corner === 'br'
        ? raw.corner
        : 'br',
    lastPosition:
      Array.isArray(raw.lastPosition) &&
      raw.lastPosition.length === 2 &&
      typeof raw.lastPosition[0] === 'number' &&
      typeof raw.lastPosition[1] === 'number'
        ? [raw.lastPosition[0], raw.lastPosition[1]]
        : null,
    desktopMode:
      raw.desktopMode === 'widget' || raw.desktopMode === 'both'
        ? raw.desktopMode
        : 'pet',
    timerDisplay:
      raw.timerDisplay === 'elapsed' ? 'elapsed' : 'remaining',
  };
}

function readBrowserPrefs(): CompanionPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_COMPANION_PREFS };
  try {
    const raw = window.localStorage.getItem(BROWSER_STORAGE_KEY);
    return raw ? mergePrefs(JSON.parse(raw) as Partial<CompanionPrefs>) : { ...DEFAULT_COMPANION_PREFS };
  } catch {
    return { ...DEFAULT_COMPANION_PREFS };
  }
}

function writeBrowserPrefs(prefs: CompanionPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

interface CompanionStore {
  prefs: CompanionPrefs;
  hydrated: boolean;
  desktopVisible: boolean;
  ghostShortcutStatus: ShortcutStatus | null;

  hydrate: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  updatePrefs: (patch: Partial<CompanionPrefs>) => Promise<void>;
  applyExternalPrefs: (incoming: CompanionPrefs) => void;
  setDesktopVisible: (visible: boolean) => void;
}

export const useCompanionStore = create<CompanionStore>((set, get) => ({
  prefs: { ...DEFAULT_COMPANION_PREFS },
  hydrated: false,
  desktopVisible: false,
  ghostShortcutStatus: null,

  hydrate: async () => {
    if (api.isTauri()) {
      try {
        const [loaded, status] = await Promise.all([
          api.getCompanionPrefs(),
          api.getCompanionStatus(),
        ]);
        set({
          prefs: mergePrefs(loaded),
          desktopVisible: status.visible,
          ghostShortcutStatus: status.ghostShortcutStatus,
          hydrated: true,
        });
      } catch (err) {
        console.error('Failed to hydrate companion prefs:', err);
        set({ hydrated: true });
      }
      return;
    }

    set({
      prefs: readBrowserPrefs(),
      desktopVisible: false,
      ghostShortcutStatus: {
        enabled: true,
        shortcut: 'Alt+Shift+P',
        registered: false,
        error: null,
      },
      hydrated: true,
    });
  },

  refreshStatus: async () => {
    if (!api.isTauri()) return;
    try {
      const status = await api.getCompanionStatus();
      set({
        desktopVisible: status.visible,
        ghostShortcutStatus: status.ghostShortcutStatus,
      });
    } catch {
      // non-fatal
    }
  },

  updatePrefs: async (patch) => {
    const next = mergePrefs({ ...get().prefs, ...patch });
    set({ prefs: next });
    if (api.isTauri()) {
      try {
        const saved = await api.saveCompanionPrefs(next);
        const status = await api.getCompanionStatus();
        set({
          prefs: mergePrefs(saved),
          desktopVisible: status.visible,
          ghostShortcutStatus: status.ghostShortcutStatus,
        });
      } catch (err) {
        console.error('Failed to save companion prefs:', err);
      }
    } else {
      writeBrowserPrefs(next);
    }
  },

  applyExternalPrefs: (incoming) => {
    set({ prefs: mergePrefs(incoming) });
  },

  setDesktopVisible: (visible) => {
    set({ desktopVisible: visible });
  },
}));
