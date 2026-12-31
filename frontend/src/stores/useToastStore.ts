import { create } from 'zustand';

export type ToastTone = 'info' | 'warning' | 'success' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastStore {
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const MAX_TOASTS = 4;

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const next: ToastItem = { ...toast, id };
    set((state) => ({
      toasts: [...state.toasts.slice(-(MAX_TOASTS - 1)), next],
    }));

    const duration = toast.durationMs ?? 5500;
    if (duration > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, duration);
    }
    return id;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  clearToasts: () => set({ toasts: [] }),
}));
