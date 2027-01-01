import { create } from 'zustand';

import type { ChangelogFeature, DemoMode } from '@/features/changelog/registry/types';

export interface SandboxTask {
  id: string;
  key: string;
  title: string;
  startDate: string;
  dueDate: string;
  status: 'todo' | 'doing' | 'done';
}

export interface SandboxBlockEdge {
  sourceId: string;
  targetId: string;
}

export interface SandboxFieldDef {
  id: string;
  name: string;
  fieldType: 'number' | 'currency' | 'select' | 'multi_select' | 'date_range' | 'url' | 'checkbox' | 'progress';
  options?: string[];
}

export interface SimulatedDropEvent {
  id: string;
  kind: 'file' | 'image' | 'url';
  label: string;
  target: 'new-task' | 'focus-task';
  timestamp: number;
}

const SEEN_STORAGE_KEY = 'ferro-board.changelog.seen-features';

function loadSeenIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveSeenIds(ids: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

function createInitialSandboxTasks(): SandboxTask[] {
  return [
    { id: 'sb-1', key: 'DEMO-1', title: 'Design API contract', startDate: '2027-01-04', dueDate: '2027-01-07', status: 'doing' },
    { id: 'sb-2', key: 'DEMO-2', title: 'Build Rust backend', startDate: '2027-01-08', dueDate: '2027-01-12', status: 'todo' },
    { id: 'sb-3', key: 'DEMO-3', title: 'Integrate Gantt UI', startDate: '2027-01-13', dueDate: '2027-01-17', status: 'todo' },
    { id: 'sb-4', key: 'DEMO-4', title: 'Release QA pass', startDate: '2027-01-18', dueDate: '2027-01-21', status: 'todo' },
  ];
}

function createInitialSandboxEdges(): SandboxBlockEdge[] {
  return [
    { sourceId: 'sb-1', targetId: 'sb-2' },
    { sourceId: 'sb-2', targetId: 'sb-3' },
    { sourceId: 'sb-3', targetId: 'sb-4' },
  ];
}

function createInitialSandboxFieldDefs(): SandboxFieldDef[] {
  return [
    { id: 'sbf-budget', name: 'Budget ($)', fieldType: 'currency' },
    { id: 'sbf-tier', name: 'Release Tier', fieldType: 'select', options: ['MVP', 'Beta', 'GA'] },
    { id: 'sbf-progress', name: 'Completion %', fieldType: 'progress' },
    { id: 'sbf-ready', name: 'Ready for QA', fieldType: 'checkbox' },
  ];
}

function createInitialSandboxFieldValues(): Record<string, string | number | boolean> {
  return {
    'sbf-budget': 2400,
    'sbf-tier': 'Beta',
    'sbf-progress': 65,
    'sbf-ready': false,
  };
}

function addDaysIsoLocal(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2027, (m || 1) - 1, (d || 1) + delta));
  return dt.toISOString().slice(0, 10);
}

interface DemoSandboxStore {
  activeFeature: ChangelogFeature | null;
  mode: DemoMode | null;
  stepIndex: number;
  sandboxTasks: SandboxTask[];
  sandboxUndoStack: SandboxTask[][];
  sandboxEdges: SandboxBlockEdge[];
  sandboxFieldDefs: SandboxFieldDef[];
  sandboxFieldValues: Record<string, string | number | boolean>;
  simulatorCountdown: number;
  simulatorEvents: SimulatedDropEvent[];
  seenFeatureIds: string[];

  startDemo: (feature: ChangelogFeature) => void;
  nextStep: () => void;
  prevStep: () => void;
  exitDemo: () => void;
  markFeatureSeen: (featureId: string) => void;
  updateSandboxFieldValue: (fieldId: string, value: string | number | boolean) => void;
  applySandboxCascade: (rootTaskId: string, deltaDays: number) => void;
  undoSandboxCascade: () => void;
  tickSimulator: () => void;
  triggerSimulatedDrop: (kind: 'file' | 'image' | 'url', target: 'new-task' | 'focus-task') => void;
}

/**
 * Purely in-memory ephemeral demo & tour store.
 * Guaranteed ZERO calls to Tauri IPC or OpenBoard.sqlite.
 */
