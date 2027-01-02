import { describe, expect, it } from 'vitest';

import { CHANGELOG_VERSIONS, findFeatureById } from '@/features/changelog/registry';
import { APP_RELEASE_VERSION } from '@/features/changelog/ChangelogModal';
import { searchSettings } from '@/features/settings/settingsRegistry';
import { translate } from '@/i18n';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';

describe('v1.4.0 — LAN Sync Hub Changelog, Sandbox & Settings', () => {
  it('registers v1.4.0 at the top with bilingual entries', () => {
    expect(APP_RELEASE_VERSION).toBe('1.4.0');
    expect(CHANGELOG_VERSIONS[0].version).toBe('1.4.0');
    expect(CHANGELOG_VERSIONS[0].features.length).toBeGreaterThanOrEqual(3);
    for (const f of CHANGELOG_VERSIONS[0].features) {
      expect(f.title.vi.trim().length).toBeGreaterThan(0);
      expect(f.title.en.trim().length).toBeGreaterThan(0);
      expect(f.summary.vi.trim().length).toBeGreaterThan(0);
      expect(f.summary.en.trim().length).toBeGreaterThan(0);
    }
  });

  it('opens and closes v1.4.0 LAN Sync RAM sandbox cleanly', () => {
    const feature = findFeatureById('v14-lan-sync-hub');
    expect(feature).toBeDefined();
    useDemoSandboxStore.getState().startDemo(feature!);
    expect(useDemoSandboxStore.getState().activeFeature?.id).toBe('v14-lan-sync-hub');
    useDemoSandboxStore.getState().exitDemo();
    expect(useDemoSandboxStore.getState().activeFeature).toBeNull();
  });

  it('surfaces lan-sync category via Vietnamese accent-insensitive search', () => {
    const hits = searchSettings('ghep doi qr', (k) => translate('vi', k));
    expect(hits.some((h) => h.categoryId === 'lan-sync')).toBe(true);
  });
});
