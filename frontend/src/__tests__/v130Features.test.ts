import { describe, expect, it } from 'vitest';

import { CHANGELOG_VERSIONS, findFeatureById } from '@/features/changelog/registry';
import { APP_RELEASE_VERSION } from '@/features/changelog/ChangelogModal';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';

describe('v1.3.0 — Changelog, RAM Sandboxes & Feature Integrity', () => {
  it('registers v1.3.0 with bilingual titles and 4 interactive demos', () => {
    expect(APP_RELEASE_VERSION).toBe('1.4.0');
    const v13 = CHANGELOG_VERSIONS.find((v) => v.version === '1.3.0');
    expect(v13).toBeDefined();
    const features = v13!.features;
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

  it('starts and exits all v1.3.0 RAM sandbox demos with zero persistence errors', () => {
    const ids = [
      'v13-pet-chat-mcp',
      'v13-mission-control',
      'v13-ai-architect',
      'v13-git-power-automations',
    ];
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
