import { describe, expect, it } from 'vitest';

import { computeLiquidGlassVars } from '@/design-system/spaceTheme';
import { buildBurndownGeometry, buildHeatmapColumns } from '@/features/insights/insightsUtils';
import { en } from '@/i18n/en';
import { vi } from '@/i18n/vi';

describe('v0.1.6 i18n parity & MCP keys', () => {
  it('keeps EN and VI keys strictly identical including new MCP and Insights keys', () => {
    expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
    expect(en['mcp.copyToml']).toBe('Copy TOML');
    expect(vi['mcp.notFound']).toBe('Chưa tìm thấy file');
    expect(en['insights.heatmapRange365']).toBe('1Y');
    expect(vi['insights.heatmapRange365']).toBe('1N');
  });
});

describe('v0.1.6 Insights O(1) lookup & indexing', () => {
  it('provides actualByDate map and yTicks in buildBurndownGeometry', () => {
    const geom = buildBurndownGeometry(
      [
        { date: '2026-12-28', idealRemaining: 5, actualRemaining: 5 },
        { date: '2026-12-29', idealRemaining: 2.5, actualRemaining: 3 },
        { date: '2026-12-30', idealRemaining: 0, actualRemaining: null },
      ],
      680,
      220,
    );
    expect(geom.yTicks[0]).toBe(0);
    expect(geom.yTicks[geom.yTicks.length - 1]).toBe(5);
    expect(geom.actualByDate['2026-12-28'].point.actualRemaining).toBe(5);
    expect(geom.actualByDate['2026-12-29'].point.actualRemaining).toBe(3);
    expect(geom.actualByDate['2026-12-30']).toBeUndefined();
  });

  it('tracks contiguous dayIndex for event-delegated heatmap hover', () => {
    const cols = buildHeatmapColumns([
      { date: '2026-12-28', tasksCompleted: 1, minutesLogged: 20, level: 1 },
      { date: '2026-12-29', tasksCompleted: 2, minutesLogged: 40, level: 2 },
      { date: '2026-12-30', tasksCompleted: 0, minutesLogged: 0, level: 0 },
    ]);
    const indices = cols.flatMap((c) => c.cells.map((cell) => cell.dayIndex));
    expect(indices).toEqual([0, 1, 2]);
  });
});

describe('v0.1.6 Liquid Glass legibility floors', () => {
  it('keeps dark modal opacity opaque enough and softens specular rim glare', () => {
    const clearDark = computeLiquidGlassVars(
      { preset: 'clear', blurPx: 14, surfaceOpacity: 36, rimBrightness: 100 },
      true,
    );
    const modalMatch = clearDark['--glass-modal-bg'].match(/,\s*([0-9.]+)\)$/);
    expect(Number(modalMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(0.8);
    expect(Number(clearDark['--glass-rim-border-alpha'])).toBeLessThanOrEqual(0.28);
    expect(Number(clearDark['--glass-rim-top-alpha'])).toBeLessThanOrEqual(0.34);
    expect(Number(clearDark['--glass-card-alpha'])).toBeGreaterThanOrEqual(0.48);
  });
});
