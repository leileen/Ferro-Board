import {
  Briefcase,
  Code2,
  Compass,
  Folder,
  Globe,
  Home,
  Layers,
  Rocket,
  Sparkles,
  Star,
} from 'lucide-react';

import { useFocusStore } from '@/stores/useFocusStore';
import { useVaultStore } from '@/stores/useVaultStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export const VAULT_ICON_OPTIONS = [
  { id: 'layers', icon: Layers, label: 'Layers' },
  { id: 'briefcase', icon: Briefcase, label: 'Work' },
  { id: 'home', icon: Home, label: 'Personal' },
  { id: 'code', icon: Code2, label: 'Code' },
  { id: 'rocket', icon: Rocket, label: 'Launch' },
  { id: 'sparkles', icon: Sparkles, label: 'Studio' },
  { id: 'folder', icon: Folder, label: 'Folder' },
  { id: 'globe', icon: Globe, label: 'Client' },
  { id: 'compass', icon: Compass, label: 'Explore' },
  { id: 'star', icon: Star, label: 'Focus' },
] as const;

export const VAULT_ACCENT_PRESETS = [
  '#5856D6',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
];

export function resolveVaultIcon(id: string) {
  return VAULT_ICON_OPTIONS.find((item) => item.id === id)?.icon ?? Layers;
}

/** Stops & logs any active Pomodoro session in the current Vault before switching. */
export async function switchVaultSafely(vaultId: string) {
  const focus = useFocusStore.getState();
  if (focus.status === 'running' && focus.elapsedWorkSeconds > 0 && focus.taskId) {
    try {
      await useWorkspaceStore
        .getState()
        .logTime(focus.taskId, focus.elapsedWorkSeconds, 'Pomodoro (auto-saved on Vault switch)');
    } catch {
      // non-fatal; Rust side also stops running timers
    }
  }
  if (focus.status !== 'idle') {
    focus.reset();
  }
  return useVaultStore.getState().switchVault(vaultId);
}
