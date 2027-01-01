import { create } from 'zustand';

import * as api from '@/lib/tauri';
import { useUndoStore } from '@/stores/useUndoStore';
import type {
  AgentTelemetryEntry,
  CustomFieldDef,
  CustomFieldValue,
  Cycle,
  HealthStatus,
  Lane,
  Module,
  Pin,
  PinKind,
  Project,
  RecurrenceFrequency,
  RecurrenceRule,
  SwimlaneMoveDto,
  TaskItem,
  TaskLabel,
  TaskSchedule,
  TaskStatus,
  TimeEntry,
  WorkspaceView,
} from '@/lib/types';

export interface UndoAction {
  id: string;
  label: string;
  undo: () => Promise<void>;
}

interface WorkspaceStore {
  projects: Project[];
  activeProjectId: string | null;
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  modules: Module[];
  pins: Pin[];
  cycles: Cycle[];
  timeEntries: TimeEntry[];
  blockedTaskIds: string[];
  customFieldDefs: CustomFieldDef[];
  customFieldValues: Record<string, CustomFieldValue[]>;
  taskSchedules: Record<string, TaskSchedule>;
  agentTelemetry: AgentTelemetryEntry[];
  recurrenceRules: Record<string, RecurrenceRule>;
  allTasks: TaskItem[];
  activeView: WorkspaceView;
  health: HealthStatus | null;
  isLoading: boolean;
  error: string | null;
  lastSyncAt: number | null;
  externalSyncCount: number;
  lastUndo: UndoAction | null;

  // ReloadGuard state (prevents external db:changed from interrupting drag/edit)
  mutationLocks: Record<string, number>;
  pendingReload: boolean;
  pendingDataVersion: number | null;
  isMutatingUI: () => boolean;
  beginMutation: (key: string) => void;
  endMutation: (key: string) => void;

  // Lifecycle & navigation
  bootstrap: () => Promise<void>;
  resetForVaultSwitch: () => void;
  selectProject: (id: string) => Promise<void>;
  refreshActiveProject: () => Promise<void>;
  refreshAllTasks: () => Promise<void>;
  handleExternalDbChange: (dataVersion: number) => Promise<void>;
  setActiveView: (view: WorkspaceView) => void;
  clearError: () => void;
  clearUndo: () => void;
  runUndo: () => Promise<void>;

  // Projects
  createProject: (name: string) => Promise<Project | null>;
  updateProject: (project: Project) => Promise<Project | null>;
  deleteProject: (id: string) => Promise<void>;

  // Lanes
  createLane: (name: string, status: TaskStatus) => Promise<Lane | null>;
  renameLane: (id: string, name: string) => Promise<void>;
  moveLane: (id: string, index: number) => Promise<void>;
  deleteLane: (id: string, moveTasksTo: string) => Promise<void>;

  // Labels & Modules
  createLabel: (name: string, color: string) => Promise<TaskLabel | null>;
  updateLabel: (label: TaskLabel) => Promise<void>;
  deleteLabel: (id: string) => Promise<void>;
  createModule: (name: string, description?: string) => Promise<Module | null>;
  updateModule: (mod: Module) => Promise<void>;
  deleteModule: (id: string) => Promise<void>;

  // Pins & Cycles
  pinItem: (kind: PinKind, itemId: string) => Promise<void>;
  unpinItem: (kind: PinKind, itemId: string) => Promise<void>;
  createCycle: (name: string, startDate: string, endDate: string) => Promise<Cycle | null>;
  updateCycle: (cycle: Cycle) => Promise<void>;
  deleteCycle: (id: string) => Promise<void>;

