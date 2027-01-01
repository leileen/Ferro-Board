import { create } from 'zustand';

import { GLASS_STYLE_PRESETS, isValidHex, normalizeHex } from '@/design-system/spaceTheme';
import { useLocaleStore, type Locale } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  AccentSettings,
  AppSettings,
  AutostartStatus,
  ColorMode,
  DeepWorkSettings,
  DesignSystem,
  GlassStylePreset,
  LiquidGlassSettings,
  LocalAiSettings,
  NotificationSettings,
  QuickCaptureSettings,
  ShortcutStatus,
  TraySettings,
  UpdaterSettings,
  UserProfileSettings,
  WallpaperPresetId,
  WallpaperSettings,
  WallpaperSource,
  WidgetSettings,
} from '@/lib/types';

const BROWSER_STORAGE_KEY = 'ferro-board.settings.v1';

export const DEFAULT_LIQUID_GLASS: LiquidGlassSettings = {
  preset: 'standard',
  blurPx: GLASS_STYLE_PRESETS.standard.blurPx,
  surfaceOpacity: GLASS_STYLE_PRESETS.standard.surfaceOpacity,
  rimBrightness: GLASS_STYLE_PRESETS.standard.rimBrightness,
};

export const DEFAULT_DEEP_WORK: DeepWorkSettings = {
  contextTrackingEnabled: false,
  osFocusAssistEnabled: false,
  workApps: ['code.exe', 'idea64.exe', 'figma.exe', 'windowsterminal.exe', 'devenv.exe'],
  distractionApps: ['steam.exe', 'epicgameslauncher.exe', 'discord.exe'],
  dropShelfEnabled: true,
  dropShelfShortcut: 'Alt+Shift+D',
  ambientScene: 'off',
  ambientVolume: 40,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  version: 1,
  onboardingCompleted: false,
  hasSeenQuickGuide: false,
  lastSeenVersion: '',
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
  tray: {
    minimizeToTrayOnClose: true,
  },
  quickCapture: {
    enabled: true,
    shortcut: 'Ctrl+Shift+Space',
  },
  notifications: {
    enabled: true,
    dueDateReminder: true,
    dueDateLeadHours: 24,
    timerReminder: true,
    timerThresholdMinutes: 120,
    timeBlockReminder: true,
    timeBlockLeadMinutes: 5,
    dndDuringFocus: true,
  },
  updater: {
    autoCheckOnLaunch: true,
  },
  localAi: {
    enabled: false,
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    model: 'llama3.2',
    timeoutSecs: 30,
  },
  widget: {
    openOnStartup: false,
    alwaysOnTop: true,
    opacityPercent: 92,
    x: null,
    y: null,
    width: 320,
    height: 420,
    shortcutEnabled: true,
    shortcut: 'Ctrl+Shift+W',
  },
  deepWork: { ...DEFAULT_DEEP_WORK },
};

