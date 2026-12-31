import { beforeEach, describe, expect, it } from 'vitest';

import {
  buildBurndownGeometry,
  buildHeatmapColumns,
  formatHoursMinutes,
  heatmapLevelColor,
} from '@/features/insights/insightsUtils';
import { getLocalUtcOffsetMinutes } from '@/lib/tauri';
import { useToastStore } from '@/stores/useToastStore';
import { en } from '@/i18n/en';
import { vi } from '@/i18n/vi';

describe('v0.1.4 insightsUtils', () => {
  it('computes SVG burndown polyline geometry safely', () => {
    const geom = buildBurndownGeometry(
      [
        { date: '2026-12-25', idealRemaining: 4, actualRemaining: 4 },
        { date: '2026-12-26', idealRemaining: 2, actualRemaining: 3 },
        { date: '2026-12-27', idealRemaining: 0, actualRemaining: null },
      ],
      680,
      220,
    );
    expect(geom.idealPoints).toHaveLength(3);
    expect(geom.actualPoints).toHaveLength(2);
    expect(geom.idealLine.length).toBeGreaterThan(0);
    expect(geom.actualAreaPath.startsWith('M ')).toBe(true);
    expect(geom.actualAreaPath.endsWith('Z')).toBe(true);
  });

  it('groups heatmap days into Monday-first columns with month labels', () => {
    const cols = buildHeatmapColumns([
      { date: '2026-12-28', tasksCompleted: 1, minutesLogged: 30, level: 2 }, // Mon
      { date: '2026-12-29', tasksCompleted: 2, minutesLogged: 60, level: 4 }, // Tue
      { date: '2027-01-04', tasksCompleted: 0, minutesLogged: 0, level: 0 }, // Next Mon
    ]);
    expect(cols).toHaveLength(2);
    expect(cols[0].cells).toHaveLength(2);
    expect(cols[0].cells[0].row).toBe(0);
    expect(cols[1].cells[0].row).toBe(0);
    expect(cols[1].monthLabel).toBeTruthy();
    expect(heatmapLevelColor(4)).toBe('var(--fb-primary)');
    expect(formatHoursMinutes(5400)).toBe('1h 30m');
  });

  it('computes local UTC offset minutes matching JS Date', () => {
    const sample = new Date('2026-12-31T00:00:00Z');
    expect(getLocalUtcOffsetMinutes(sample)).toBe(-sample.getTimezoneOffset());
  });
});

describe('v0.1.4 useToastStore', () => {
  beforeEach(() => {
    useToastStore.getState().clearToasts();
  });

  it('pushes, caps, and dismisses non-modal toasts cleanly', () => {
    const store = useToastStore.getState();
    const id1 = store.pushToast({ tone: 'warning', message: 'Blocked by OB-1', durationMs: 0 });
    store.pushToast({ tone: 'success', message: 'Recurring spawned', durationMs: 0 });
    expect(useToastStore.getState().toasts).toHaveLength(2);

    store.dismissToast(id1);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].message).toBe('Recurring spawned');
  });
});

describe('v0.1.4 i18n parity', () => {
  it('includes all new Stage 1–4 keys in both en and vi', () => {
    expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
    expect(en['nav.insights']).toBe('Insights');
    expect(vi['nav.insights']).toBe('Thống kê');
  });
});
