import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Blocks,
  Bot,
  Check,
  Cloud,
  Copy,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Info,
  Keyboard,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
  Zap,
} from 'lucide-react';

import { WALLPAPER_PRESETS } from '@/design-system/wallpapers';
import { useTheme } from '@/design-system/ThemeProvider';
import {
  Badge,
  Button,
  Input,
  Switch,
} from '@/design-system/primitives';
import { DesignSystemPreviewCard } from '@/features/onboarding/DesignSystemPreviewCard';
import { SUPPORTED_LOCALES, useT, type TranslationKey } from '@/i18n';
import { formatBytes, formatTimestamp } from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  BackupEntry,
  CliPathStatus,
  ColorMode,
  GlassStylePreset,
  ShortcutStatus,
  WallpaperSource,
  WorkFieldId,
} from '@/lib/types';
import { useBoardPrefsStore } from '@/stores/useBoardPrefsStore';
import { useCompanionStore } from '@/stores/useCompanionStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useUpdaterStore } from '@/stores/useUpdaterStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { AutomationsSettingsPanel } from '../automations/AutomationsSettingsPanel';
import { CompanionSettingsPanel } from '../companion/CompanionSettingsPanel';
import { ConnectorsPanel } from '../connectors/ConnectorsPanel';
import { LocalAiSettingsPanel } from '../mcp-hub/LocalAiSettingsPanel';
import { McpConfigPanel } from '../mcp-hub/McpConfigPanel';
import { LanSyncSettingsPanel } from '../lan-sync/LanSyncSettingsPanel';
import { SyncSettingsPanel } from '../sync/SyncSettingsPanel';
import { TemplatesSettingsPanel } from '../templates/TemplatesSettingsPanel';
import { AccentColorPicker } from './AccentColorPicker';
import { DataDiagnosticsPanel } from './DataDiagnosticsPanel';
import { HotkeyRecorder } from './HotkeyRecorder';
import {
  SETTINGS_CATEGORIES,
  SETTINGS_GROUPS,
  resolveSettingsCategory,
  searchSettings,
  type SettingsCategoryId,
} from './settingsRegistry';

const CATEGORY_ICONS: Record<SettingsCategoryId, typeof SettingsIcon> = {
  general: SettingsIcon,
  appearance: Palette,
  shortcuts: Keyboard,
  notifications: Bell,
  automations: Zap,
  templates: FileText,
  'aux-windows': Blocks,
  'cli-mcp': Bot,
  'local-ai': Sparkles,
  sync: Cloud,
  'lan-sync': Wifi,
  'data-backups': HardDrive,
  'updates-about': Info,
};

const WORK_FIELD_OPTIONS: { id: WorkFieldId; labelKey: TranslationKey }[] = [
  { id: 'dev', labelKey: 'workField.dev' },
  { id: 'design', labelKey: 'workField.design' },
  { id: 'business', labelKey: 'workField.business' },
  { id: 'content', labelKey: 'workField.content' },
  { id: 'pm', labelKey: 'workField.pm' },
  { id: 'personal', labelKey: 'workField.personal' },
];

function SettingRow({
  id,
  highlighted,
  title,
  description,
  stack = false,
  children,
}: {
  id: string;
  highlighted: boolean;
  title: React.ReactNode;
  description?: React.ReactNode;
  stack?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-setting-row={id}
      className={`fb-setting-row ${stack ? 'fb-setting-row-stack' : ''} ${
        highlighted ? 'fb-setting-highlight' : ''
      }`}
    >
      <div className={stack ? 'min-w-0' : 'min-w-0 flex-1'}>
        <div
          className="text-xs font-semibold"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {title}
        </div>
        {description ? (
          <p
            className="m-0 mt-0.5 text-[11px] leading-snug"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {description}
          </p>
        ) : null}
      </div>
      <div className={stack ? 'min-w-0' : 'shrink-0'}>{children}</div>
    </div>
  );
}

interface SettingsViewProps {
  initialTab?: string;
}

