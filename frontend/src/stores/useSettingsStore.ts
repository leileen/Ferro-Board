import { create } from 'zustand';

import { GLASS_STYLE_PRESETS, isValidHex, normalizeHex } from '@/design-system/spaceTheme';
import { useLocaleStore, type Locale } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  AccentSettings,
  AppSettings,
  AutostartStatus,
  ColorMode,
  DesignSystem,
  GlassStylePreset,
  LiquidGlassSettings,
  UserProfileSettings,
  WallpaperPresetId,
  WallpaperSettings,
  WallpaperSource,
} from '@/lib/types';

const BROWSER_STORAGE_KEY = 'ferro-board.settings.v1';

export const DEFAULT_LIQUID_GLASS: LiquidGlassSettings = {
  preset: 'standard',
  blurPx: GLASS_STYLE_PRESETS.standard.blurPx,
  surfaceOpacity: GLASS_STYLE_PRESETS.standard.surfaceOpacity,
  rimBrightness: GLASS_STYLE_PRESETS.standard.rimBrightness,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  version: 1,
  onboardingCompleted: false,
  hasSeenQuickGuide: false,
  locale: 'en',
  designSystem: 'm3-expressive',
  colorMode: 'system',
  profile: {
    displayName: '',
    workField: 'dev',
  },
  accent: {
    mode: 'project',
    customHex: '#5856D6',
  },
  wallpaper: {
    source: 'none',
    presetId: 'aurora-silk',
    customFile: null,
    blurPx: 12,
    dimPercent: 20,
    opacityPercent: 85,
  },
  liquidGlass: { ...DEFAULT_LIQUID_GLASS },
};

function mergeSettings(raw?: Partial<AppSettings> | null): AppSettings {
  if (!raw) return { ...DEFAULT_APP_SETTINGS };
  return {
    version: raw.version ?? DEFAULT_APP_SETTINGS.version,
    onboardingCompleted: Boolean(raw.onboardingCompleted),
    hasSeenQuickGuide: Boolean(raw.hasSeenQuickGuide),
    locale: raw.locale === 'vi' ? 'vi' : 'en',
    designSystem:
      raw.designSystem === 'liquid-glass' ? 'liquid-glass' : 'm3-expressive',
    colorMode:
      raw.colorMode === 'light' || raw.colorMode === 'dark' || raw.colorMode === 'system'
        ? raw.colorMode
        : 'system',
    profile: {
      ...DEFAULT_APP_SETTINGS.profile,
      ...raw.profile,
    },
    accent: {
      mode: raw.accent?.mode === 'custom' ? 'custom' : 'project',
      customHex:
        raw.accent?.customHex && isValidHex(raw.accent.customHex)
          ? normalizeHex(raw.accent.customHex)
          : DEFAULT_APP_SETTINGS.accent.customHex,
    },
    wallpaper: {
      ...DEFAULT_APP_SETTINGS.wallpaper,
      ...raw.wallpaper,
      blurPx: Math.min(40, Math.max(0, raw.wallpaper?.blurPx ?? DEFAULT_APP_SETTINGS.wallpaper.blurPx)),
      dimPercent: Math.min(80, Math.max(0, raw.wallpaper?.dimPercent ?? DEFAULT_APP_SETTINGS.wallpaper.dimPercent)),
      opacityPercent: Math.min(100, Math.max(20, raw.wallpaper?.opacityPercent ?? DEFAULT_APP_SETTINGS.wallpaper.opacityPercent)),
    },
    liquidGlass: {
      preset:
        raw.liquidGlass?.preset === 'clear' ||
        raw.liquidGlass?.preset === 'tinted' ||
        raw.liquidGlass?.preset === 'standard'
          ? raw.liquidGlass.preset
          : 'standard',
      blurPx: Math.min(40, Math.max(8, raw.liquidGlass?.blurPx ?? DEFAULT_LIQUID_GLASS.blurPx)),
      surfaceOpacity: Math.min(85, Math.max(25, raw.liquidGlass?.surfaceOpacity ?? DEFAULT_LIQUID_GLASS.surfaceOpacity)),
      rimBrightness: Math.min(100, Math.max(0, raw.liquidGlass?.rimBrightness ?? DEFAULT_LIQUID_GLASS.rimBrightness)),
    },
  };
}

