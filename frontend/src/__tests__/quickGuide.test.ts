import { beforeEach, describe, expect, it } from 'vitest';

import { usePresentationStore } from '@/stores/usePresentationStore';
import { DEFAULT_APP_SETTINGS, useSettingsStore } from '@/stores/useSettingsStore';

describe('Quick Guide overlay mutex & settings flag', () => {
  beforeEach(() => {
    usePresentationStore.setState({ activeOverlay: null });
    useSettingsStore.setState({ ...DEFAULT_APP_SETTINGS });
  });

  it('enforces Single-Overlay Mutex when opening and replacing Quick Guide', () => {
    const store = usePresentationStore.getState();

    store.openOverlay({ kind: 'onboarding' });
    expect(usePresentationStore.getState().activeOverlay?.kind).toBe('onboarding');

    store.openOverlay({ kind: 'quick-guide' });
    expect(usePresentationStore.getState().activeOverlay?.kind).toBe('quick-guide');

    store.openOverlay({ kind: 'settings' });
    expect(usePresentationStore.getState().activeOverlay?.kind).toBe('settings');

    store.closeOverlay();
    expect(usePresentationStore.getState().activeOverlay).toBeNull();
  });

  it('defaults hasSeenQuickGuide to false and marks it seen', () => {
    expect(useSettingsStore.getState().hasSeenQuickGuide).toBe(false);

    useSettingsStore.getState().markQuickGuideSeen();
    expect(useSettingsStore.getState().hasSeenQuickGuide).toBe(true);
  });
});