export function SettingsView({ initialTab }: SettingsViewProps) {
  const t = useT();

  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const profile = useSettingsStore((s) => s.profile);
  const setProfile = useSettingsStore((s) => s.setProfile);
  const accent = useSettingsStore((s) => s.accent);
  const wallpaper = useSettingsStore((s) => s.wallpaper);
  const customWallpaperDataUrl = useSettingsStore((s) => s.customWallpaperDataUrl);
  const wallpaperError = useSettingsStore((s) => s.wallpaperError);
  const setWallpaperSource = useSettingsStore((s) => s.setWallpaperSource);
  const setWallpaperPreset = useSettingsStore((s) => s.setWallpaperPreset);
  const setWallpaperSliders = useSettingsStore((s) => s.setWallpaperSliders);
  const uploadCustomWallpaper = useSettingsStore((s) => s.uploadCustomWallpaper);
  const removeCustomWallpaper = useSettingsStore((s) => s.removeCustomWallpaper);
  const liquidGlass = useSettingsStore((s) => s.liquidGlass);
  const applyGlassPreset = useSettingsStore((s) => s.applyGlassPreset);
  const setLiquidGlassValues = useSettingsStore((s) => s.setLiquidGlassValues);
  const resetLiquidGlass = useSettingsStore((s) => s.resetLiquidGlass);
  const autostart = useSettingsStore((s) => s.autostart);
  const setAutostart = useSettingsStore((s) => s.setAutostart);
  const tray = useSettingsStore((s) => s.tray);
  const setTraySettings = useSettingsStore((s) => s.setTraySettings);
  const quickCapture = useSettingsStore((s) => s.quickCapture);
  const shortcutStatus = useSettingsStore((s) => s.shortcutStatus);
  const setQuickCaptureSettings = useSettingsStore((s) => s.setQuickCaptureSettings);
  const refreshShortcutStatus = useSettingsStore((s) => s.refreshShortcutStatus);
  const notifications = useSettingsStore((s) => s.notifications);
  const setNotificationSettings = useSettingsStore((s) => s.setNotificationSettings);
  const updaterSettings = useSettingsStore((s) => s.updater);
  const setUpdaterSettings = useSettingsStore((s) => s.setUpdaterSettings);
  const widgetSettings = useSettingsStore((s) => s.widget);
  const setWidgetSettings = useSettingsStore((s) => s.setWidgetSettings);
  const deepWork = useSettingsStore((s) => s.deepWork);
  const setDeepWorkSettings = useSettingsStore((s) => s.setDeepWorkSettings);
  const ghostShortcut = useCompanionStore((s) => s.prefs.ghostShortcut);

  const updaterVersion = useUpdaterStore((s) => s.currentVersion);
  const updaterStatus = useUpdaterStore((s) => s.status);
  const updaterAvailableVersion = useUpdaterStore((s) => s.availableVersion);
  const updaterError = useUpdaterStore((s) => s.errorMessage);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const loadUpdaterStatus = useUpdaterStore((s) => s.loadStatus);

  const {
    designSystem,
    colorMode,
    resolvedTheme,
    setDesignSystem,
    setColorMode,
  } = useTheme();

  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const defaults = useBoardPrefsStore((s) => s.defaults);
  const updateDefault = useBoardPrefsStore((s) => s.updateDefault);

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(() =>
    resolveSettingsCategory(initialTab),
  );
  const [query, setQuery] = useState('');
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [cliStatus, setCliStatus] = useState<CliPathStatus | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [testingNotif, setTestingNotif] = useState(false);
  const [widgetShortcutStatus, setWidgetShortcutStatus] = useState<ShortcutStatus | null>(null);

  const paneRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveCategory(resolveSettingsCategory(initialTab));
  }, [initialTab]);

  useEffect(() => {
    setStatusMsg(null);
    void api.getCliPathStatus().then(setCliStatus);
    void api.listBackups().then(setBackups);
    void api.getWidgetShortcutStatus().then(setWidgetShortcutStatus);
    void refreshShortcutStatus();
    void loadUpdaterStatus();
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, [refreshShortcutStatus, loadUpdaterStatus]);

  const searchResults = useMemo(() => searchSettings(query, t), [query, t]);
  const activeDef = useMemo(
    () =>
      SETTINGS_CATEGORIES.find((c) => c.id === activeCategory) ??
      SETTINGS_CATEGORIES[0],
    [activeCategory],
  );

  const jumpToRow = (categoryId: SettingsCategoryId, rowId: string) => {
    setActiveCategory(categoryId);
    setHighlightedRowId(rowId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = paneRef.current?.querySelector<HTMLElement>(
          `[data-setting-row="${rowId}"]`,
        );
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRowId((prev) => (prev === rowId ? null : prev));
    }, 1500);
  };

  const handleRailKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const idx = SETTINGS_CATEGORIES.findIndex((c) => c.id === activeCategory);
    const nextIdx =
      e.key === 'ArrowDown'
        ? (idx + 1) % SETTINGS_CATEGORIES.length
        : (idx - 1 + SETTINGS_CATEGORIES.length) % SETTINGS_CATEGORIES.length;
    setActiveCategory(SETTINGS_CATEGORIES[nextIdx].id);
    paneRef.current?.scrollTo({ top: 0 });
  };

  const handleToggleAutostart = async (enabled: boolean) => {
    try {
      await setAutostart(enabled);
      setStatusMsg(enabled ? 'Enabled Launch at Startup.' : 'Disabled Launch at Startup.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSendTestNotification = async () => {
    setTestingNotif(true);
    setStatusMsg(null);
    try {
      await api.sendTestNotification();
      setStatusMsg(t('settings.testNotificationSent'));
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingNotif(false);
    }
  };

  const handlePickWallpaper = async () => {
    const source = await api.pickFile([
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
    ]);
    if (!source) return;
    const ok = await uploadCustomWallpaper(source);
    if (ok) setStatusMsg('Custom wallpaper imported into app storage.');
  };

  const handleToggleCliPath = async (enabled: boolean) => {
    try {
      const next = await api.setCliPathInstalled(enabled);
      setCliStatus(next);
      setStatusMsg(enabled ? 'Added ferroboard to User PATH.' : 'Removed from User PATH.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBackupNow = async () => {
    try {
      const entry = await api.runBackupNow(true);
      setBackups(await api.listBackups());
      setStatusMsg(`Backup created: ${entry.filename}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportJson = async () => {
    const dest = await api.saveJsonFile('FerroBoard-export.json');
    if (!dest) return;
    try {
      await api.exportJsonToFile(dest);
      setStatusMsg(`Exported to ${dest}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportJson = async (mode: 'merge' | 'replace') => {
    const source = await api.pickFile([{ name: 'JSON', extensions: ['json'] }]);
    if (!source) return;
    try {
      useUndoStore.getState().clear();
      const summary = await api.importJsonFromFile(source, mode);
      await refreshActiveProject();
      setStatusMsg(`Imported ${summary.projects} projects, ${summary.tasks} tasks (${mode}).`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportFolderBundle = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      const res = await api.exportFolderBundle(dir);
      setStatusMsg(
        t('bundle.exportSuccess', {
          projects: res.projects,
          tasks: res.tasks,
          attachments: res.attachmentsCopied,
          path: res.bundlePath,
        }),
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportFolderBundle = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    try {
      useUndoStore.getState().clear();
      const res = await api.importFolderBundle(dir, 'merge');
      await refreshActiveProject();
      setBackups(await api.listBackups());
      setStatusMsg(
        t('bundle.importSuccess', {
          projects: res.projects,
          tasks: res.tasks,
          attachments: res.attachmentsCopied,
          backup: res.backupFilename,
        }),
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const isDark = resolvedTheme === 'dark';
  const previewAccentHex = accent.mode === 'custom' ? accent.customHex : '#5856D6';
  const ActiveIcon = CATEGORY_ICONS[activeDef.id];

  return (
    <div className="fb-settings-shell">
      {/* Left Rail: Search Index + 4 Category Groups */}
      <aside className="fb-settings-rail" aria-label={t('settings.title')}>
        <div className="relative flex shrink-0 items-center">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('settings.search')}
            aria-label={t('settings.search')}
            className="fb-input h-8 w-full pl-8 pr-2.5 text-xs"
          />
        </div>

        {query.trim() ? (
          <div className="flex flex-col gap-1 overflow-y-auto" role="listbox">
            {searchResults.length === 0 ? (
              <p
                className="m-0 px-2 py-4 text-center text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('settings.searchNoResults')}
              </p>
            ) : (
              searchResults.map((item) => {
                const cat = SETTINGS_CATEGORIES.find((c) => c.id === item.categoryId);
                return (
                  <button
                    key={item.rowId}
                    type="button"
                    onClick={() => jumpToRow(item.categoryId, item.rowId)}
                    className="fb-btn flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-[var(--fb-radius-input)] border-0 px-2.5 py-2 text-left transition-colors"
                    style={{
                      background:
                        highlightedRowId === item.rowId
                          ? 'var(--fb-primary-container)'
                          : 'transparent',
                      color: 'var(--fb-on-surface)',
                    }}
                  >
                    <span className="truncate text-xs font-medium">
                      {t(item.titleKey)}
                    </span>
                    {cat ? (
                      <span
                        className="text-[10px]"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        {t(cat.titleKey)}
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <nav
            className="fb-settings-nav-groups flex flex-col gap-3"
            role="tablist"
            aria-orientation="vertical"
            onKeyDown={handleRailKeyDown}
          >
            {SETTINGS_GROUPS.map((group) => {
              const items = SETTINGS_CATEGORIES.filter((c) => c.groupId === group.id);
              return (
                <div key={group.id} className="flex shrink-0 flex-col gap-0.5">
                  <span
                    className="fb-settings-nav-group-label px-2 pb-1 text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--fb-on-surface-variant)', opacity: 0.72 }}
                  >
                    {t(group.titleKey)}
                  </span>
                  {items.map((cat) => {
                    const Icon = CATEGORY_ICONS[cat.id];
                    const selected = activeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-current={selected ? 'page' : undefined}
                        onClick={() => {
                          setActiveCategory(cat.id);
                          setStatusMsg(null);
                          paneRef.current?.scrollTo({ top: 0 });
                        }}
                        className="fb-btn flex shrink-0 cursor-pointer items-center gap-2 rounded-[var(--fb-radius-input)] border-0 px-2.5 py-1.5 text-left text-xs whitespace-nowrap transition-colors"
                        style={{
                          background: selected
                            ? 'var(--fb-nav-active-bg)'
                            : 'transparent',
                          color: selected
                            ? 'var(--fb-nav-active-fg)'
                            : 'var(--fb-on-surface-variant)',
                          fontWeight: selected ? 600 : 500,
                        }}
                      >
                        <Icon size={14} className="shrink-0" />
                        <span className="truncate">{t(cat.titleKey)}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        )}
      </aside>

      {/* Right Pane: Sticky Header + Grouped Setting Cards */}
      <div ref={paneRef} className="fb-settings-pane">
        <div className="fb-settings-pane-inner">
          <header className="fb-settings-sticky-header flex items-center gap-2.5">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: 'var(--fb-primary-container)',
                color: 'var(--fb-on-primary-container)',
              }}
            >
              <ActiveIcon size={16} />
            </span>
            <div className="min-w-0">
              <h3
                className="m-0 text-sm font-bold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {t(activeDef.titleKey)}
              </h3>
              <p
                className="m-0 text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t(activeDef.descKey)}
              </p>
            </div>
          </header>

          {statusMsg ? (
            <div
              role="status"
              className="px-3 py-2 text-xs"
              style={{
                background: 'var(--fb-primary-container)',
                color: 'var(--fb-on-primary-container)',
                borderRadius: 'var(--fb-radius-input)',
              }}
            >
              {statusMsg}
            </div>
          ) : null}

          {/* GENERAL */}
          {activeCategory === 'general' ? (
            <>
              <div className="fb-setting-group">
                <SettingRow
                  id="language"
                  highlighted={highlightedRowId === 'language'}
                  title={t('settings.language')}
                  description={t('settings.languageDesc')}
                >
                  <div className="flex gap-1.5">
                    {SUPPORTED_LOCALES.map((item) => (
                      <Button
                        key={item.code}
                        variant={locale === item.code ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setLocale(item.code)}
                      >
                        {item.nativeName}
                      </Button>
                    ))}
                  </div>
                </SettingRow>

                <SettingRow
                  id="profile"
                  highlighted={highlightedRowId === 'profile'}
                  title={t('settings.profile')}
                  description={t('settings.profileDesc')}
                  stack
                >
                  <div className="flex flex-col gap-2.5">
                    <Input
                      label={t('onboarding.displayName')}
                      placeholder={t('onboarding.displayNamePlaceholder')}
                      value={profile.displayName}
                      onChange={(e) => setProfile({ displayName: e.target.value })}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {WORK_FIELD_OPTIONS.map((opt) => (
                        <Button
                          key={opt.id}
                          variant={profile.workField === opt.id ? 'tonal' : 'secondary'}
                          size="sm"
                          onClick={() => setProfile({ workField: opt.id })}
                        >
                          {t(opt.labelKey)}
                        </Button>
                      ))}
                    </div>
                  </div>
                </SettingRow>
              </div>

              <div className="fb-setting-group">
                <SettingRow
                  id="startup-tray"
                  highlighted={highlightedRowId === 'startup-tray'}
                  title={t('settings.autostart')}
                  description={
                    autostart?.supported
                      ? t('settings.autostartDesc')
                      : t('settings.autostartUnsupported')
                  }
                >
                  <Switch
                    checked={Boolean(autostart?.enabled)}
                    disabled={!autostart?.supported}
                    onCheckedChange={(v) => void handleToggleAutostart(v)}
                  />
                </SettingRow>
                <SettingRow
                  id="tray-close"
                  highlighted={highlightedRowId === 'startup-tray'}
                  title={t('settings.minimizeToTray')}
                  description={t('settings.minimizeToTrayDesc')}
                >
                  <Switch
                    checked={tray.minimizeToTrayOnClose}
                    onCheckedChange={(v) => setTraySettings({ minimizeToTrayOnClose: v })}
                  />
                </SettingRow>
              </div>

              <div className="fb-setting-group">
                <SettingRow
                  id="board-defaults"
                  highlighted={highlightedRowId === 'board-defaults'}
                  title={t('settings.tab.board')}
                  description={t('settings.boardDefaultsDesc')}
                  stack
                >
                  <div className="flex flex-col gap-2.5">
                    <Switch
                      checked={defaults.showBacklogColumn}
                      onCheckedChange={(v) => updateDefault({ showBacklogColumn: v })}
                      label={t('settings.board.showBacklog')}
                    />
                    <Switch
                      checked={defaults.showTaskId}
                      onCheckedChange={(v) => updateDefault({ showTaskId: v })}
                      label={t('settings.board.showTaskId')}
                    />
                    <Switch
                      checked={defaults.showPriority}
                      onCheckedChange={(v) => updateDefault({ showPriority: v })}
                      label={t('settings.board.showPriority')}
                    />
                    <Switch
                      checked={defaults.showDueDate}
                      onCheckedChange={(v) => updateDefault({ showDueDate: v })}
                      label={t('settings.board.showDueDate')}
                    />
                    <Switch
                      checked={defaults.showLabels}
                      onCheckedChange={(v) => updateDefault({ showLabels: v })}
                      label={t('settings.board.showLabels')}
                    />
                    <Switch
                      checked={defaults.showModule}
                      onCheckedChange={(v) => updateDefault({ showModule: v })}
                      label={t('settings.board.showModule')}
                    />
                    <Switch
                      checked={defaults.liveMarkdownPreview}
                      onCheckedChange={(v) => updateDefault({ liveMarkdownPreview: v })}
                      label={t('settings.board.liveMarkdownPreview')}
                    />
                  </div>
                </SettingRow>
              </div>
            </>
          ) : null}

          {/* APPEARANCE */}
          {activeCategory === 'appearance' ? (
            <>
              <div className="fb-setting-group">
                <SettingRow
                  id="design-system"
                  highlighted={highlightedRowId === 'design-system'}
                  title={t('settings.designSystem')}
                  description={t('settings.designSystemDesc')}
                  stack
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <DesignSystemPreviewCard
                      kind="m3-expressive"
                      selected={designSystem === 'm3-expressive'}
                      isDark={isDark}
                      accentHex={previewAccentHex}
                      title={t('titlebar.m3')}
                      description={t('onboarding.m3Desc')}
                      onSelect={() => setDesignSystem('m3-expressive')}
                    />
                    <DesignSystemPreviewCard
                      kind="liquid-glass"
                      selected={designSystem === 'liquid-glass'}
                      isDark={isDark}
                      accentHex={previewAccentHex}
                      title={t('titlebar.glass')}
                      description={t('onboarding.glassDesc')}
                      onSelect={() => setDesignSystem('liquid-glass')}
                    />
                  </div>
                </SettingRow>

                <SettingRow
                  id="color-mode"
                  highlighted={highlightedRowId === 'color-mode'}
                  title={t('settings.colorMode')}
                >
                  <div className="flex gap-1.5">
                    {(['light', 'dark', 'system'] as ColorMode[]).map((mode) => (
                      <Button
                        key={mode}
                        variant={colorMode === mode ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setColorMode(mode)}
                      >
                        {t(`settings.colorMode.${mode}` as TranslationKey)}
                      </Button>
                    ))}
                  </div>
                </SettingRow>

                <SettingRow
                  id="accent-color"
                  highlighted={highlightedRowId === 'accent-color'}
                  title={t('accent.title')}
                  description={t('accent.desc')}
                  stack
                >
                  <AccentColorPicker />
                </SettingRow>
              </div>

              <div className="fb-setting-group">
                <SettingRow
                  id="wallpaper"
                  highlighted={highlightedRowId === 'wallpaper'}
                  title={
                    <span className="flex items-center gap-1.5">
                      <ImageIcon size={13} />
                      {t('wallpaper.title')}
                    </span>
                  }
                  description={t('wallpaper.desc')}
                  stack
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ['none', 'wallpaper.source.none'],
                          ['preset', 'wallpaper.source.preset'],
                          ['custom', 'wallpaper.source.custom'],
                        ] as [WallpaperSource, TranslationKey][]
                      ).map(([src, labelKey]) => (
                        <Button
                          key={src}
                          variant={wallpaper.source === src ? 'primary' : 'secondary'}
                          size="sm"
                          onClick={() => setWallpaperSource(src)}
                        >
                          {t(labelKey)}
                        </Button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {WALLPAPER_PRESETS.map((preset) => {
                        const active =
                          wallpaper.source === 'preset' &&
                          wallpaper.presetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setWallpaperPreset(preset.id)}
                            className="fb-btn relative flex h-14 cursor-pointer flex-col justify-end overflow-hidden p-2 text-left"
                            style={{
                              backgroundImage: isDark
                                ? preset.previewDark
                                : preset.previewLight,
                              border: active
                                ? '2px solid var(--fb-primary)'
                                : '1px solid var(--fb-outline-variant)',
                              borderRadius: 'var(--fb-radius-input)',
                            }}
                          >
                            <span
                              className="relative z-10 inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style={{
                                background: 'rgba(10, 12, 20, 0.54)',
                                color: '#FFFFFF',
                              }}
                            >
                              {active ? <Check size={10} strokeWidth={3} /> : null}
                              {t(preset.nameKey)}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {customWallpaperDataUrl ? (
                          <img
                            src={customWallpaperDataUrl}
                            alt="Custom wallpaper"
                            className="h-9 w-14 rounded-lg object-cover"
                          />
                        ) : null}
                        <span
                          className="truncate text-[11px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {wallpaper.customFile ?? t('wallpaper.customHint')}
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          variant="tonal"
                          size="sm"
                          onClick={() => void handlePickWallpaper()}
                        >
                          <Upload size={13} />
                          {wallpaper.customFile ? t('wallpaper.change') : t('wallpaper.upload')}
                        </Button>
                        {wallpaper.customFile ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void removeCustomWallpaper()}
                          >
                            <Trash2 size={13} />
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {wallpaperError ? (
                      <p className="m-0 text-xs" style={{ color: 'var(--fb-error)' }}>
                        {wallpaperError}
                      </p>
                    ) : null}

                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('wallpaper.blur')}</span>
                          <span className="tabular-nums font-semibold">{wallpaper.blurPx}px</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={40}
                          value={wallpaper.blurPx}
                          onChange={(e) => setWallpaperSliders({ blurPx: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('wallpaper.dim')}</span>
                          <span className="tabular-nums font-semibold">{wallpaper.dimPercent}%</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={80}
                          value={wallpaper.dimPercent}
                          onChange={(e) => setWallpaperSliders({ dimPercent: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('wallpaper.opacity')}</span>
                          <span className="tabular-nums font-semibold">{wallpaper.opacityPercent}%</span>
                        </span>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          value={wallpaper.opacityPercent}
                          onChange={(e) => setWallpaperSliders({ opacityPercent: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                    </div>
                  </div>
                </SettingRow>

                <SettingRow
                  id="liquid-glass"
                  highlighted={highlightedRowId === 'liquid-glass'}
                  title={
                    <span className="flex items-center gap-1.5">
                      <Sparkles size={13} />
                      {t('glass.title')}
                    </span>
                  }
                  description={t('glass.desc')}
                  stack
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex gap-1.5">
                        {(['clear', 'standard', 'tinted'] as GlassStylePreset[]).map((preset) => (
                          <Button
                            key={preset}
                            variant={liquidGlass.preset === preset ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => applyGlassPreset(preset)}
                          >
                            {t(`glass.preset.${preset}` as TranslationKey)}
                          </Button>
                        ))}
                      </div>
                      <Button variant="ghost" size="sm" onClick={resetLiquidGlass}>
                        <RotateCcw size={12} />
                        {t('glass.reset')}
                      </Button>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('glass.blur')}</span>
                          <span className="tabular-nums font-semibold">{liquidGlass.blurPx}px</span>
                        </span>
                        <input
                          type="range"
                          min={8}
                          max={40}
                          value={liquidGlass.blurPx}
                          onChange={(e) => setLiquidGlassValues({ blurPx: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('glass.opacity')}</span>
                          <span className="tabular-nums font-semibold">{liquidGlass.surfaceOpacity}%</span>
                        </span>
                        <input
                          type="range"
                          min={25}
                          max={85}
                          value={liquidGlass.surfaceOpacity}
                          onChange={(e) => setLiquidGlassValues({ surfaceOpacity: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[11px]">
                        <span className="flex justify-between">
                          <span>{t('glass.rim')}</span>
                          <span className="tabular-nums font-semibold">{liquidGlass.rimBrightness}%</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={liquidGlass.rimBrightness}
                          onChange={(e) => setLiquidGlassValues({ rimBrightness: Number(e.target.value) })}
                          className="fb-slider"
                        />
                      </label>
                    </div>
                  </div>
                </SettingRow>
              </div>
            </>
          ) : null}

          {/* SHORTCUTS */}
          {activeCategory === 'shortcuts' ? (
            <div className="fb-setting-group">
              <SettingRow
                id="shortcut-qc"
                highlighted={highlightedRowId === 'shortcut-qc'}
                title={
                  <span className="flex items-center gap-2">
                    {t('settings.quickCapture')}
                    <Badge
                      variant={
                        !quickCapture.enabled
                          ? 'outline'
                          : shortcutStatus?.registered
                            ? 'success'
                            : shortcutStatus?.error
                              ? 'danger'
                              : 'warning'
                      }
                      dot
                    >
                      {!quickCapture.enabled
                        ? t('settings.quickCaptureDisabled')
                        : shortcutStatus?.registered
                          ? t('settings.quickCaptureActive')
                          : shortcutStatus?.error
                            ? t('settings.quickCaptureConflict')
                            : t('settings.quickCaptureActive')}
                    </Badge>
                  </span>
                }
                description={t('settings.quickCaptureDesc')}
                stack
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <Switch
                      checked={quickCapture.enabled}
                      onCheckedChange={(v) => void setQuickCaptureSettings({ enabled: v })}
                      label={t('settings.quickCaptureEnabled')}
                    />
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => void api.openQuickCapture()}
                    >
                      {t('settings.quickCaptureOpenNow')}
                    </Button>
                  </div>
                  <HotkeyRecorder
                    value={quickCapture.shortcut}
                    ariaLabel={t('settings.quickCaptureShortcut')}
                    presets={['Ctrl+Shift+Space', 'Ctrl+Alt+N', 'Alt+Shift+Space']}
                    otherCombos={[
                      { label: t('settings.widgetShortcut'), combo: widgetSettings.shortcut },
                      { label: t('companion.ghostShortcut'), combo: ghostShortcut },
                    ]}
                    onApply={async (combo) => {
                      await setQuickCaptureSettings({ shortcut: combo });
                      await refreshShortcutStatus();
                    }}
                  />
                  {shortcutStatus?.error ? (
                    <p role="alert" className="m-0 text-xs" style={{ color: 'var(--fb-error)' }}>
                      {shortcutStatus.error}
                    </p>
                  ) : null}
                </div>
              </SettingRow>

              <SettingRow
                id="shortcut-widget"
                highlighted={highlightedRowId === 'shortcut-widget'}
                title={
                  <span className="flex items-center gap-2">
                    {t('settings.widgetShortcut')}
                    <Badge
                      variant={
                        !widgetSettings.shortcutEnabled
                          ? 'outline'
                          : widgetShortcutStatus?.registered
                            ? 'success'
                            : widgetShortcutStatus?.error
                              ? 'danger'
                              : 'outline'
                      }
                      dot
                    >
                      {widgetSettings.shortcutEnabled
                        ? t('settings.quickCaptureActive')
                        : t('settings.quickCaptureDisabled')}
                    </Badge>
                  </span>
                }
                description={t('settings.widgetShortcutDesc')}
                stack
              >
                <div className="flex flex-col gap-2.5">
                  <Switch
                    checked={widgetSettings.shortcutEnabled}
                    onCheckedChange={(v) => setWidgetSettings({ shortcutEnabled: v })}
                    label={t('settings.widgetShortcutEnabled')}
                  />
                  <HotkeyRecorder
                    value={widgetSettings.shortcut}
                    ariaLabel={t('settings.widgetShortcut')}
                    presets={['Ctrl+Shift+W', 'Alt+Shift+W']}
                    otherCombos={[
                      { label: t('settings.quickCapture'), combo: quickCapture.shortcut },
                      { label: t('companion.ghostShortcut'), combo: ghostShortcut },
                    ]}
                    onApply={async (combo) => {
                      setWidgetSettings({ shortcut: combo });
                      setWidgetShortcutStatus(await api.getWidgetShortcutStatus());
                    }}
                  />
                </div>
              </SettingRow>
            </div>
          ) : null}

          {/* NOTIFICATIONS */}
          {activeCategory === 'notifications' ? (
            <div className="fb-setting-group">
              <SettingRow
                id="notifications-master"
                highlighted={highlightedRowId === 'notifications-master'}
                title={t('settings.notifications')}
                description={t('settings.notificationsDesc')}
              >
                <Switch
                  checked={notifications.enabled}
                  onCheckedChange={(v) => setNotificationSettings({ enabled: v })}
                />
              </SettingRow>

              <SettingRow
                id="notifications-due"
                highlighted={highlightedRowId === 'notifications-due'}
                title={t('settings.dueDateReminder')}
                description={t('settings.dueDateReminderDesc')}
                stack
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Switch
                    checked={notifications.dueDateReminder}
                    disabled={!notifications.enabled}
                    onCheckedChange={(v) => setNotificationSettings({ dueDateReminder: v })}
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        [0, 'settings.dueDateLead.today'],
                        [24, 'settings.dueDateLead.24h'],
                        [48, 'settings.dueDateLead.48h'],
                      ] as [number, TranslationKey][]
                    ).map(([hours, labelKey]) => (
                      <Button
                        key={hours}
                        variant={notifications.dueDateLeadHours === hours ? 'tonal' : 'secondary'}
                        size="sm"
                        disabled={!notifications.enabled || !notifications.dueDateReminder}
                        onClick={() => setNotificationSettings({ dueDateLeadHours: hours })}
                      >
                        {t(labelKey)}
                      </Button>
                    ))}
                  </div>
                </div>
              </SettingRow>

              <SettingRow
                id="notifications-timer"
                highlighted={highlightedRowId === 'notifications-timer'}
                title={t('settings.timerReminder')}
                description={t('settings.timerReminderDesc')}
                stack
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Switch
                    checked={notifications.timerReminder}
                    disabled={!notifications.enabled}
                    onCheckedChange={(v) => setNotificationSettings({ timerReminder: v })}
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[30, 60, 120, 180].map((mins) => (
                      <Button
                        key={mins}
                        variant={notifications.timerThresholdMinutes === mins ? 'tonal' : 'secondary'}
                        size="sm"
                        className="tabular-nums"
                        disabled={!notifications.enabled || !notifications.timerReminder}
                        onClick={() => setNotificationSettings({ timerThresholdMinutes: mins })}
                      >
                        {mins}m
                      </Button>
                    ))}
                  </div>
                </div>
              </SettingRow>

              <SettingRow
                id="notifications-timeblock"
                highlighted={highlightedRowId === 'notifications-timeblock'}
                title={t('settings.timeBlockReminder')}
                description={t('settings.timeBlockReminderDesc')}
              >
                <Switch
                  checked={notifications.timeBlockReminder}
                  disabled={!notifications.enabled}
                  onCheckedChange={(v) => setNotificationSettings({ timeBlockReminder: v })}
                />
              </SettingRow>

              <SettingRow
                id="notifications-dnd"
                highlighted={highlightedRowId === 'notifications-dnd'}
                title={t('settings.focusDnd')}
                description={t('settings.focusDndDesc')}
              >
                <Switch
                  checked={notifications.dndDuringFocus}
                  disabled={!notifications.enabled}
                  onCheckedChange={(v) => setNotificationSettings({ dndDuringFocus: v })}
                />
              </SettingRow>

              <SettingRow
                id="notifications-test"
                highlighted={false}
                title={t('settings.sendTestNotification')}
              >
                <Button
                  variant="tonal"
                  size="sm"
                  disabled={testingNotif}
                  onClick={() => void handleSendTestNotification()}
                >
                  <Bell size={13} />
                  {t('settings.sendTestNotification')}
                </Button>
              </SettingRow>

              <SettingRow
                id="deep-work-context-tracking"
                highlighted={false}
                title={locale === 'vi' ? 'Context Tracking (Tối ưu Deep Work — Opt-in)' : 'Context Tracking (Deep Work — Opt-in)'}
                description={
                  locale === 'vi'
                    ? 'Mặc định tắt. Chỉ lưu cục bộ tên tiến trình đang active trong phiên Focus (không đọc tiêu đề cửa sổ).'
                    : 'Off by default. Stores only active process basename locally during Focus (never window titles).'
                }
              >
                <Switch
                  checked={Boolean(deepWork?.contextTrackingEnabled)}
                  onCheckedChange={(v) => setDeepWorkSettings({ contextTrackingEnabled: v })}
                />
              </SettingRow>

              <SettingRow
                id="deep-work-os-dnd"
                highlighted={false}
                title={locale === 'vi' ? 'Tự bật Windows Focus Assist (DND) khi Focus' : 'Auto-enable Windows Focus Assist (DND)'}
                description={
                  locale === 'vi'
                    ? 'Tự khôi phục trạng thái cũ khi kết thúc Focus hoặc thoát ứng dụng.'
                    : 'Safely restores previous OS state when Focus ends or the app quits.'
                }
              >
                <Switch
                  checked={Boolean(deepWork?.osFocusAssistEnabled)}
                  onCheckedChange={(v) => setDeepWorkSettings({ osFocusAssistEnabled: v })}
                />
              </SettingRow>
            </div>
          ) : null}

          {/* AUTOMATIONS */}
          {activeCategory === 'automations' ? (
            <div data-setting-row="automations-panel">
              <AutomationsSettingsPanel />
            </div>
          ) : null}

          {/* TEMPLATES */}
          {activeCategory === 'templates' ? (
            <div data-setting-row="templates-panel">
              <TemplatesSettingsPanel onStatus={setStatusMsg} />
            </div>
          ) : null}

          {/* AUX WINDOWS */}
          {activeCategory === 'aux-windows' ? (
            <>
              <div className="fb-setting-group" data-setting-row="widget-panel">
                <SettingRow
                  id="widget-toggle"
                  highlighted={highlightedRowId === 'widget-panel'}
                  title={t('widget.settingsTitle')}
                  description={t('widget.settingsDesc')}
                >
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => void api.toggleWidgetWindow()}
                  >
                    {t('widget.toggle')}
                  </Button>
                </SettingRow>
                <SettingRow
                  id="drop-shelf-toggle"
                  highlighted={false}
                  title="Liquid Glass Drop Shelf (Alt+Shift+D)"
                  description={
                    locale === 'vi'
                      ? 'Khay thả nổi mép trên màn hình, chỉ trượt xuống khi đang kéo file thật hoặc nhấn Alt+Shift+D.'
                      : 'Top-edge floating shelf shown only during real drags or Alt+Shift+D.'
                  }
                >
                  <div className="flex items-center gap-2">
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => void api.toggleDropShelf()}
                    >
                      {locale === 'vi' ? 'Hiện/Ẩn' : 'Toggle'}
                    </Button>
                    <Switch
                      checked={deepWork?.dropShelfEnabled ?? true}
                      onCheckedChange={(v) => setDeepWorkSettings({ dropShelfEnabled: v })}
                    />
                  </div>
                </SettingRow>
                <SettingRow
                  id="widget-startup"
                  highlighted={false}
                  title={t('widget.openOnStartup')}
                >
                  <Switch
                    checked={widgetSettings.openOnStartup}
                    onCheckedChange={(checked) => setWidgetSettings({ openOnStartup: checked })}
                  />
                </SettingRow>
                <SettingRow
                  id="widget-ontop"
                  highlighted={false}
                  title={t('widget.alwaysOnTop')}
                >
                  <Switch
                    checked={widgetSettings.alwaysOnTop}
                    onCheckedChange={(checked) => {
                      setWidgetSettings({ alwaysOnTop: checked });
                      void api.setWidgetAlwaysOnTop(checked);
                    }}
                  />
                </SettingRow>
                <SettingRow
                  id="widget-opacity"
                  highlighted={false}
                  title={t('widget.opacity')}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={50}
                      max={100}
                      step={2}
                      value={widgetSettings.opacityPercent}
                      onChange={(e) => setWidgetSettings({ opacityPercent: Number(e.target.value) })}
                      className="fb-slider w-32"
                    />
                    <span className="tabular-nums text-xs font-semibold">
                      {widgetSettings.opacityPercent}%
                    </span>
                  </div>
                </SettingRow>
              </div>
              <div data-setting-row="companion-panel">
                <CompanionSettingsPanel />
              </div>
            </>
          ) : null}

          {/* CLI & MCP HUB */}
          {activeCategory === 'cli-mcp' ? (
            <>
              <div className="fb-setting-group">
                <SettingRow
                  id="cli-path"
                  highlighted={highlightedRowId === 'cli-path'}
                  title={t('settings.cliPath')}
                  description={t('settings.cliPathDesc')}
                >
                  <Switch
                    checked={Boolean(cliStatus?.installed)}
                    disabled={!cliStatus?.supported}
                    onCheckedChange={(v) => void handleToggleCliPath(v)}
                  />
                </SettingRow>
                <SettingRow
                  id="mcp-config"
                  highlighted={highlightedRowId === 'mcp-config'}
                  title={t('settings.mcpCommand')}
                  stack
                >
                  <div className="flex items-center gap-2">
                    <code
                      className="flex-1 overflow-x-auto px-3 py-2 font-mono text-[11px]"
                      style={{
                        background: 'var(--fb-surface-container)',
                        borderRadius: 'var(--fb-radius-input)',
                      }}
                    >
                      {cliStatus?.mcpCommand ??
                        'claude mcp add ferroboard -- "ferroboard" mcp'}
                    </code>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(cliStatus?.mcpCommand ?? '');
                        setCopiedMcp(true);
                        window.setTimeout(() => setCopiedMcp(false), 1600);
                      }}
                    >
                      {copiedMcp ? <Check size={13} /> : <Copy size={13} />}
                      {copiedMcp ? t('common.copied') : t('common.copy')}
                    </Button>
                  </div>
                </SettingRow>
              </div>
              <McpConfigPanel onStatus={setStatusMsg} />
              <div data-setting-row="connectors-panel">
                <ConnectorsPanel />
              </div>
            </>
          ) : null}

          {/* LOCAL AI */}
          {activeCategory === 'local-ai' ? (
            <div data-setting-row="local-ai-panel">
              <LocalAiSettingsPanel />
            </div>
          ) : null}

          {/* SYNC */}
          {activeCategory === 'sync' ? (
            <div data-setting-row="sync-panel">
              <SyncSettingsPanel />
            </div>
          ) : null}

          {/* LAN SYNC & DEVICES */}
          {activeCategory === 'lan-sync' ? (
            <div data-setting-row="lan-sync-panel">
              <LanSyncSettingsPanel />
            </div>
          ) : null}

          {/* DATA & BACKUPS */}
          {activeCategory === 'data-backups' ? (
            <>
              <div className="fb-setting-group">
                <SettingRow
                  id="backups-list"
                  highlighted={highlightedRowId === 'backups-list'}
                  title={
                    <span className="flex items-center gap-2">
                      {t('settings.backupsTitle')}
                      <Badge variant="outline" className="tabular-nums">
                        {backups.length}/14
                      </Badge>
                    </span>
                  }
                  description={t('settings.backupsDesc')}
                  stack
                >
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" size="sm" onClick={() => void handleBackupNow()}>
                      {t('settings.backUpNow')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void api.openBackupsFolder()}
                    >
                      <FolderOpen size={13} />
                      {t('settings.openFolder')}
                    </Button>
                  </div>
                  {backups.length > 0 ? (
                    <ul className="m-0 mt-2 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0">
                      {backups.map((b) => (
                        <li
                          key={b.path}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                          style={{
                            background: 'var(--fb-surface-container)',
                            borderRadius: 'var(--fb-radius-badge)',
                          }}
                        >
                          <span className="truncate font-mono">{b.filename}</span>
                          <span
                            className="tabular-nums shrink-0"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {formatBytes(b.sizeBytes)} · {formatTimestamp(b.modifiedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </SettingRow>
              </div>

              <DataDiagnosticsPanel
                backups={backups}
                onBackupsChanged={setBackups}
                onStatus={setStatusMsg}
              />

              <div className="fb-setting-group">
                <SettingRow
                  id="import-export"
                  highlighted={highlightedRowId === 'import-export'}
                  title={t('settings.importExportTitle')}
                  description={t('bundle.desc')}
                  stack
                >
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void handleExportJson()}>
                      <Download size={13} />
                      {t('settings.exportJson')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleImportJson('merge')}
                    >
                      <Upload size={13} />
                      {t('settings.importMerge')}
                    </Button>
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => openOverlay({ kind: 'import-wizard' })}
                    >
                      <Upload size={13} />
                      {t('settings.importExternal')}
                    </Button>
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => void handleExportFolderBundle()}
                    >
                      <FolderOpen size={13} />
                      {t('bundle.exportBtn')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleImportFolderBundle()}
                    >
                      <Upload size={13} />
                      {t('bundle.importBtn')}
                    </Button>
                  </div>
                </SettingRow>
              </div>

              {/* Isolated Danger Zone */}
              <div
                className="fb-setting-group"
                style={{ borderColor: 'color-mix(in oklab, var(--fb-error) 35%, transparent)' }}
              >
                <SettingRow
                  id="danger-zone"
                  highlighted={false}
                  title={
                    <span style={{ color: 'var(--fb-error)' }}>
                      {t('settings.dangerZone')}
                    </span>
                  }
                  description={t('settings.dangerZoneDesc')}
                >
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => void handleImportJson('replace')}
                  >
                    <Upload size={13} />
                    {t('settings.importReplace')}
                  </Button>
                </SettingRow>
              </div>
            </>
          ) : null}

          {/* UPDATES & ABOUT */}
          {activeCategory === 'updates-about' ? (
            <>
              <div className="fb-setting-group">
                <SettingRow
                  id="updater-panel"
                  highlighted={highlightedRowId === 'updater-panel'}
                  title={
                    <span className="flex items-center gap-2">
                      {t('updater.aboutTitle')}
                      <Badge variant="accent" className="tabular-nums">
                        Ferro Board v{updaterVersion}
                      </Badge>
                    </span>
                  }
                  description={t('updater.autoCheckDesc')}
                  stack
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Switch
                      checked={updaterSettings.autoCheckOnLaunch}
                      onCheckedChange={(v) => setUpdaterSettings({ autoCheckOnLaunch: v })}
                      label={t('updater.autoCheck')}
                    />
                    <div className="flex gap-2">
                      <Button
                        variant="tonal"
                        size="sm"
                        disabled={updaterStatus === 'checking'}
                        onClick={() => void checkForUpdates(false)}
                      >
                        <RefreshCw
                          size={13}
                          className={updaterStatus === 'checking' ? 'animate-spin' : ''}
                        />
                        {updaterStatus === 'checking'
                          ? t('updater.checking')
                          : t('updater.checkNow')}
                      </Button>
                      {updaterStatus === 'available' && updaterAvailableVersion ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openOverlay({ kind: 'update-dialog' })}
                        >
                          <Download size={13} />
                          {t('updater.viewUpdate')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {updaterStatus === 'up-to-date' ? (
                    <p className="m-0 text-xs" style={{ color: 'var(--fb-success)' }}>
                      {t('updater.upToDate', { version: updaterVersion })}
                    </p>
                  ) : updaterStatus === 'unconfigured' ? (
                    <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                      {t('updater.unconfigured')}
                    </p>
                  ) : updaterStatus === 'error' && updaterError ? (
                    <p className="m-0 text-xs" style={{ color: 'var(--fb-error)' }}>
                      {t('updater.errorPrefix', { message: updaterError })}
                    </p>
                  ) : null}
                </SettingRow>

                <SettingRow
                  id="onboarding-panel"
                  highlighted={highlightedRowId === 'onboarding-panel'}
                  title={t('settings.onboarding')}
                  description={t('settings.onboardingDesc')}
                >
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => openOverlay({ kind: 'whats-new' })}
                    >
                      {t('whatsNew.openBtn')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openOverlay({ kind: 'quick-guide' })}
                    >
                      {t('settings.openQuickGuide')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openOverlay({ kind: 'onboarding' })}
                    >
                      {t('settings.runOnboardingAgain')}
                    </Button>
                  </div>
                </SettingRow>

                <SettingRow
                  id="sample-data-clear"
                  highlighted={false}
                  title={t('sample.clearTitle')}
                  description={t('sample.clearDesc')}
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void api.clearSampleData().then(async (res) => {
                        await refreshActiveProject();
                        setStatusMsg(
                          res.preservedProjects.length > 0
                            ? t('sample.clearedWithPreserved', {
                                tasks: res.deletedTasks,
                                projects: res.deletedProjects,
                                kept: res.preservedProjects.join(', '),
                              })
                            : t('sample.clearedSuccess', {
                                tasks: res.deletedTasks,
                                projects: res.deletedProjects,
                              }),
                        );
                      });
                    }}
                  >
                    <Trash2 size={13} />
                    {t('sample.clearBtn')}
                  </Button>
                </SettingRow>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