function mergeSettings(raw?: Partial<AppSettings> | null): AppSettings {
  if (!raw) return { ...DEFAULT_APP_SETTINGS };
  return {
    version: raw.version ?? DEFAULT_APP_SETTINGS.version,
    onboardingCompleted: Boolean(raw.onboardingCompleted),
    hasSeenQuickGuide: Boolean(raw.hasSeenQuickGuide),
    lastSeenVersion: typeof raw.lastSeenVersion === 'string' ? raw.lastSeenVersion : '',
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
    tray: {
      minimizeToTrayOnClose:
        raw.tray?.minimizeToTrayOnClose ??
        DEFAULT_APP_SETTINGS.tray.minimizeToTrayOnClose,
    },
    quickCapture: {
      enabled:
        raw.quickCapture?.enabled ?? DEFAULT_APP_SETTINGS.quickCapture.enabled,
      shortcut:
        typeof raw.quickCapture?.shortcut === 'string' &&
        raw.quickCapture.shortcut.trim().length > 0
          ? raw.quickCapture.shortcut.trim()
          : DEFAULT_APP_SETTINGS.quickCapture.shortcut,
    },
    notifications: {
      enabled:
        raw.notifications?.enabled ??
        DEFAULT_APP_SETTINGS.notifications.enabled,
      dueDateReminder:
        raw.notifications?.dueDateReminder ??
        DEFAULT_APP_SETTINGS.notifications.dueDateReminder,
      dueDateLeadHours:
        typeof raw.notifications?.dueDateLeadHours === 'number'
          ? Math.min(168, Math.max(0, Math.round(raw.notifications.dueDateLeadHours)))
          : DEFAULT_APP_SETTINGS.notifications.dueDateLeadHours,
      timerReminder:
        raw.notifications?.timerReminder ??
        DEFAULT_APP_SETTINGS.notifications.timerReminder,
      timerThresholdMinutes:
        typeof raw.notifications?.timerThresholdMinutes === 'number'
          ? Math.min(720, Math.max(15, Math.round(raw.notifications.timerThresholdMinutes)))
          : DEFAULT_APP_SETTINGS.notifications.timerThresholdMinutes,
      timeBlockReminder:
        raw.notifications?.timeBlockReminder ??
        DEFAULT_APP_SETTINGS.notifications.timeBlockReminder,
      timeBlockLeadMinutes:
        typeof raw.notifications?.timeBlockLeadMinutes === 'number'
          ? Math.min(60, Math.max(1, Math.round(raw.notifications.timeBlockLeadMinutes)))
          : DEFAULT_APP_SETTINGS.notifications.timeBlockLeadMinutes,
      dndDuringFocus:
        raw.notifications?.dndDuringFocus ??
        DEFAULT_APP_SETTINGS.notifications.dndDuringFocus,
    },
    updater: {
      autoCheckOnLaunch:
        raw.updater?.autoCheckOnLaunch ??
        DEFAULT_APP_SETTINGS.updater.autoCheckOnLaunch,
    },
    localAi: {
      enabled: Boolean(raw.localAi?.enabled),
      provider: raw.localAi?.provider === 'lmstudio' ? 'lmstudio' : 'ollama',
      baseUrl:
        typeof raw.localAi?.baseUrl === 'string' && raw.localAi.baseUrl.trim()
          ? raw.localAi.baseUrl.trim()
          : DEFAULT_APP_SETTINGS.localAi.baseUrl,
      model:
        typeof raw.localAi?.model === 'string' && raw.localAi.model.trim()
          ? raw.localAi.model.trim()
          : DEFAULT_APP_SETTINGS.localAi.model,
      timeoutSecs:
        typeof raw.localAi?.timeoutSecs === 'number'
          ? Math.min(180, Math.max(5, Math.round(raw.localAi.timeoutSecs)))
          : DEFAULT_APP_SETTINGS.localAi.timeoutSecs,
    },
    widget: {
      openOnStartup: Boolean(raw.widget?.openOnStartup),
      alwaysOnTop: raw.widget?.alwaysOnTop ?? DEFAULT_APP_SETTINGS.widget.alwaysOnTop,
      opacityPercent:
        typeof raw.widget?.opacityPercent === 'number'
          ? Math.min(100, Math.max(50, Math.round(raw.widget.opacityPercent)))
          : DEFAULT_APP_SETTINGS.widget.opacityPercent,
      x: typeof raw.widget?.x === 'number' ? raw.widget.x : null,
      y: typeof raw.widget?.y === 'number' ? raw.widget.y : null,
      width:
        typeof raw.widget?.width === 'number'
          ? Math.max(260, Math.round(raw.widget.width))
          : DEFAULT_APP_SETTINGS.widget.width,
      height:
        typeof raw.widget?.height === 'number'
          ? Math.max(240, Math.round(raw.widget.height))
          : DEFAULT_APP_SETTINGS.widget.height,
      shortcutEnabled:
        raw.widget?.shortcutEnabled ?? DEFAULT_APP_SETTINGS.widget.shortcutEnabled,
      shortcut:
        typeof raw.widget?.shortcut === 'string' && raw.widget.shortcut.trim()
          ? raw.widget.shortcut.trim()
          : DEFAULT_APP_SETTINGS.widget.shortcut,
    },
    deepWork: {
      contextTrackingEnabled: Boolean(raw.deepWork?.contextTrackingEnabled),
      osFocusAssistEnabled: Boolean(raw.deepWork?.osFocusAssistEnabled),
      workApps: Array.isArray(raw.deepWork?.workApps)
        ? raw.deepWork.workApps
        : [...DEFAULT_DEEP_WORK.workApps],
      distractionApps: Array.isArray(raw.deepWork?.distractionApps)
        ? raw.deepWork.distractionApps
        : [...DEFAULT_DEEP_WORK.distractionApps],
      dropShelfEnabled: raw.deepWork?.dropShelfEnabled ?? DEFAULT_DEEP_WORK.dropShelfEnabled,
      dropShelfShortcut:
        typeof raw.deepWork?.dropShelfShortcut === 'string' && raw.deepWork.dropShelfShortcut.trim()
          ? raw.deepWork.dropShelfShortcut.trim()
          : DEFAULT_DEEP_WORK.dropShelfShortcut,
      ambientScene:
        raw.deepWork?.ambientScene === 'brown' ||
        raw.deepWork?.ambientScene === 'pink' ||
        raw.deepWork?.ambientScene === 'rain' ||
        raw.deepWork?.ambientScene === 'cafe'
          ? raw.deepWork.ambientScene
          : 'off',
      ambientVolume:
        typeof raw.deepWork?.ambientVolume === 'number'
          ? Math.min(100, Math.max(0, Math.round(raw.deepWork.ambientVolume)))
          : DEFAULT_DEEP_WORK.ambientVolume,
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
    lastSeenVersion: state.lastSeenVersion,
    locale: state.locale,
    designSystem: state.designSystem,
    colorMode: state.colorMode,
    profile: state.profile,
    accent: state.accent,
    wallpaper: state.wallpaper,
    liquidGlass: state.liquidGlass,
    tray: state.tray,
    quickCapture: state.quickCapture,
    notifications: state.notifications,
    updater: state.updater,
    localAi: state.localAi,
    widget: state.widget,
    deepWork: state.deepWork,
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
  shortcutStatus: ShortcutStatus | null;
  wallpaperError: string | null;

  hydrate: () => Promise<void>;
  applyExternalSettings: (settings: AppSettings) => void;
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
  setTraySettings: (patch: Partial<TraySettings>) => void;
  setQuickCaptureSettings: (patch: Partial<QuickCaptureSettings>) => Promise<void>;
  setNotificationSettings: (patch: Partial<NotificationSettings>) => void;
  setUpdaterSettings: (patch: Partial<UpdaterSettings>) => void;
  setLastSeenVersion: (version: string) => void;
  setLocalAiSettings: (patch: Partial<LocalAiSettings>) => void;
  setWidgetSettings: (patch: Partial<WidgetSettings>) => void;
  setDeepWorkSettings: (patch: Partial<DeepWorkSettings>) => void;
  refreshShortcutStatus: () => Promise<void>;
  saveNow: () => void;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...DEFAULT_APP_SETTINGS,
  hydrated: false,
  customWallpaperDataUrl: null,
  autostart: null,
  shortcutStatus: null,
  wallpaperError: null,

  hydrate: async () => {
    if (api.isTauri()) {
      try {
        const [loaded, autostart, shortcutStatus] = await Promise.all([
          api.loadAppSettings(),
          api.getAutostartStatus(),
          api.getQuickCaptureStatus(),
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
          shortcutStatus,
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
      shortcutStatus: {
        enabled: browser.quickCapture.enabled,
        shortcut: browser.quickCapture.shortcut,
        registered: false,
        error: null,
      },
      hydrated: true,
    });
  },

  applyExternalSettings: (incoming) => {
    const next = mergeSettings(incoming);
    useLocaleStore.getState().syncLocale(next.locale);
    set({ ...next });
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

  setTraySettings: (patch) => {
    set((state) => ({
      tray: { ...state.tray, ...patch },
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setQuickCaptureSettings: async (patch) => {
    set((state) => ({
      quickCapture: {
        ...state.quickCapture,
        ...patch,
      },
    }));
    const payload = extractAppSettings(get());
    if (api.isTauri()) {
      try {
        await api.saveAppSettings(payload);
        const status = await api.getQuickCaptureStatus();
        set({ shortcutStatus: status });
      } catch (err) {
        console.error('Failed to save quick capture settings:', err);
      }
    } else {
      schedulePersist(payload, true);
    }
  },

  setNotificationSettings: (patch) => {
    set((state) => ({
      notifications: { ...state.notifications, ...patch },
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setUpdaterSettings: (patch) => {
    set((state) => ({
      updater: { ...state.updater, ...patch },
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setLastSeenVersion: (version) => {
    set({ lastSeenVersion: version });
    schedulePersist(extractAppSettings(get()), true);
  },

  setLocalAiSettings: (patch) => {
    set((state) => ({
      localAi: {
        ...state.localAi,
        ...patch,
      },
    }));
    schedulePersist(extractAppSettings(get()), true);
  },

  setWidgetSettings: (patch) => {
    set((state) => ({
      widget: {
        ...state.widget,
        ...patch,
        opacityPercent:
          patch.opacityPercent !== undefined
            ? Math.min(100, Math.max(50, Math.round(patch.opacityPercent)))
            : state.widget.opacityPercent,
      },
    }));
    schedulePersist(extractAppSettings(get()), false);
  },

  setDeepWorkSettings: (patch) => {
    set((state) => ({
      deepWork: {
        ...(state.deepWork ?? DEFAULT_DEEP_WORK),
        ...patch,
        ambientVolume:
          patch.ambientVolume !== undefined
            ? Math.min(100, Math.max(0, Math.round(patch.ambientVolume)))
            : (state.deepWork?.ambientVolume ?? DEFAULT_DEEP_WORK.ambientVolume),
      },
    }));
    schedulePersist(extractAppSettings(get()), false);
  },

  refreshShortcutStatus: async () => {
    if (!api.isTauri()) return;
    const status = await api.getQuickCaptureStatus();
    set({ shortcutStatus: status });
  },

  saveNow: () => {
    schedulePersist(extractAppSettings(get()), true);
  },
}));
