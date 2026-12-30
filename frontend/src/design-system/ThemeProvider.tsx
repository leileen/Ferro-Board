import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { setWindowEffect } from '@/lib/tauri';
import type { ColorMode, DesignSystem, Project } from '@/lib/types';
import { useSettingsStore } from '@/stores/useSettingsStore';

import {
  computeLiquidGlassVars,
  computeSpaceTokens,
  computeWallpaperVars,
} from './spaceTheme';

interface ThemeContextValue {
  designSystem: DesignSystem;
  colorMode: ColorMode;
  resolvedTheme: 'light' | 'dark';
  setDesignSystem: (ds: DesignSystem) => void;
  setColorMode: (mode: ColorMode) => void;
  toggleDesignSystem: () => void;
  cycleColorMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

interface ThemeProviderProps {
  activeProject: Project | null;
  applyWindowVibrancy?: boolean;
  children: ReactNode;
}

export function ThemeProvider({
  activeProject,
  applyWindowVibrancy = true,
  children,
}: ThemeProviderProps) {
  const designSystem = useSettingsStore((s) => s.designSystem);
  const colorMode = useSettingsStore((s) => s.colorMode);
  const accent = useSettingsStore((s) => s.accent);
  const wallpaper = useSettingsStore((s) => s.wallpaper);
  const liquidGlass = useSettingsStore((s) => s.liquidGlass);
  const customWallpaperDataUrl = useSettingsStore(
    (s) => s.customWallpaperDataUrl,
  );
  const setStoreDesignSystem = useSettingsStore((s) => s.setDesignSystem);
  const setStoreColorMode = useSettingsStore((s) => s.setColorMode);

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(
    getSystemTheme,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    colorMode === 'system' ? systemTheme : colorMode;

  const setDesignSystem = useCallback(
    (next: DesignSystem) => {
      setStoreDesignSystem(next);
    },
    [setStoreDesignSystem],
  );

  const setColorMode = useCallback(
    (next: ColorMode) => {
      setStoreColorMode(next);
    },
    [setStoreColorMode],
  );

  const toggleDesignSystem = useCallback(() => {
    setStoreDesignSystem(
      designSystem === 'm3-expressive' ? 'liquid-glass' : 'm3-expressive',
    );
  }, [designSystem, setStoreDesignSystem]);

  const cycleColorMode = useCallback(() => {
    const next: ColorMode = resolvedTheme === 'light' ? 'dark' : 'light';
    setStoreColorMode(next);
  }, [resolvedTheme, setStoreColorMode]);

  const hasWallpaper =
    wallpaper.source === 'preset' ||
    (wallpaper.source === 'custom' && Boolean(customWallpaperDataUrl));

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-design-system', designSystem);
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-has-wallpaper', hasWallpaper ? 'true' : 'false');
    root.setAttribute('data-glass-preset', liquidGlass.preset);

    const isDark = resolvedTheme === 'dark';
    const spaceTokens = computeSpaceTokens(activeProject, isDark, accent);
    const glassVars = computeLiquidGlassVars(liquidGlass, isDark);
    const wallpaperVars = computeWallpaperVars(wallpaper);

    for (const [key, value] of Object.entries({
      ...spaceTokens,
      ...glassVars,
      ...wallpaperVars,
    })) {
      root.style.setProperty(key, value);
    }

    if (applyWindowVibrancy) {
      void setWindowEffect(designSystem, isDark);
    }
  }, [
    activeProject,
    accent,
    applyWindowVibrancy,
    designSystem,
    hasWallpaper,
    liquidGlass,
    resolvedTheme,
    wallpaper,
  ]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      designSystem,
      colorMode,
      resolvedTheme,
      setDesignSystem,
      setColorMode,
      toggleDesignSystem,
      cycleColorMode,
    }),
    [
      designSystem,
      colorMode,
      resolvedTheme,
      setDesignSystem,
      setColorMode,
      toggleDesignSystem,
      cycleColorMode,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