function readBrowserSettings(): AppSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_APP_SETTINGS };
  try {
    const raw = window.localStorage.getItem(BROWSER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    return mergeSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

let saveTimer: number | null = null;

function extractAppSettings(state: SettingsStore): AppSettings {
  return {
    version: state.version,
    onboardingCompleted: state.onboardingCompleted,
    hasSeenQuickGuide: state.hasSeenQuickGuide,
    locale: state.locale,
    designSystem: state.designSystem,
    colorMode: state.colorMode,
    profile: state.profile,
    accent: state.accent,
    wallpaper: state.wallpaper,
    liquidGlass: state.liquidGlass,
  };
}

function persistSettings(settings: AppSettings) {
  if (api.isTauri()) {
    void api.saveAppSettings(settings).catch((err) => {
      console.error('Failed to persist settings:', err);
    });
  } else if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }
}

function schedulePersist(settings: AppSettings, immediate = false) {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (immediate || typeof window === 'undefined') {
    persistSettings(settings);
    return;
  }
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persistSettings(settings);
  }, 150);
}

interface SettingsStore extends AppSettings {
  hydrated: boolean;
  customWallpaperDataUrl: string | null;
  autostart: AutostartStatus | null;
  wallpaperError: string | null;

  hydrate: () => Promise<void>;
  setLocale: (locale: Locale) => void;
  setDesignSystem: (ds: DesignSystem) => void;
  setColorMode: (mode: ColorMode) => void;
  setProfile: (patch: Partial<UserProfileSettings>) => void;
  setAccent: (patch: Partial<AccentSettings>) => void;
  completeOnboarding: () => void;
  markQuickGuideSeen: () => void;

  setWallpaperSource: (source: WallpaperSource) => void;
  setWallpaperPreset: (presetId: WallpaperPresetId) => void;
  setWallpaperSliders: (
    patch: Partial<Pick<WallpaperSettings, 'blurPx' | 'dimPercent' | 'opacityPercent'>>,
  ) => void;
  uploadCustomWallpaper: (sourcePath: string) => Promise<boolean>;
  removeCustomWallpaper: () => Promise<void>;

  applyGlassPreset: (preset: GlassStylePreset) => void;
  setLiquidGlassValues: (
    patch: Partial<Pick<LiquidGlassSettings, 'blurPx' | 'surfaceOpacity' | 'rimBrightness'>>,
  ) => void;
  resetLiquidGlass: () => void;

  setAutostart: (enabled: boolean) => Promise<AutostartStatus>;
  saveNow: () => void;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...DEFAULT_APP_SETTINGS,
  hydrated: false,
  customWallpaperDataUrl: null,
  autostart: null,
  wallpaperError: null,

  hydrate: async () => {
    if (api.isTauri()) {
      try {
        const [loaded, autostart] = await Promise.all([
          api.loadAppSettings(),
          api.getAutostartStatus(),
        ]);
        const next = mergeSettings(loaded?.settings);
        useLocaleStore.getState().syncLocale(next.locale);

        let customUrl: string | null = null;
        if (next.wallpaper.customFile) {
          try {
            customUrl = await api.readCustomWallpaper(next.wallpaper.customFile);
          } catch {
            // If file was removed externally, clear reference gracefully
            next.wallpaper = {
              ...next.wallpaper,
              customFile: null,
              source: next.wallpaper.source === 'custom' ? 'none' : next.wallpaper.source,
            };
          }
        }

        set({
          ...next,
          customWallpaperDataUrl: customUrl,
          autostart,
          hydrated: true,
        });
      } catch (err) {
        console.error('Failed to hydrate settings:', err);
        set({ hydrated: true });
      }
      return;
    }

    const browser = readBrowserSettings();
    useLocaleStore.getState().syncLocale(browser.locale);
    set({
      ...browser,
      autostart: { supported: false, enabled: false, exePath: '' },
      hydrated: true,
    });
  },

  setLocale: (locale) => {
    useLocaleStore.getState().syncLocale(locale);
    set({ locale });
    schedulePersist(extractAppSettings(get()), true);
  },

  setDesignSystem: (designSystem) => {
    set({ designSystem });
    schedulePersist(extractAppSettings(get()), true);
  },

  setColorMode: (colorMode) => {
    set({ colorMode });
    schedulePersist(extractAppSettings(get()), true);
  },