export const useDemoSandboxStore = create<DemoSandboxStore>((set, get) => ({
  activeFeature: null,
  mode: null,
  stepIndex: 0,
  sandboxTasks: [],
  sandboxUndoStack: [],
  sandboxEdges: [],
  sandboxFieldDefs: [],
  sandboxFieldValues: {},
  simulatorCountdown: 0,
  simulatorEvents: [],
  seenFeatureIds: loadSeenIds(),

  startDemo: (feature) => {
    const seen = get().seenFeatureIds;
    const nextSeen = seen.includes(feature.id) ? seen : [...seen, feature.id];
    saveSeenIds(nextSeen);
    const mode = feature.demoConfig.mode;
    set({
      activeFeature: feature,
      mode,
      stepIndex: 0,
      seenFeatureIds: nextSeen,
      sandboxTasks: mode === 'ephemeral-sandbox' ? createInitialSandboxTasks() : [],
      sandboxUndoStack: [],
      sandboxEdges: mode === 'ephemeral-sandbox' ? createInitialSandboxEdges() : [],
      sandboxFieldDefs: mode === 'ephemeral-sandbox' ? createInitialSandboxFieldDefs() : [],
      sandboxFieldValues: mode === 'ephemeral-sandbox' ? createInitialSandboxFieldValues() : {},
      simulatorCountdown: mode === 'live-simulator' ? (feature.demoConfig.durationSecs ?? 15) : 0,
      simulatorEvents: [],
    });
  },

  nextStep: () => {
    const { activeFeature, stepIndex } = get();
    const total = activeFeature?.demoConfig.steps?.length ?? 0;
    if (total === 0 || stepIndex >= total - 1) {
      get().exitDemo();
      return;
    }
    set({ stepIndex: stepIndex + 1 });
  },

  prevStep: () => {
    set((s) => ({ stepIndex: Math.max(0, s.stepIndex - 1) }));
  },

  exitDemo: () => {
    set({
      activeFeature: null,
      mode: null,
      stepIndex: 0,
      sandboxTasks: [],
      sandboxUndoStack: [],
      sandboxEdges: [],
      sandboxFieldDefs: [],
      sandboxFieldValues: {},
      simulatorCountdown: 0,
      simulatorEvents: [],
    });
  },

  markFeatureSeen: (featureId) => {
    const seen = get().seenFeatureIds;
    if (seen.includes(featureId)) return;
    const next = [...seen, featureId];
    saveSeenIds(next);
    set({ seenFeatureIds: next });
  },

  updateSandboxFieldValue: (fieldId, value) => {
    set((s) => ({
      sandboxFieldValues: { ...s.sandboxFieldValues, [fieldId]: value },
    }));
  },

  applySandboxCascade: (rootTaskId, deltaDays) => {
    if (deltaDays === 0) return;
    const { sandboxTasks, sandboxEdges, sandboxUndoStack } = get();
    const prevSnapshot = sandboxTasks.map((t) => ({ ...t }));
    const nextTasks = sandboxTasks.map((t) => ({ ...t }));
    const byId = new Map(nextTasks.map((t) => [t.id, t]));
    const root = byId.get(rootTaskId);
    if (!root) return;

    root.dueDate = addDaysIsoLocal(root.dueDate, deltaDays);
    // BFS propagation with visited cycle guard
    const queue = [root.id];
    const visited = new Set<string>([root.id]);
    let safety = 0;
    while (queue.length > 0 && safety < 100) {
      safety += 1;
      const srcId = queue.shift()!;
      const src = byId.get(srcId);
      if (!src) continue;
      for (const edge of sandboxEdges) {
        if (edge.sourceId !== srcId) continue;
        const dst = byId.get(edge.targetId);
        if (!dst || visited.has(dst.id)) continue;
        if (src.dueDate >= dst.startDate) {
          const shift = Math.max(1, deltaDays);
          dst.startDate = addDaysIsoLocal(dst.startDate, shift);
          dst.dueDate = addDaysIsoLocal(dst.dueDate, shift);
          visited.add(dst.id);
          queue.push(dst.id);
        }
      }
    }
    set({
      sandboxTasks: nextTasks,
      sandboxUndoStack: [...sandboxUndoStack, prevSnapshot],
    });
  },

  undoSandboxCascade: () => {
    const stack = get().sandboxUndoStack;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    set({
      sandboxTasks: prev,
      sandboxUndoStack: stack.slice(0, -1),
    });
  },

  tickSimulator: () => {
    set((s) => ({
      simulatorCountdown: Math.max(0, s.simulatorCountdown - 1),
    }));
  },

  triggerSimulatedDrop: (kind, target) => {
    const label =
      kind === 'image'
        ? 'screenshot-demo.webp (compressed)'
        : kind === 'url'
          ? 'https://ferroboard.app/docs/v1.1'
          : 'release-notes-draft.pdf';
    set((s) => ({
      simulatorEvents: [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind,
          label,
          target,
          timestamp: Date.now(),
        },
        ...s.simulatorEvents,
      ].slice(0, 6),
    }));
  },
}));
