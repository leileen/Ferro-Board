import { describe, expect, it } from 'vitest';

import {
  ACCENT_PRESETS,
  GLASS_STYLE_PRESETS,
  computeGlassAccentTokens,
  computeLiquidGlassVars,
  computeM3AccentTokens,
  computeSpaceTokens,
  contrastRatio,
  mixHex,
} from '@/design-system/spaceTheme';
import { WALLPAPER_PRESETS } from '@/design-system/wallpapers';

const EXTREME_SEEDS = ['#FFFFFF', '#000000', '#FFFF00', '#00FFFF'];

describe('personalization color & contrast math', () => {
  it('provides at least 8 curated accent presets', () => {
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(8);
    const hexes = new Set(ACCENT_PRESETS.map((p) => p.hex.toUpperCase()));
    expect(hexes.size).toBe(ACCENT_PRESETS.length);
  });

  it('guarantees WCAG AA (>= 4.5:1) for M3 Expressive tokens in Light & Dark', () => {
    const seeds = [...ACCENT_PRESETS.map((p) => p.hex), ...EXTREME_SEEDS];
    for (const seed of seeds) {
      for (const isDark of [false, true]) {
        const tokens = computeM3AccentTokens(seed, isDark);
        expect(
          contrastRatio(tokens['--m3-on-primary'], tokens['--m3-primary']),
          `M3 onPrimary/primary failed for ${seed} dark=${isDark}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(
            tokens['--m3-on-primary-container'],
            tokens['--m3-primary-container'],
          ),
          `M3 onPrimaryContainer/primaryContainer failed for ${seed} dark=${isDark}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(
            tokens['--m3-on-secondary-container'],
            tokens['--m3-secondary-container'],
          ),
          `M3 onSecondaryContainer/secondaryContainer failed for ${seed} dark=${isDark}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('guarantees WCAG AA (>= 4.5:1) for Liquid Glass accent tokens in Light & Dark', () => {
    const seeds = [...ACCENT_PRESETS.map((p) => p.hex), ...EXTREME_SEEDS];
    for (const seed of seeds) {
      for (const isDark of [false, true]) {
        const tokens = computeGlassAccentTokens(seed, isDark);
        expect(
          contrastRatio(
            tokens['--glass-accent-on-primary'],
            tokens['--glass-accent-primary'],
          ),
          `Glass onPrimary/primary failed for ${seed} dark=${isDark}`,
        ).toBeGreaterThanOrEqual(4.5);

        const base = isDark ? '#1A1D28' : '#F4F6FC';
        const approxContainer = mixHex(
          base,
          tokens['--glass-accent-primary'],
          isDark ? 0.24 : 0.16,
        );
        expect(
          contrastRatio(tokens['--glass-accent-on-container'], approxContainer),
          `Glass onContainer/container failed for ${seed} dark=${isDark}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('overrides project seed when custom accent mode is active', () => {
    const custom = computeSpaceTokens(null, false, {
      mode: 'custom',
      customHex: '#10893E',
    });
    expect(custom['--space-seed']).toBe('#10893E');
    expect(custom['--m3-surface-tint']).toBe('#10893E');
    expect(custom['--glass-accent-primary']).toBeTruthy();
  });
});

describe('liquid glass presets & offline wallpapers', () => {
  it('computes distinct CSS variables for clear, standard, and tinted presets', () => {
    const clear = computeLiquidGlassVars(
      { preset: 'clear', ...GLASS_STYLE_PRESETS.clear },
      false,
    );
    const standard = computeLiquidGlassVars(
      { preset: 'standard', ...GLASS_STYLE_PRESETS.standard },
      false,
    );
    const tinted = computeLiquidGlassVars(
      { preset: 'tinted', ...GLASS_STYLE_PRESETS.tinted },
      false,
    );

    expect(Number.parseFloat(clear['--glass-bg-alpha'])).toBeLessThan(
      Number.parseFloat(standard['--glass-bg-alpha']),
    );
    expect(Number.parseFloat(standard['--glass-bg-alpha'])).toBeLessThan(
      Number.parseFloat(tinted['--glass-bg-alpha']),
    );
    expect(clear['--glass-blur']).toBe('14px');
    expect(tinted['--glass-surface-rgb']).toBe('238, 242, 252');
    expect(clear['--glass-modal-blur']).toBe('blur(36px) saturate(180%)');
    expect(clear['--glass-modal-card-bg']).toBe('rgba(255, 255, 255, 0.72)');

    const parseAlpha = (rgba: string) =>
      Number.parseFloat(rgba.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/)?.[1] ?? '0');

    expect(parseAlpha(clear['--glass-modal-bg'])).toBeGreaterThanOrEqual(0.78);
    expect(parseAlpha(standard['--glass-modal-bg'])).toBeGreaterThanOrEqual(0.84);

    const clearDark = computeLiquidGlassVars(
      { preset: 'clear', ...GLASS_STYLE_PRESETS.clear },
      true,
    );
    const standardDark = computeLiquidGlassVars(
      { preset: 'standard', ...GLASS_STYLE_PRESETS.standard },
      true,
    );
    expect(parseAlpha(clearDark['--glass-modal-bg'])).toBeGreaterThanOrEqual(0.74);
    expect(parseAlpha(standardDark['--glass-modal-bg'])).toBeGreaterThanOrEqual(0.82);
    expect(clearDark['--glass-modal-card-bg']).toBe('rgba(255, 255, 255, 0.08)');
  });

  it('keeps all 6 wallpaper presets 100% offline-first', () => {
    expect(WALLPAPER_PRESETS.length).toBe(6);
    const ids = new Set(WALLPAPER_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(6);
    for (const preset of WALLPAPER_PRESETS) {
      expect(preset.lightBackground).not.toMatch(/https?:\/\//i);
      expect(preset.darkBackground).not.toMatch(/https?:\/\//i);
      expect(preset.lightBackground).toContain('data:image/svg+xml');
      expect(preset.darkBackground).toContain('data:image/svg+xml');
    }
  });
});
