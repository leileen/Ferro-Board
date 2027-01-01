import { create } from 'zustand';

import type { OriginRect } from '@/lib/types';

export type OverlayState =
  | { kind: 'command-palette' }
  | { kind: 'create-project' }
  | { kind: 'create-task'; laneId?: string; dueDate?: string }
  | { kind: 'add-lane' }
  | { kind: 'create-cycle' }
  | { kind: 'task-sheet'; taskId: string; originRect?: OriginRect }
  | { kind: 'settings'; tab?: string }
  | { kind: 'project-settings'; projectId: string }
  | { kind: 'onboarding' }
  | { kind: 'quick-guide' }
  | { kind: 'shortcuts' }
  | { kind: 'focus-mode'; taskId?: string }
  | { kind: 'import-wizard' }
  | { kind: 'update-dialog' }
  | { kind: 'agent-activity' }
  | { kind: 'ai-summary'; projectId?: string; cycleId?: string }
  | { kind: 'daily-review' }
  | { kind: 'notification-inbox' }
  | { kind: 'whats-new' }
  | { kind: 'vault-switcher' }
  | { kind: 'ai-architect'; projectId: string; docRelPath?: string | null };

interface PresentationStore {
  /** Mutex: at most one modal, sheet, or command palette may be open at a time. */
  activeOverlay: OverlayState | null;
  openOverlay: (overlay: OverlayState) => void;
  closeOverlay: () => void;
  toggleOverlay: (overlay: OverlayState) => void;
}

export const usePresentationStore = create<PresentationStore>((set) => ({
  activeOverlay: null,
  openOverlay: (overlay) => set({ activeOverlay: overlay }),
  closeOverlay: () => set({ activeOverlay: null }),
  toggleOverlay: (overlay) =>
    set((state) => ({
      activeOverlay:
        state.activeOverlay?.kind === overlay.kind ? null : overlay,
    })),
}));