  setProfile: (patch) => {
    set((state) => ({
      profile: {
        ...state.profile,
        ...patch,
      },
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setAccent: (patch) => {
    set((state) => {
      const nextHex =
        patch.customHex !== undefined && isValidHex(patch.customHex)
          ? normalizeHex(patch.customHex)
          : state.accent.customHex;
      return {
        accent: {
          mode: patch.mode ?? state.accent.mode,
          customHex: nextHex,
        },
      };
    });
    schedulePersist(extractAppSettings(get()), true);
  },

  completeOnboarding: () => {
    set({ onboardingCompleted: true });
    schedulePersist(extractAppSettings(get()), true);
  },

  markQuickGuideSeen: () => {
    set({ hasSeenQuickGuide: true });
    schedulePersist(extractAppSettings(get()), true);
  },

  setWallpaperSource: (source) => {
    set((state) => ({
      wallpaper: { ...state.wallpaper, source },
      wallpaperError: null,
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setWallpaperPreset: (presetId) => {
    set((state) => ({
      wallpaper: {
        ...state.wallpaper,
        source: 'preset',
        presetId,
      },
      wallpaperError: null,
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setWallpaperSliders: (patch) => {
    set((state) => ({
      wallpaper: {
        ...state.wallpaper,
        blurPx:
          patch.blurPx !== undefined
            ? Math.min(40, Math.max(0, Math.round(patch.blurPx)))
            : state.wallpaper.blurPx,
        dimPercent:
          patch.dimPercent !== undefined
            ? Math.min(80, Math.max(0, Math.round(patch.dimPercent)))
            : state.wallpaper.dimPercent,
        opacityPercent:
          patch.opacityPercent !== undefined
            ? Math.min(100, Math.max(20, Math.round(patch.opacityPercent)))
            : state.wallpaper.opacityPercent,
      },
    }));
    schedulePersist(extractAppSettings(get()), false);
  },

  uploadCustomWallpaper: async (sourcePath) => {
    const previous = get().wallpaper.customFile;
    try {
      const result = await api.importCustomWallpaper(sourcePath, previous);
      set((state) => ({
        wallpaper: {
          ...state.wallpaper,
          source: 'custom',
          customFile: result.filename,
        },
        customWallpaperDataUrl: result.dataUrl,
        wallpaperError: null,
      }));
      schedulePersist(extractAppSettings(get()), true);
      return true;
    } catch (err) {
      set({ wallpaperError: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  removeCustomWallpaper: async () => {
    const filename = get().wallpaper.customFile;
    if (filename && api.isTauri()) {
      try {
        await api.deleteCustomWallpaper(filename);
      } catch (err) {
        console.error('Failed to delete custom wallpaper:', err);
      }
    }
    set((state) => ({
      wallpaper: {
        ...state.wallpaper,
        customFile: null,
        source: state.wallpaper.source === 'custom' ? 'none' : state.wallpaper.source,
      },
      customWallpaperDataUrl: null,
      wallpaperError: null,
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  applyGlassPreset: (preset) => {
    const meta = GLASS_STYLE_PRESETS[preset];
    set({
      liquidGlass: {
        preset,
        blurPx: meta.blurPx,
        surfaceOpacity: meta.surfaceOpacity,
        rimBrightness: meta.rimBrightness,
      },
    });
    schedulePersist(extractAppSettings(get()), true);
  },

  setLiquidGlassValues: (patch) => {
    set((state) => ({
      liquidGlass: {
        ...state.liquidGlass,
        blurPx:
          patch.blurPx !== undefined
            ? Math.min(40, Math.max(8, Math.round(patch.blurPx)))
            : state.liquidGlass.blurPx,
        surfaceOpacity:
          patch.surfaceOpacity !== undefined
            ? Math.min(85, Math.max(25, Math.round(patch.surfaceOpacity)))
            : state.liquidGlass.surfaceOpacity,
        rimBrightness:
          patch.rimBrightness !== undefined
            ? Math.min(100, Math.max(0, Math.round(patch.rimBrightness)))
            : state.liquidGlass.rimBrightness,
      },
    }));
    schedulePersist(extractAppSettings(get()), false);
  },

  resetLiquidGlass: () => {
    set({ liquidGlass: { ...DEFAULT_LIQUID_GLASS } });
    schedulePersist(extractAppSettings(get()), true);
  },

  setAutostart: async (enabled) => {
    const status = await api.setAutostartEnabled(enabled);
    set({ autostart: status });
    return status;
  },

  saveNow: () => {
    schedulePersist(extractAppSettings(get()), true);
  },
}));
