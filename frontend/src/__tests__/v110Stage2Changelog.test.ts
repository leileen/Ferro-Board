import { describe, expect, it } from 'vitest';

import {
  CHANGELOG_VERSIONS,
  findFeatureById,
  getAllInteractiveDemos,
} from '@/features/changelog/registry';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';

describe('v1.1.0 Stage 2: Interactive Changelog Registry & Ephemeral RAM Sandbox', () => {
  it('provides full VI/EN metadata and demo configs for v1.1.0 and v1.0.0', () => {
    expect(CHANGELOG_VERSIONS.length).toBeGreaterThanOrEqual(2);
    expect(CHANGELOG_VERSIONS.some((v) => v.version === '1.1.0')).toBe(true);
    const demos = getAllInteractiveDemos();
    expect(demos.length).toBeGreaterThanOrEqual(6);

    for (const feature of demos) {
      expect(feature.title.vi.trim().length).toBeGreaterThan(0);
      expect(feature.title.en.trim().length).toBeGreaterThan(0);
      expect(feature.summary.vi.trim().length).toBeGreaterThan(0);
      expect(feature.summary.en.trim().length).toBeGreaterThan(0);
      expect(feature.demoConfig.ctaLabel.vi.trim().length).toBeGreaterThan(0);
      expect(feature.demoConfig.ctaLabel.en.trim().length).toBeGreaterThan(0);
    }
  });

  it('runs ephemeral Gantt cascade + atomic undo and wipes 100% on exit', () => {
    const ganttFeature = findFeatureById('v11-gantt-cascade')!;
    expect(ganttFeature).toBeDefined();

    const store = useDemoSandboxStore.getState();
    store.startDemo(ganttFeature);

    const before = useDemoSandboxStore.getState().sandboxTasks;
    expect(before).toHaveLength(4);
    const initialDue2 = before[1].dueDate;

    useDemoSandboxStore.getState().applySandboxCascade('sb-1', 3);
    const afterCascade = useDemoSandboxStore.getState().sandboxTasks;
    expect(afterCascade[0].dueDate).not.toBe(before[0].dueDate);
    expect(afterCascade[1].dueDate).not.toBe(initialDue2);
    expect(useDemoSandboxStore.getState().sandboxUndoStack).toHaveLength(1);

    useDemoSandboxStore.getState().undoSandboxCascade();
    expect(useDemoSandboxStore.getState().sandboxTasks[1].dueDate).toBe(initialDue2);

    useDemoSandboxStore.getState().exitDemo();
    const cleaned = useDemoSandboxStore.getState();
    expect(cleaned.activeFeature).toBeNull();
    expect(cleaned.mode).toBeNull();
    expect(cleaned.sandboxTasks).toHaveLength(0);
    expect(cleaned.sandboxUndoStack).toHaveLength(0);
    expect(cleaned.sandboxEdges).toHaveLength(0);
  });

  it('handles live simulator drop events and resets cleanly', () => {
    const dropFeature = findFeatureById('v11-drop-shelf')!;
    useDemoSandboxStore.getState().startDemo(dropFeature);
    expect(useDemoSandboxStore.getState().simulatorCountdown).toBe(15);

    useDemoSandboxStore.getState().triggerSimulatedDrop('image', 'new-task');
    useDemoSandboxStore.getState().tickSimulator();
    expect(useDemoSandboxStore.getState().simulatorCountdown).toBe(14);
    expect(useDemoSandboxStore.getState().simulatorEvents).toHaveLength(1);

    useDemoSandboxStore.getState().exitDemo();
    expect(useDemoSandboxStore.getState().simulatorEvents).toHaveLength(0);
    expect(useDemoSandboxStore.getState().simulatorCountdown).toBe(0);
  });
});