  // Tasks
  createTask: (laneId: string, title: string, atTop?: boolean, recordUndo?: boolean) => Promise<TaskItem | null>;
  updateTask: (task: TaskItem, recordUndo?: boolean) => Promise<TaskItem | null>;
  moveTask: (id: string, laneId: string, index: number, recordUndo?: boolean) => Promise<TaskItem | null>;
  moveTaskToSwimlane: (
    id: string,
    laneId: string,
    index: number,
    swimlane: SwimlaneMoveDto | null,
    recordUndo?: boolean,
  ) => Promise<TaskItem | null>;
  setTaskStatus: (id: string, status: TaskStatus, recordUndo?: boolean) => Promise<TaskItem | null>;
  setTaskLabels: (taskId: string, labelIds: string[], recordUndo?: boolean) => Promise<TaskItem | null>;
  archiveTask: (id: string, recordUndo?: boolean) => Promise<void>;
  restoreTask: (id: string) => Promise<void>;
  deleteTask: (id: string, softWithUndo?: boolean) => Promise<void>;
  setTaskRecurrence: (
    taskId: string,
    frequency: RecurrenceFrequency | null,
    interval?: number,
  ) => Promise<void>;

  // Time Tracking
  startTimer: (taskId: string, note?: string) => Promise<void>;
  stopTimer: (taskId: string) => Promise<void>;
  logTime: (taskId: string, seconds: number, note?: string) => Promise<void>;
  deleteTimeEntry: (id: string) => Promise<void>;

  // Custom Fields & Live Agent Telemetry (v1.1.0)
  upsertCustomFieldDef: (def: CustomFieldDef) => Promise<CustomFieldDef | null>;
  deleteCustomFieldDef: (fieldId: string) => Promise<void>;
  setCustomFieldValue: (
    taskId: string,
    fieldId: string,
    valueText: string | null,
    valueNum: number | null,
    valueJson: string | null,
  ) => Promise<void>;
  refreshAgentTelemetry: () => Promise<void>;

  // Data transfer
  importSampleData: () => Promise<void>;
}

const EMPTY_DETAILS = {
  lanes: [] as Lane[],
  tasks: [] as TaskItem[],
  labels: [] as TaskLabel[],
  modules: [] as Module[],
  pins: [] as Pin[],
  cycles: [] as Cycle[],
  timeEntries: [] as TimeEntry[],
  blockedTaskIds: [] as string[],
  customFieldDefs: [] as CustomFieldDef[],
  customFieldValues: {} as Record<string, CustomFieldValue[]>,
  taskSchedules: {} as Record<string, TaskSchedule>,
};

async function loadProjectDetails(projectId: string) {
  const [
    lanes,
    tasks,
    labels,
    modules,
    pins,
    cycles,
    timeEntries,
    blockedTaskIds,
    customFieldDefs,
    schedulesList,
  ] = await Promise.all([
    api.listLanes(projectId),
    api.listTasks(projectId),
    api.listLabels(projectId),
    api.listModules(projectId),
    api.listPins(projectId),
    api.listCycles(projectId),
    api.listProjectTimeEntries(projectId),
    api.blockedTaskIds(projectId),
    api.listCustomFieldDefs(projectId),
    api.listTaskSchedules(projectId),
  ]);
  const taskIds = tasks.map((t) => t.id);
  const customFieldValues = await api.getCustomFieldsForTasks(taskIds);
  const taskSchedules: Record<string, TaskSchedule> = {};
  for (const s of schedulesList) {
    taskSchedules[s.taskId] = s;
  }
  return {
    lanes,
    tasks,
    labels,
    modules,
    pins,
    cycles,
    timeEntries,
    blockedTaskIds,
    customFieldDefs,
    customFieldValues,
    taskSchedules,
  };
}

