import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

describe('ReloadGuard', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      mutationLocks: {},
      pendingReload: false,
      pendingDataVersion: null,
      externalSyncCount: 0,
    });
  });

  it('defers external db:changed reloads while dragging or editing', async () => {
    const refreshSpy = vi
      .spyOn(useWorkspaceStore.getState(), 'refreshActiveProject')
      .mockResolvedValue(undefined);

    const store = useWorkspaceStore.getState();
    store.beginMutation('drag');
    expect(useWorkspaceStore.getState().isMutatingUI()).toBe(true);

    await useWorkspaceStore.getState().handleExternalDbChange(42);

    expect(refreshSpy).not.toHaveBeenCalled();
    expect(useWorkspaceStore.getState().pendingReload).toBe(true);
    expect(useWorkspaceStore.getState().pendingDataVersion).toBe(42);

    // Second concurrent lock keeps reload deferred
    store.beginMutation('text-edit');
    store.endMutation('drag');
    expect(useWorkspaceStore.getState().isMutatingUI()).toBe(true);
    expect(refreshSpy).not.toHaveBeenCalled();

    // Final lock release flushes the queued reload automatically
    store.endMutation('text-edit');
    await Promise.resolve();
    await Promise.resolve();

    expect(useWorkspaceStore.getState().isMutatingUI()).toBe(false);
    expect(useWorkspaceStore.getState().pendingReload).toBe(false);
    expect(refreshSpy).toHaveBeenCalledTimes(1);

    refreshSpy.mockRestore();
  });

  it('applies external db:changed immediately when idle', async () => {
    const refreshSpy = vi
      .spyOn(useWorkspaceStore.getState(), 'refreshActiveProject')
      .mockResolvedValue(undefined);

    await useWorkspaceStore.getState().handleExternalDbChange(7);

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().externalSyncCount).toBe(1);
    refreshSpy.mockRestore();
  });
});
