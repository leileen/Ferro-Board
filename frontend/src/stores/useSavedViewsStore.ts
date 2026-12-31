import { create } from 'zustand';

import { formatLocalIsoDate } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type {
  Cycle,
  Module,
  Project,
  SavedView,
  SavedViewDuePreset,
  SavedViewFilters,
  TaskLabel,
} from '@/lib/types';

const FALLBACK_STORAGE_KEY = 'ferro-board.saved-views';

export const DEFAULT_SAVED_VIEW_FILTERS: SavedViewFilters = {
  search: '',
  priority: 'all',
  labelId: '',
  moduleId: '',
  cycleId: '',
  agent: 'all',
  duePreset: 'all',
};

function readFallbackViews(): SavedView[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedView[]) : [];
  } catch {
    return [];
  }
}

function writeFallbackViews(views: SavedView[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(views));
  } catch {
    // ignore quota errors
  }
}

export function matchesDuePreset(
  dueDate: string | null,
  preset: SavedViewDuePreset,
  todayLocal: string = formatLocalIsoDate(new Date()),
): boolean {
  if (preset === 'all') return true;
  if (preset === 'none') return !dueDate;
  if (!dueDate) return false;
  const iso = dueDate.slice(0, 10);
  if (preset === 'today') return iso === todayLocal;
  if (preset === 'overdue') return iso < todayLocal;
  if (preset === 'next_7_days') {
    const [yy, mm, dd] = todayLocal.split('-').map(Number);
    const end = new Date(yy, mm - 1, dd);
    end.setDate(end.getDate() + 7);
    const endIso = formatLocalIsoDate(end);
    return iso >= todayLocal && iso <= endIso;
  }
  return true;
}

export interface BrokenRefReport {
  projectMissing: boolean;
  labelMissing: boolean;
  moduleMissing: boolean;
  cycleMissing: boolean;
  hasAny: boolean;
}

export function detectSavedViewBrokenRefs(
  view: SavedView,
  projects: Pick<Project, 'id'>[],
  labels: Pick<TaskLabel, 'id'>[],
  modules: Pick<Module, 'id'>[],
  cycles: Pick<Cycle, 'id'>[],
): BrokenRefReport {
  const projectMissing =
    Boolean(view.projectId) && !projects.some((p) => p.id === view.projectId);
  const labelMissing =
    Boolean(view.filters.labelId) &&
    !labels.some((l) => l.id === view.filters.labelId);
  const moduleMissing =
    Boolean(view.filters.moduleId) &&
    !modules.some((m) => m.id === view.filters.moduleId);
  const cycleMissing =
    Boolean(view.filters.cycleId) &&
    !cycles.some((c) => c.id === view.filters.cycleId);
  return {
    projectMissing,
    labelMissing,
    moduleMissing,
    cycleMissing,
    hasAny: projectMissing || labelMissing || moduleMissing || cycleMissing,
  };
}

interface SavedViewsStore {
  views: SavedView[];
  hydrated: boolean;
  activeViewId: string | null;
  pendingFilters: SavedViewFilters | null;
  hydrate: () => Promise<void>;
  saveView: (
    view: Omit<SavedView, 'createdAt' | 'updatedAt'> & {
      createdAt?: number;
      updatedAt?: number;
    },
  ) => Promise<SavedView | null>;
  deleteView: (id: string) => Promise<void>;
  selectView: (id: string | null) => SavedView | null;
  consumePendingFilters: () => SavedViewFilters | null;
}

export const useSavedViewsStore = create<SavedViewsStore>((set, get) => ({
  views: [],
  hydrated: false,
  activeViewId: null,
  pendingFilters: null,

  hydrate: async () => {
    try {
      const views = api.isTauri()
        ? await api.listSavedViews()
        : readFallbackViews();
      set({ views, hydrated: true });
    } catch {
      set({ views: readFallbackViews(), hydrated: true });
    }
  },

  saveView: async (input) => {
    const now = Date.now();
    const payload: SavedView = {
      ...input,
      id: input.id || `sv-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: input.name.trim(),
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };
    if (!payload.name) return null;

    if (api.isTauri()) {
      const saved = await api.upsertSavedView(payload);
      set((state) => {
        const exists = state.views.some((v) => v.id === saved.id);
        return {
          views: exists
            ? state.views.map((v) => (v.id === saved.id ? saved : v))
            : [...state.views, saved],
          activeViewId: saved.id,
        };
      });
      return saved;
    }

    set((state) => {
      const exists = state.views.some((v) => v.id === payload.id);
      const next = exists
        ? state.views.map((v) => (v.id === payload.id ? payload : v))
        : [...state.views, payload];
      writeFallbackViews(next);
      return { views: next, activeViewId: payload.id };
    });
    return payload;
  },

  deleteView: async (id) => {
    if (api.isTauri()) {
      await api.deleteSavedView(id);
    }
    set((state) => {
      const next = state.views.filter((v) => v.id !== id);
      if (!api.isTauri()) writeFallbackViews(next);
      return {
        views: next,
        activeViewId: state.activeViewId === id ? null : state.activeViewId,
      };
    });
  },

  selectView: (id) => {
    if (!id) {
      set({ activeViewId: null, pendingFilters: null });
      return null;
    }
    const found = get().views.find((v) => v.id === id) ?? null;
    if (!found) return null;
    set({ activeViewId: found.id, pendingFilters: found.filters });
    return found;
  },

  consumePendingFilters: () => {
    const pending = get().pendingFilters;
    if (pending !== null) {
      set({ pendingFilters: null });
    }
    return pending;
  },
}));