function rulesToRecord(rules: RecurrenceRule[]): Record<string, RecurrenceRule> {
  const map: Record<string, RecurrenceRule> = {};
  for (const r of rules) {
    map[r.taskId] = r;
  }
  return map;
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  projects: [],
  activeProjectId: null,
  ...EMPTY_DETAILS,
  agentTelemetry: [],
  recurrenceRules: {},
  allTasks: [],
  activeView: 'board',
  health: null,
  isLoading: true,
  error: null,
  lastSyncAt: null,
  externalSyncCount: 0,
  lastUndo: null,

  mutationLocks: {},
  pendingReload: false,
  pendingDataVersion: null,

  isMutatingUI: () => {
    const locks = get().mutationLocks;
    return Object.values(locks).some((count) => count > 0);
  },

  beginMutation: (key) =>
    set((state) => ({
      mutationLocks: {
        ...state.mutationLocks,
        [key]: (state.mutationLocks[key] ?? 0) + 1,
      },
    })),

  endMutation: (key) => {
    let shouldFlush = false;
    let queuedVersion: number | null = null;
    set((state) => {
      const current = state.mutationLocks[key] ?? 0;
      const nextCount = Math.max(0, current - 1);
      const nextLocks = { ...state.mutationLocks };
      if (nextCount === 0) delete nextLocks[key];
      else nextLocks[key] = nextCount;
      const stillMutating = Object.values(nextLocks).some((c) => c > 0);
      if (!stillMutating && state.pendingReload) {
        shouldFlush = true;
        queuedVersion = state.pendingDataVersion;
        return {
          mutationLocks: nextLocks,
          pendingReload: false,
          pendingDataVersion: null,
        };
      }
      return { mutationLocks: nextLocks };
    });
    if (shouldFlush) {
      void get().handleExternalDbChange(queuedVersion ?? get().health?.dataVersion ?? 0);
    }
  },

  bootstrap: async () => {
    set({ isLoading: true, error: null });
    try {
      const [health, projects, allTasks, recRules] = await Promise.all([
        api.healthCheck(),
        api.listProjects(false),
        api.listAllTasks(),
        api.listRecurrenceRules(),
      ]);
      const activeProjectId = projects[0]?.id ?? null;
      const details = activeProjectId
        ? await loadProjectDetails(activeProjectId)
        : EMPTY_DETAILS;

      set({
        health,
        projects,
        allTasks,
        recurrenceRules: rulesToRecord(recRules),
        activeProjectId,
        ...details,
        isLoading: false,
        lastSyncAt: Date.now(),
      });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  resetForVaultSwitch: () => {
    useUndoStore.getState().clear();
    set({
      projects: [],
      activeProjectId: null,
      ...EMPTY_DETAILS,
      agentTelemetry: [],
      recurrenceRules: {},
      allTasks: [],
      health: null,
      isLoading: true,
      error: null,
      lastSyncAt: null,
      lastUndo: null,
      mutationLocks: {},
      pendingReload: false,
      pendingDataVersion: null,
    });
  },

  selectProject: async (id) => {
    set({ activeProjectId: id, error: null });
    try {
      const details = await loadProjectDetails(id);
      set({ ...details, lastSyncAt: Date.now() });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  refreshActiveProject: async () => {
    try {
      const [health, projects, allTasks, recRules] = await Promise.all([
        api.healthCheck(),
        api.listProjects(false),
        api.listAllTasks(),
        api.listRecurrenceRules(),
      ]);
      const currentId = get().activeProjectId;
      const nextId =
        currentId && projects.some((p) => p.id === currentId)
          ? currentId
          : (projects[0]?.id ?? null);
      const details = nextId ? await loadProjectDetails(nextId) : EMPTY_DETAILS;

      set({
        health,
        projects,
        allTasks,
        recurrenceRules: rulesToRecord(recRules),
        activeProjectId: nextId,
        ...details,
        lastSyncAt: Date.now(),
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  refreshAllTasks: async () => {
    try {
      const allTasks = await api.listAllTasks();
      set({ allTasks });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  handleExternalDbChange: async (dataVersion) => {
    if (get().isMutatingUI()) {
      set({ pendingReload: true, pendingDataVersion: dataVersion });
      return;
    }
    await get().refreshActiveProject();
    set((state) => ({
      externalSyncCount: state.externalSyncCount + 1,
      health: state.health ? { ...state.health, dataVersion } : state.health,
    }));
  },

  setActiveView: (view) => set({ activeView: view }),
  clearError: () => set({ error: null }),
  clearUndo: () => set({ lastUndo: null }),
  runUndo: async () => {
    const action = get().lastUndo;
    if (!action) return;
    set({ lastUndo: null });
    await action.undo();
  },

  createProject: async (name) => {
    set({ error: null });
    try {
      const created = await api.createProject(name);
      const [projects, details, allTasks] = await Promise.all([
        api.listProjects(false),
        loadProjectDetails(created.id),
        api.listAllTasks(),
      ]);
      set({
        projects,
        allTasks,
        activeProjectId: created.id,
        ...details,
        activeView: 'board',
        lastSyncAt: Date.now(),
      });
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateProject: async (project) => {
    set({ error: null });
    try {
      const saved = await api.updateProject(project);
      set((state) => ({
        projects: state.projects.map((p) => (p.id === saved.id ? saved : p)),
        lastSyncAt: Date.now(),
      }));
      return saved;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  deleteProject: async (id) => {
    set({ error: null });
    try {
      await api.deleteProject(id);
      await get().refreshActiveProject();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createLane: async (name, status) => {
    const projectId = get().activeProjectId;
    if (!projectId) return null;
    try {
      const lane = await api.createLane(projectId, name, status);
      const lanes = await api.listLanes(projectId);
      set({ lanes });
      return lane;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  renameLane: async (id, name) => {
    try {
      const updated = await api.renameLane(id, name);
      set((state) => ({
        lanes: state.lanes.map((l) => (l.id === updated.id ? updated : l)),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  moveLane: async (id, index) => {
    try {
      const lanes = await api.moveLane(id, index);
      set({ lanes });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteLane: async (id, moveTasksTo) => {
    const projectId = get().activeProjectId;
    if (!projectId) return;
    try {
      await api.deleteLane(id, moveTasksTo);
      const [lanes, tasks] = await Promise.all([
        api.listLanes(projectId),
        api.listTasks(projectId),
      ]);
      set({ lanes, tasks });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createLabel: async (name, color) => {
    const projectId = get().activeProjectId;
    if (!projectId) return null;
    try {
      const label = await api.createLabel(projectId, name, color);
      set((state) => ({ labels: [...state.labels, label] }));
      return label;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateLabel: async (label) => {
    try {
      const updated = await api.updateLabel(label);
      set((state) => ({
        labels: state.labels.map((l) => (l.id === updated.id ? updated : l)),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteLabel: async (id) => {
    try {
      await api.deleteLabel(id);
      set((state) => ({
        labels: state.labels.filter((l) => l.id !== id),
        tasks: state.tasks.map((t) => ({
          ...t,
          label_ids: t.label_ids.filter((lid) => lid !== id),
        })),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createModule: async (name, description = '') => {
    const projectId = get().activeProjectId;
    if (!projectId) return null;
    try {
      const mod = await api.createModule(projectId, name, description);
      set((state) => ({ modules: [...state.modules, mod] }));
      return mod;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateModule: async (mod) => {
    try {
      const updated = await api.updateModule(mod);
      set((state) => ({
        modules: state.modules.map((m) => (m.id === updated.id ? updated : m)),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteModule: async (id) => {
    try {
      await api.deleteModule(id);
      set((state) => ({
        modules: state.modules.filter((m) => m.id !== id),
        tasks: state.tasks.map((t) =>
          t.module_id === id ? { ...t, module_id: null } : t,
        ),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  pinItem: async (kind, itemId) => {
    const projectId = get().activeProjectId;
    if (!projectId) return;
    try {
      await api.pinItem(kind, itemId);
      const pins = await api.listPins(projectId);
      set({ pins });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  unpinItem: async (kind, itemId) => {
    const projectId = get().activeProjectId;
    if (!projectId) return;
    try {
      await api.unpinItem(kind, itemId);
      const pins = await api.listPins(projectId);
      set({ pins });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createCycle: async (name, startDate, endDate) => {
    const projectId = get().activeProjectId;
    if (!projectId) return null;
    try {
      const cycle = await api.createCycle(projectId, name, startDate, endDate);
      set((state) => ({ cycles: [...state.cycles, cycle] }));
      return cycle;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateCycle: async (cycle) => {
    try {
      const updated = await api.updateCycle(cycle);
      set((state) => ({
        cycles: state.cycles.map((c) => (c.id === updated.id ? updated : c)),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteCycle: async (id) => {
    try {
      await api.deleteCycle(id);
      set((state) => ({
        cycles: state.cycles.filter((c) => c.id !== id),
        tasks: state.tasks.map((t) =>
          t.cycle_id === id ? { ...t, cycle_id: null } : t,
        ),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  createTask: async (laneId, title, atTop = false, recordUndo = false) => {
    set({ error: null });
    try {
      const created = await api.createTask(laneId, title, atTop);
      set((state) => ({
        tasks:
          created.project_id === state.activeProjectId
            ? atTop
              ? [created, ...state.tasks]
              : [...state.tasks, created]
            : state.tasks,
        allTasks: atTop ? [created, ...state.allTasks] : [...state.allTasks, created],
        lastSyncAt: Date.now(),
        lastUndo: recordUndo
          ? {
              id: created.id,
              label: `Added "${created.title}"`,
              undo: async () => {
                await get().deleteTask(created.id);
              },
            }
          : state.lastUndo,
      }));
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateTask: async (task, recordUndo = false) => {
    set({ error: null });
    const prev = get().tasks.find((t) => t.id === task.id) ?? get().allTasks.find((t) => t.id === task.id);
    try {
      const updated = await api.updateTask(task);
      set((state) => ({
        tasks: state.tasks.map((t) => (t.id === updated.id ? updated : t)),
        allTasks: state.allTasks.map((t) => (t.id === updated.id ? updated : t)),
        lastSyncAt: Date.now(),
      }));
      if (recordUndo && prev) {
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        const fields = ['title', 'notes', 'priority', 'kind', 'due_date', 'cycle_id', 'module_id'] as const;
        for (const f of fields) {
          if ((prev[f] ?? null) !== (updated[f] ?? null)) {
            before[f] = prev[f];
            after[f] = updated[f];
          }
        }
        if (Object.keys(after).length > 0) {
          useUndoStore.getState().push({
            label: `Updated "${updated.title}"`,
            operations: [{ kind: 'task-fields', taskId: updated.id, before, after }],
          });
        }
      }
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  moveTask: async (id, laneId, index, recordUndo = false) => {
    const projectId = get().activeProjectId;
    const prev = get().tasks.find((t) => t.id === id) ?? get().allTasks.find((t) => t.id === id);
    try {
      const moved = await api.moveTask(id, laneId, index);
      if (recordUndo && prev && prev.lane_id !== moved.lane_id) {
        useUndoStore.getState().push({
          label: `Moved "${moved.title}"`,
          operations: [
            {
              kind: 'task-move',
              taskId: id,
              beforeLaneId: prev.lane_id,
              afterLaneId: moved.lane_id,
              beforeStatus: prev.status,
              afterStatus: moved.status,
            },
          ],
        });
      }
      if (projectId) {
        const [tasks, allTasks, blockedTaskIds] = await Promise.all([
          api.listTasks(projectId),
          api.listAllTasks(),
          api.blockedTaskIds(projectId),
        ]);
        set({ tasks, allTasks, blockedTaskIds, lastSyncAt: Date.now() });
      }
      return moved;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  moveTaskToSwimlane: async (id, laneId, index, swimlane, recordUndo = false) => {
    const projectId = get().activeProjectId;
    const prev = get().tasks.find((t) => t.id === id) ?? get().allTasks.find((t) => t.id === id);
    try {
      const moved = await api.moveTaskToSwimlane(id, laneId, index, swimlane);
      if (recordUndo && prev) {
        const ops: import('@/stores/useUndoStore').UndoOperation[] = [];
        if (prev.lane_id !== moved.lane_id) {
          ops.push({
            kind: 'task-move',
            taskId: id,
            beforeLaneId: prev.lane_id,
            afterLaneId: moved.lane_id,
            beforeStatus: prev.status,
            afterStatus: moved.status,
          });
        }
        if (prev.priority !== moved.priority || prev.module_id !== moved.module_id) {
          ops.push({
            kind: 'task-fields',
            taskId: id,
            before: { priority: prev.priority, module_id: prev.module_id },
            after: { priority: moved.priority, module_id: moved.module_id },
          });
        }
        if (ops.length > 0) {
          useUndoStore.getState().push({
            label: `Moved "${moved.title}"`,
            operations: ops,
          });
        }
      }
      if (projectId) {
        const [tasks, allTasks, blockedTaskIds] = await Promise.all([
          api.listTasks(projectId),
          api.listAllTasks(),
          api.blockedTaskIds(projectId),
        ]);
        set({ tasks, allTasks, blockedTaskIds, lastSyncAt: Date.now() });
      }
      return moved;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  setTaskStatus: async (id, status, recordUndo = false) => {
    const prev = get().allTasks.find((t) => t.id === id);
    try {
      const updated = await api.setTaskStatus(id, status);
      const projectId = get().activeProjectId;
      const [allTasks, blockedTaskIds] = await Promise.all([
        api.listAllTasks(),
        projectId ? api.blockedTaskIds(projectId) : Promise.resolve([]),
      ]);
      if (recordUndo && prev && prev.lane_id !== updated.lane_id) {
        useUndoStore.getState().push({
          label: `Marked "${updated.title}" ${status}`,
          operations: [
            {
              kind: 'task-move',
              taskId: prev.id,
              beforeLaneId: prev.lane_id,
              afterLaneId: updated.lane_id,
              beforeStatus: prev.status,
              afterStatus: updated.status,
            },
          ],
        });
      }
      set((state) => ({
        tasks: state.tasks.map((t) => (t.id === updated.id ? updated : t)),
        allTasks,
        blockedTaskIds,
        lastSyncAt: Date.now(),
        lastUndo:
          recordUndo && prev
            ? {
                id: `${id}-${Date.now()}`,
                label: `Marked "${updated.title}" ${status}`,
                undo: async () => {
                  await get().moveTask(prev.id, prev.lane_id, 0);
                },
              }
            : state.lastUndo,
      }));
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  setTaskLabels: async (taskId, labelIds, recordUndo = false) => {
    const prev = get().tasks.find((t) => t.id === taskId) ?? get().allTasks.find((t) => t.id === taskId);
    try {
      const updated = await api.setTaskLabels(taskId, labelIds);
      if (recordUndo && prev) {
        useUndoStore.getState().push({
          label: `Updated labels on "${updated.title}"`,
          operations: [
            {
              kind: 'task-labels',
              taskId,
              beforeLabelIds: prev.label_ids,
              afterLabelIds: updated.label_ids,
            },
          ],
        });
      }
      set((state) => ({
        tasks: state.tasks.map((t) => (t.id === updated.id ? updated : t)),
        allTasks: state.allTasks.map((t) => (t.id === updated.id ? updated : t)),
      }));
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  archiveTask: async (id, recordUndo = false) => {
    const prev = get().allTasks.find((t) => t.id === id);
    try {
      await api.archiveTask(id);
      if (recordUndo && prev) {
        useUndoStore.getState().push({
          label: `Archived "${prev.title}"`,
          operations: [{ kind: 'task-archive', taskId: id, wasArchived: false }],
        });
      }
      set((state) => ({
        tasks: state.tasks.filter((t) => t.id !== id),
        allTasks: state.allTasks.filter((t) => t.id !== id),
        lastUndo:
          recordUndo && prev
            ? {
                id: `archive-${id}`,
                label: `Archived "${prev.title}"`,
                undo: async () => {
                  await get().restoreTask(id);
                },
              }
            : state.lastUndo,
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  restoreTask: async (id) => {
    try {
      await api.restoreTask(id);
      await get().refreshActiveProject();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteTask: async (id, softWithUndo = false) => {
    const prev = get().tasks.find((t) => t.id === id) ?? get().allTasks.find((t) => t.id === id);
    try {
      if (softWithUndo && api.isTauri()) {
        await api.scheduleTaskDelete(id);
        if (prev) {
          useUndoStore.getState().push({
            label: `Deleted "${prev.title}"`,
            operations: [{ kind: 'task-soft-delete', taskId: id }],
          });
        }
        set((state) => ({
          tasks: state.tasks.filter((t) => t.id !== id),
          allTasks: state.allTasks.filter((t) => t.id !== id),
        }));
        return;
      }
      await api.deleteTask(id);
      set((state) => ({
        tasks: state.tasks.filter((t) => t.id !== id),
        allTasks: state.allTasks.filter((t) => t.id !== id),
        timeEntries: state.timeEntries.filter((e) => e.task_id !== id),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  setTaskRecurrence: async (taskId, frequency, interval = 1) => {
    try {
      const saved = await api.setTaskRecurrence(taskId, frequency, interval);
      set((state) => {
        const next = { ...state.recurrenceRules };
        if (saved) next[taskId] = saved;
        else delete next[taskId];
        return { recurrenceRules: next };
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  startTimer: async (taskId, note = '') => {
    try {
      await api.startTimer(taskId, note);
      const projectId = get().activeProjectId;
      if (projectId) {
        const timeEntries = await api.listProjectTimeEntries(projectId);
        set({ timeEntries });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  stopTimer: async (taskId) => {
    try {
      await api.stopTimer(taskId);
      const projectId = get().activeProjectId;
      if (projectId) {
        const timeEntries = await api.listProjectTimeEntries(projectId);
        set({ timeEntries });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  logTime: async (taskId, seconds, note = '') => {
    try {
      const entry = await api.logTime(taskId, seconds, note);
      set((state) => ({ timeEntries: [...state.timeEntries, entry] }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteTimeEntry: async (id) => {
    try {
      await api.deleteTimeEntry(id);
      set((state) => ({
        timeEntries: state.timeEntries.filter((e) => e.id !== id),
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  upsertCustomFieldDef: async (def) => {
    try {
      const saved = await api.upsertCustomFieldDef(def);
      set((state) => {
        const exists = state.customFieldDefs.some((d) => d.id === saved.id);
        return {
          customFieldDefs: exists
            ? state.customFieldDefs.map((d) => (d.id === saved.id ? saved : d))
            : [...state.customFieldDefs, saved],
        };
      });
      return saved;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  deleteCustomFieldDef: async (fieldId) => {
    try {
      await api.deleteCustomFieldDef(fieldId);
      set((state) => {
        const nextValues: Record<string, CustomFieldValue[]> = {};
        for (const [tid, list] of Object.entries(state.customFieldValues)) {
          nextValues[tid] = list.filter((v) => v.fieldId !== fieldId);
        }
        return {
          customFieldDefs: state.customFieldDefs.filter((d) => d.id !== fieldId),
          customFieldValues: nextValues,
        };
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  setCustomFieldValue: async (taskId, fieldId, valueText, valueNum, valueJson) => {
    try {
      const saved = await api.setCustomFieldValue(taskId, fieldId, valueText, valueNum, valueJson);
      set((state) => {
        const existing = state.customFieldValues[taskId] ?? [];
        const has = existing.some((v) => v.fieldId === fieldId);
        const nextList = has
          ? existing.map((v) => (v.fieldId === fieldId ? saved : v))
          : [...existing, saved];
        return {
          customFieldValues: {
            ...state.customFieldValues,
            [taskId]: nextList,
          },
        };
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  refreshAgentTelemetry: async () => {
    try {
      const agentTelemetry = await api.listLiveAgentTelemetry(null);
      set({ agentTelemetry });
    } catch {
      // non-fatal
    }
  },

  importSampleData: async () => {
    set({ isLoading: true, error: null });
    try {
      useUndoStore.getState().clear();
      await api.importSampleData();
      await get().refreshActiveProject();
      set({ isLoading: false, activeView: 'board' });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
}));
