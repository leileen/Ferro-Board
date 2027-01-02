import { create } from 'zustand';

import * as api from '@/lib/tauri';
import type {
  LanDiagnosticsDto,
  LanSyncActivityEvent,
  LanSyncStatusDto,
  PairedDeviceDto,
} from '@/lib/types';

interface LanSyncState {
  status: LanSyncStatusDto | null;
  devices: PairedDeviceDto[];
  diagnostics: LanDiagnosticsDto | null;
  syncPulseActive: boolean;
  lastActivity: LanSyncActivityEvent | null;
  lastPairedDevice: PairedDeviceDto | null;
  loading: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  startHub: (port?: number) => Promise<void>;
  stopHub: () => Promise<void>;
  updateDeviceVaults: (deviceId: string, allowedVaultIds: string[]) => Promise<void>;
  revokeDevice: (deviceId: string) => Promise<void>;
  handleActivity: (event: LanSyncActivityEvent) => void;
  handleDevicePaired: (device: PairedDeviceDto) => void;
  clearLastPaired: () => void;
}

let pulseTimer: number | null = null;

export const useLanSyncStore = create<LanSyncState>((set, get) => ({
  status: null,
  devices: [],
  diagnostics: null,
  syncPulseActive: false,
  lastActivity: null,
  lastPairedDevice: null,
  loading: false,
  error: null,

  hydrate: async () => {
    set({ loading: true, error: null });
    try {
      const [status, devices, diagnostics] = await Promise.all([
        api.getLanSyncStatus(),
        api.listLanPairedDevices(),
        api.getLanDiagnostics(),
      ]);
      set({ status, devices, diagnostics, loading: false });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshDiagnostics: async () => {
    try {
      const diagnostics = await api.getLanDiagnostics();
      set({ diagnostics });
    } catch {
      // non-fatal
    }
  },

  startHub: async (port) => {
    set({ loading: true, error: null });
    try {
      const status = await api.startLanSyncHub(port);
      const [devices, diagnostics] = await Promise.all([
        api.listLanPairedDevices(),
        api.getLanDiagnostics(),
      ]);
      set({ status, devices, diagnostics, loading: false });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  stopHub: async () => {
    set({ loading: true, error: null });
    try {
      const status = await api.stopLanSyncHub();
      const [devices, diagnostics] = await Promise.all([
        api.listLanPairedDevices(),
        api.getLanDiagnostics(),
      ]);
      set({ status, devices, diagnostics, loading: false });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  updateDeviceVaults: async (deviceId, allowedVaultIds) => {
    await api.updateLanDeviceVaults(deviceId, allowedVaultIds);
    const devices = await api.listLanPairedDevices();
    set({ devices });
  },

  revokeDevice: async (deviceId) => {
    await api.revokeLanDevice(deviceId);
    const [status, devices] = await Promise.all([
      api.getLanSyncStatus(),
      api.listLanPairedDevices(),
    ]);
    set({ status, devices });
  },

  handleActivity: (event) => {
    set((s) => ({
      lastActivity: event,
      status: s.status
        ? {
            ...s.status,
            connectedCount: event.connectedCount,
            lastSyncAt:
              event.kind === 'delta_synced' || event.kind === 'doc_synced'
                ? event.at
                : s.status.lastSyncAt,
          }
        : s.status,
      syncPulseActive:
        event.kind === 'delta_synced' || event.kind === 'doc_synced'
          ? true
          : s.syncPulseActive,
    }));

    if (event.kind === 'delta_synced' || event.kind === 'doc_synced') {
      if (pulseTimer) window.clearTimeout(pulseTimer);
      pulseTimer = window.setTimeout(() => {
        set({ syncPulseActive: false });
      }, 1500);
    }

    if (
      event.kind === 'device_connected' ||
      event.kind === 'device_disconnected' ||
      event.kind === 'device_revoked' ||
      event.kind === 'device_paired'
    ) {
      void get().hydrate();
    }
  },

  handleDevicePaired: (device) => {
    set({ lastPairedDevice: device });
    void get().hydrate();
  },

  clearLastPaired: () => set({ lastPairedDevice: null }),
}));
