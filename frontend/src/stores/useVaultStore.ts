import { create } from 'zustand';

import * as api from '@/lib/tauri';
import type { VaultInfo, VaultSwitchedPayload } from '@/lib/types';

interface VaultStore {
  vaults: VaultInfo[];
  activeVaultId: string;
  switching: boolean;
  hydrated: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  createVault: (args: {
    name: string;
    icon?: string;
    accentColor?: string;
    rootDir?: string;
  }) => Promise<VaultInfo | null>;
  openExistingVault: (args: {
    folderPath: string;
    name?: string;
    icon?: string;
    accentColor?: string;
  }) => Promise<VaultInfo | null>;
  updateVault: (args: {
    id: string;
    name: string;
    icon: string;
    accentColor: string;
  }) => Promise<VaultInfo | null>;
  removeVault: (id: string, deleteFiles?: boolean) => Promise<boolean>;
  switchVault: (vaultId: string) => Promise<VaultSwitchedPayload | null>;
  applySwitchedPayload: (payload: VaultSwitchedPayload) => void;
  clearError: () => void;
}

const BROWSER_FALLBACK_VAULT: VaultInfo = {
  id: 'default',
  name: 'Personal',
  icon: 'layers',
  accentColor: '#5856D6',
  rootDir: 'local://default',
  dbPath: 'OpenBoard.sqlite',
  attachmentsDir: 'attachments',
  backupsDir: 'Backups',
  lastOpenedAt: Date.now(),
  isActive: true,
  projectCount: 0,
  openTaskCount: 0,
  syncEnabled: false,
  exists: true,
};

export const useVaultStore = create<VaultStore>((set, get) => ({
  vaults: [],
  activeVaultId: 'default',
  switching: false,
  hydrated: false,
  error: null,

  hydrate: async () => {
    if (!api.isTauri()) {
      set({
        vaults: get().vaults.length > 0 ? get().vaults : [BROWSER_FALLBACK_VAULT],
        activeVaultId: get().activeVaultId || 'default',
        hydrated: true,
      });
      return;
    }
    try {
      const vaults = await api.listVaults();
      const active = vaults.find((v) => v.isActive) ?? vaults[0];
      set({
        vaults,
        activeVaultId: active?.id ?? 'default',
        hydrated: true,
        error: null,
      });
    } catch (err) {
      set({
        hydrated: true,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  createVault: async (args) => {
    set({ error: null });
    try {
      const created = await api.createVault(args);
      await get().hydrate();
      return created;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  openExistingVault: async (args) => {
    set({ error: null });
    try {
      const opened = await api.openExistingVault(args);
      await get().hydrate();
      return opened;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  updateVault: async (args) => {
    set({ error: null });
    try {
      const updated = await api.updateVault(args);
      set((state) => ({
        vaults: state.vaults.map((v) => (v.id === updated.id ? updated : v)),
      }));
      return updated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  removeVault: async (id, deleteFiles = false) => {
    set({ error: null });
    try {
      await api.removeVault(id, deleteFiles);
      await get().hydrate();
      return true;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  switchVault: async (vaultId) => {
    if (get().switching) return null;
    if (vaultId === get().activeVaultId) return null;
    set({ switching: true, error: null });
    try {
      const payload = await api.switchVault(vaultId);
      get().applySwitchedPayload(payload);
      return payload;
    } catch (err) {
      set({
        switching: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  applySwitchedPayload: (payload) => {
    set((state) => ({
      activeVaultId: payload.vaultId,
      switching: false,
      vaults: state.vaults.map((v) => ({
        ...v,
        isActive: v.id === payload.vaultId,
        name: v.id === payload.vaultId ? payload.name : v.name,
        icon: v.id === payload.vaultId ? payload.icon : v.icon,
        accentColor: v.id === payload.vaultId ? payload.accentColor : v.accentColor,
      })),
    }));
  },

  clearError: () => set({ error: null }),
}));
