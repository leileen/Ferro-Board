import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';

import * as api from '@/lib/tauri';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'error'
  | 'unconfigured';

interface UpdaterStore {
  currentVersion: string;
  configured: boolean;
  endpoint: string;
  status: UpdaterStatus;
  availableVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number;
  progressPercent: number;
  errorMessage: string | null;
  pendingUpdate: Update | null;

  loadStatus: () => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<boolean>;
  downloadAndInstall: () => Promise<void>;
  dismissError: () => void;
}

export const useUpdaterStore = create<UpdaterStore>((set, get) => ({
  currentVersion: '1.1.0',
  configured: false,
  endpoint:
    'https://github.com/leileen/Ferro-Board/releases/latest/download/latest.json',
  status: 'idle',
  availableVersion: null,
  releaseDate: null,
  releaseNotes: null,
  downloadedBytes: 0,
  totalBytes: 0,
  progressPercent: 0,
  errorMessage: null,
  pendingUpdate: null,

  loadStatus: async () => {
    try {
      const info = await api.getUpdaterStatus();
      set({
        currentVersion: info.currentVersion,
        configured: info.configured,
        endpoint: info.endpoint,
      });
    } catch {
      // Non-fatal
    }
  },

  checkForUpdates: async (silent = false) => {
    await get().loadStatus();
    const { configured } = get();

    if (!api.isTauri() || !configured) {
      if (!silent) {
        set({ status: 'unconfigured', errorMessage: null });
      }
      return false;
    }

    set({ status: 'checking', errorMessage: null });
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const update = await check();
      if (update) {
        set({
          status: 'available',
          availableVersion: update.version,
          releaseDate: update.date ?? null,
          releaseNotes: update.body ?? null,
          pendingUpdate: update,
          downloadedBytes: 0,
          totalBytes: 0,
          progressPercent: 0,
        });
        return true;
      }
      set({
        status: 'up-to-date',
        availableVersion: null,
        releaseDate: null,
        releaseNotes: null,
        pendingUpdate: null,
      });
      return false;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (silent) {
        set({ status: 'idle', errorMessage: null });
      } else {
        set({ status: 'error', errorMessage: msg });
      }
      return false;
    }
  },

  downloadAndInstall: async () => {
    const update = get().pendingUpdate;
    if (!update) return;

    set({
      status: 'downloading',
      downloadedBytes: 0,
      totalBytes: 0,
      progressPercent: 0,
      errorMessage: null,
    });

    try {
      // Close aux windows, create pre-update SQLite backup, and flush WAL cleanly.
      await api.prepareForUpdate();

      let downloaded = 0;
      let total = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
          set({ totalBytes: total, downloadedBytes: 0, progressPercent: 0 });
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          const pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
          set({ downloadedBytes: downloaded, totalBytes: total, progressPercent: pct });
        } else if (event.event === 'Finished') {
          set({ progressPercent: 100 });
        }
      });

      set({ status: 'ready', progressPercent: 100 });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ status: 'error', errorMessage: msg });
    }
  },

  dismissError: () => set({ status: 'idle', errorMessage: null }),
}));
