import { describe, expect, it } from 'vitest';

import { CHANGELOG_VERSIONS, findFeatureById } from '@/features/changelog/registry';
import { APP_RELEASE_VERSION } from '@/features/changelog/ChangelogModal';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';

describe('v1.2.0 Stage 5 — Interactive Changelog & RAM Sandbox', () => {
  it('registers v1.2.0 with bilingual titles and 4 interactive demos', () => {
    expect(APP_RELEASE_VERSION).toBe('1.4.0');
    const v12 = CHANGELOG_VERSIONS.find((v) => v.version === '1.2.0');
    expect(v12).toBeDefined();
    const features = v12!.features;
    expect(features.length).toBe(4);
    for (const f of features) {
      expect(f.title.vi.trim().length).toBeGreaterThan(0);
      expect(f.title.en.trim().length).toBeGreaterThan(0);
      expect(f.summary.vi.trim().length).toBeGreaterThan(0);
      expect(f.summary.en.trim().length).toBeGreaterThan(0);
      expect(f.demoConfig.ctaLabel.vi.trim().length).toBeGreaterThan(0);
      expect(f.demoConfig.ctaLabel.en.trim().length).toBeGreaterThan(0);
    }
  });

  it('starts and exits all v1.2.0 sandbox demos purely in RAM without errors', () => {
    const ids = ['v12-vault-switcher', 'v12-virtual-table', 'v12-notion-docs', 'v12-spatial-whiteboard'];
    for (const id of ids) {
      const feature = findFeatureById(id);
      expect(feature).toBeDefined();
      useDemoSandboxStore.getState().startDemo(feature!);
      expect(useDemoSandboxStore.getState().activeFeature?.id).toBe(id);
      useDemoSandboxStore.getState().exitDemo();
      expect(useDemoSandboxStore.getState().activeFeature).toBeNull();
    }
  });
});
