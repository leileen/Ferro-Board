import { useEffect, useState } from 'react';

import { useSettingsStore } from '@/stores/useSettingsStore';

import { createGrainDataUrl } from './spaceTheme';
import { useTheme } from './ThemeProvider';
import { getWallpaperPreset } from './wallpapers';

export function SpaceBackdrop() {
  const [grainUrl, setGrainUrl] = useState('');
  const { resolvedTheme } = useTheme();
  const wallpaper = useSettingsStore((s) => s.wallpaper);
  const customWallpaperDataUrl = useSettingsStore(
    (s) => s.customWallpaperDataUrl,
  );

  useEffect(() => {
    setGrainUrl(createGrainDataUrl());
  }, []);

  const isDark = resolvedTheme === 'dark';
  const preset = getWallpaperPreset(wallpaper.presetId);

  const wallpaperBg =
    wallpaper.source === 'custom' && customWallpaperDataUrl
      ? `url("${customWallpaperDataUrl}")`
      : wallpaper.source === 'preset'
        ? isDark
          ? preset.darkBackground
          : preset.lightBackground
        : null;

  return (
    <div
      aria-hidden="true"
      className="fb-backdrop pointer-events-none fixed inset-0 overflow-hidden"
      style={{ zIndex: 'var(--fb-z-backdrop)' }}
    >
      {/* Active Wallpaper Layer (bleed -48px so blur never reveals white/empty edges) */}
      {wallpaperBg ? (
        <>
          <div
            className="absolute"
            style={{
              inset: '-48px',
              backgroundImage: wallpaperBg,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
              filter: 'blur(var(--fb-wallpaper-blur, 0px))',
              opacity: 'var(--fb-wallpaper-opacity, 0.85)',
              transform: 'translateZ(0)',
            }}
          />
          {/* Legibility Dim / Scrim layer */}
          <div
            className="absolute inset-0"
            style={{
              background: isDark
                ? 'rgba(8, 10, 18, var(--fb-wallpaper-dim, 0.2))'
                : 'rgba(248, 250, 255, var(--fb-wallpaper-dim, 0.2))',
            }}
          />
        </>
      ) : null}

      {/* Subtle tint wash driven by project SpaceTheme mode */}
      <div
        className="fb-backdrop-wash absolute inset-0"
        style={{
          background: 'var(--space-wash-color)',
          opacity: 'var(--fb-backdrop-wash-opacity, var(--space-wash-opacity))',
        }}
      />

      {/* Rich 4-orb ambient mesh canvas (attenuated gently when wallpaper is active) */}
      <div
        className="fb-backdrop-mesh absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 62% at 10% 6%, var(--space-stop-1) 0%, transparent 66%), radial-gradient(ellipse 62% 56% at 92% 10%, var(--space-stop-2) 0%, transparent 64%), radial-gradient(ellipse 72% 60% at 54% 98%, var(--space-stop-3) 0%, transparent 68%), radial-gradient(ellipse 52% 54% at 28% 72%, var(--space-stop-4) 0%, transparent 66%)',
          opacity: 'var(--fb-backdrop-mesh-opacity, var(--space-gradient-opacity))',
          filter: 'saturate(var(--fb-backdrop-saturate, 1))',
        }}
      />

      {/* Procedural 256×256 grain tile */}
      {grainUrl ? (
        <div
          className="fb-backdrop-grain absolute inset-0"
          style={{
            backgroundImage: `url(${grainUrl})`,
            backgroundRepeat: 'repeat',
            backgroundSize: '256px 256px',
            opacity: 'var(--fb-backdrop-grain-opacity, var(--space-grain-opacity))',
          }}
        />
      ) : null}
    </div>
  );
}
