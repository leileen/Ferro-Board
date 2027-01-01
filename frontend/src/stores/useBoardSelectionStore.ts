import { create } from 'zustand';

interface BoardSelectionStore {
  selectedIds: string[];
  focusedTaskId: string | null;
  lastClickedTaskId: string | null;

  toggleSelect: (taskId: string) => void;
  selectRange: (orderedGroupIds: string[], targetId: string) => void;
  setSelectedIds: (ids: string[]) => void;
  clearSelection: () => void;
  setFocusedTask: (taskId: string | null) => void;
  pruneMissing: (validIds: Set<string>) => void;
}

export const useBoardSelectionStore = create<BoardSelectionStore>((set, get) => ({
  selectedIds: [],
  focusedTaskId: null,
  lastClickedTaskId: null,

  toggleSelect: (taskId) =>
    set((state) => {
      const exists = state.selectedIds.includes(taskId);
      const next = exists
        ? state.selectedIds.filter((id) => id !== taskId)
        : [...state.selectedIds, taskId];
      return {
        selectedIds: next,
        focusedTaskId: taskId,
        lastClickedTaskId: taskId,
      };
    }),

  selectRange: (orderedGroupIds, targetId) => {
    const anchorId = get().lastClickedTaskId;
    const targetIdx = orderedGroupIds.indexOf(targetId);
    if (targetIdx < 0) return;

    const anchorIdx = anchorId ? orderedGroupIds.indexOf(anchorId) : -1;
    if (anchorIdx < 0) {
      set({
        selectedIds: [targetId],
        focusedTaskId: targetId,
        lastClickedTaskId: targetId,
      });
      return;
    }

    const start = Math.min(anchorIdx, targetIdx);
    const end = Math.max(anchorIdx, targetIdx);
    const rangeIds = orderedGroupIds.slice(start, end + 1);
    set((state) => {
      const merged = new Set(state.selectedIds);
      for (const id of rangeIds) merged.add(id);
      return {
        selectedIds: Array.from(merged),
        focusedTaskId: targetId,
      };
    });
  },

  setSelectedIds: (ids) =>
    set({
      selectedIds: Array.from(new Set(ids)),
      lastClickedTaskId: ids.length > 0 ? ids[ids.length - 1] : null,
    }),

  clearSelection: () =>
    set({ selectedIds: [], lastClickedTaskId: null }),

  setFocusedTask: (taskId) => set({ focusedTaskId: taskId }),

  pruneMissing: (validIds) =>
    set((state) => {
      const nextSelected = state.selectedIds.filter((id) => validIds.has(id));
      const nextFocused =
        state.focusedTaskId && validIds.has(state.focusedTaskId)
          ? state.focusedTaskId
          : null;
      const nextAnchor =
        state.lastClickedTaskId && validIds.has(state.lastClickedTaskId)
          ? state.lastClickedTaskId
          : null;
      if (
        nextSelected.length === state.selectedIds.length &&
        nextFocused === state.focusedTaskId &&
        nextAnchor === state.lastClickedTaskId
      ) {
        return state;
      }
      return {
        selectedIds: nextSelected,
        focusedTaskId: nextFocused,
        lastClickedTaskId: nextAnchor,
      };
    }),
}));
