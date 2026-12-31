import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';

import { WALLPAPER_PRESETS } from '@/design-system/wallpapers';
import { useTheme } from '@/design-system/ThemeProvider';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { SUPPORTED_LOCALES, useT, type TranslationKey } from '@/i18n';
import { formatBytes, formatTimestamp } from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  BackupEntry,
  CliPathStatus,
  ColorMode,
  DesignSystem,
  GlassStylePreset,
  WallpaperSource,
  WorkFieldId,
} from '@/lib/types';
import { useBoardPrefsStore } from '@/stores/useBoardPrefsStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useUpdaterStore } from '@/stores/useUpdaterStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { AutomationsSettingsPanel } from '../automations/AutomationsSettingsPanel';
import { CompanionSettingsPanel } from '../companion/CompanionSettingsPanel';
import { ConnectorsPanel } from '../connectors/ConnectorsPanel';
import { SyncSettingsPanel } from '../sync/SyncSettingsPanel';
import { LocalAiSettingsPanel } from '../mcp-hub/LocalAiSettingsPanel';
import { McpConfigPanel } from '../mcp-hub/McpConfigPanel';
import { TemplatesSettingsPanel } from '../templates/TemplatesSettingsPanel';
import { AccentColorPicker } from './AccentColorPicker';

const WORK_FIELD_OPTIONS: { id: WorkFieldId; labelKey: TranslationKey }[] = [
  { id: 'dev', labelKey: 'workField.dev' },
  { id: 'design', labelKey: 'workField.design' },
  { id: 'business', labelKey: 'workField.business' },
  { id: 'content', labelKey: 'workField.content' },
  { id: 'pm', labelKey: 'workField.pm' },
  { id: 'personal', labelKey: 'workField.personal' },
];

export function SettingsDialog() {
  const t = useT();
  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const profile = useSettingsStore((s) => s.profile);
  const setProfile = useSettingsStore((s) => s.setProfile);
  const wallpaper = useSettingsStore((s) => s.wallpaper);
  const customWallpaperDataUrl = useSettingsStore(
    (s) => s.customWallpaperDataUrl,
  );
  const wallpaperError = useSettingsStore((s) => s.wallpaperError);
  const setWallpaperSource = useSettingsStore((s) => s.setWallpaperSource);
  const setWallpaperPreset = useSettingsStore((s) => s.setWallpaperPreset);
  const setWallpaperSliders = useSettingsStore((s) => s.setWallpaperSliders);
  const uploadCustomWallpaper = useSettingsStore(
    (s) => s.uploadCustomWallpaper,
  );
  const removeCustomWallpaper = useSettingsStore(
    (s) => s.removeCustomWallpaper,
  );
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
  const setQuickCaptureSettings = useSettingsStore(
    (s) => s.setQuickCaptureSettings,
  );
  const refreshShortcutStatus = useSettingsStore(
    (s) => s.refreshShortcutStatus,
  );
  const notifications = useSettingsStore((s) => s.notifications);
  const setNotificationSettings = useSettingsStore(
    (s) => s.setNotificationSettings,
  );
  const updaterSettings = useSettingsStore((s) => s.updater);
  const setUpdaterSettings = useSettingsStore((s) => s.setUpdaterSettings);
  const widgetSettings = useSettingsStore((s) => s.widget);
  const setWidgetSettings = useSettingsStore((s) => s.setWidgetSettings);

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

  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const defaults = useBoardPrefsStore((s) => s.defaults);
  const updateDefault = useBoardPrefsStore((s) => s.updateDefault);

  const isOpen = activeOverlay?.kind === 'settings';
  const [tab, setTab] = useState('general');
  const [query, setQuery] = useState('');
  const [cliStatus, setCliStatus] = useState<CliPathStatus | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [shortcutDraft, setShortcutDraft] = useState(quickCapture.shortcut);
  const [testingNotif, setTestingNotif] = useState(false);

  useEffect(() => {
    setShortcutDraft(quickCapture.shortcut);
  }, [quickCapture.shortcut]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeOverlay.kind === 'settings' && activeOverlay.tab) {
      setTab(activeOverlay.tab);
    }
    setStatusMsg(null);
    void api.getCliPathStatus().then(setCliStatus);
    void api.listBackups().then(setBackups);
    void refreshShortcutStatus();
    void loadUpdaterStatus();
  }, [isOpen, activeOverlay, refreshShortcutStatus, loadUpdaterStatus]);

  const normalizedQuery = query.trim().toLowerCase();
  const isHighlighted = (keywords: string) =>
    Boolean(normalizedQuery) && keywords.toLowerCase().includes(normalizedQuery);

  const handleToggleAutostart = async (enabled: boolean) => {
    try {
      await setAutostart(enabled);
      setStatusMsg(
        enabled
          ? 'Enabled Launch at Startup.'
          : 'Disabled Launch at Startup.',
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleApplyShortcut = async (shortcutValue: string) => {
    const trimmed = shortcutValue.trim();
    if (!trimmed) return;
    await setQuickCaptureSettings({ shortcut: trimmed });
    setShortcutDraft(trimmed);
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
    if (ok) {
      setStatusMsg('Custom wallpaper imported into app storage.');
    }
  };

  const handleToggleCliPath = async (enabled: boolean) => {
    try {
      const next = await api.setCliPathInstalled(enabled);
      setCliStatus(next);
      setStatusMsg(
        enabled ? 'Added ferroboard to User PATH.' : 'Removed from User PATH.',
      );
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
      setStatusMsg(
        `Imported ${summary.projects} projects, ${summary.tasks} tasks (${mode}).`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportExternal = () => {
    openOverlay({ kind: 'import-wizard' });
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

  const highlightStyle = (match: boolean): React.CSSProperties =>
    match
      ? {
          borderColor: 'var(--fb-primary)',
          boxShadow: '0 0 0 2px var(--fb-focus-ring-soft)',
        }
      : {};

  const isDark = resolvedTheme === 'dark';

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('settings.title')}
      maxWidth="58rem"
    >
      <div className="flex flex-col gap-4">
        <div className="relative flex items-center">
          <Search
            size={14}
            className="pointer-events-none absolute left-3"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          />
          <input
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              const q = next.toLowerCase();
              if (
                q.includes('path') ||
                q.includes('mcp') ||
                q.includes('cli') ||
                q.includes('codex') ||
                q.includes('antigravity') ||
                q.includes('zed') ||
                q.includes('cline') ||
                q.includes('roo') ||
                q.includes('cursor') ||
                q.includes('windsurf')
              )
                setTab('cli');
              else if (
                q.includes('ollama') ||
                q.includes('lm studio') ||
                q.includes('local ai') ||
                q.includes('llm')
              )
                setTab('local-ai');
              else if (
                q.includes('backup') ||
                q.includes('export') ||
                q.includes('import') ||
                q.includes('csv')
              )
                setTab('backups');
              else if (q.includes('connector') || q.includes('keychain'))
                setTab('connectors');
              else if (
                q.includes('glass') ||
                q.includes('material') ||
                q.includes('dark') ||
                q.includes('theme') ||
                q.includes('accent') ||
                q.includes('color') ||
                q.includes('wallpaper') ||
                q.includes('blur') ||
                q.includes('background') ||
                q.includes('hình nền') ||
                q.includes('màu')
              )
                setTab('appearance');
              else if (
                q.includes('profile') ||
                q.includes('name') ||
                q.includes('startup') ||
                q.includes('autostart') ||
                q.includes('khởi động') ||
                q.includes('onboarding') ||
                q.includes('guide') ||
                q.includes('hướng dẫn') ||
                q.includes('tray') ||
                q.includes('khay') ||
                q.includes('quick capture') ||
                q.includes('shortcut') ||
                q.includes('phím tắt') ||
                q.includes('notif') ||
                q.includes('reminder') ||
                q.includes('timer') ||
                q.includes('thông báo') ||
                q.includes('nhắc')
              )
                setTab('general');
              else if (
                q.includes('template') ||
                q.includes('mẫu')
              )
                setTab('templates');
              else if (
                q.includes('companion') ||
                q.includes('pet') ||
                q.includes('orb') ||
                q.includes('bot') ||
                q.includes('cat') ||
                q.includes('persona') ||
                q.includes('ghost') ||
                q.includes('peek') ||
                q.includes('trợ lý') ||
                q.includes('bóng ma')
              )
                setTab('companion');
              else if (
                q.includes('board') ||
                q.includes('backlog') ||
                q.includes('density')
              )
                setTab('board');
            }}
            placeholder={t('settings.search')}
            className="fb-input h-9 w-full pl-9 pr-3 text-sm"
          />
        </div>

        {statusMsg ? (
          <div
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

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList wrap className="flex w-full">
            <TabsTrigger value="general">{t('settings.tab.general')}</TabsTrigger>
            <TabsTrigger value="appearance">
              {t('settings.tab.appearance')}
            </TabsTrigger>
            <TabsTrigger value="board">{t('settings.tab.board')}</TabsTrigger>
            <TabsTrigger value="connectors">
              {t('settings.tab.connectors')}
            </TabsTrigger>
            <TabsTrigger value="cli">{t('settings.tab.cli')}</TabsTrigger>
            <TabsTrigger value="local-ai">{t('settings.tab.localAi')}</TabsTrigger>
            <TabsTrigger value="companion">{t('settings.tab.companion')}</TabsTrigger>
            <TabsTrigger value="templates">{t('settings.tab.templates')}</TabsTrigger>
            <TabsTrigger value="automations">{t('settings.tab.automations')}</TabsTrigger>
            <TabsTrigger value="sync">{t('settings.tab.sync')}</TabsTrigger>
            <TabsTrigger value="backups">{t('settings.tab.backups')}</TabsTrigger>
          </TabsList>

          <div className="max-h-[58vh] overflow-y-auto pt-3 pr-1 pb-4">
            {/* General */}
            <TabsContent value="general" className="mt-0 flex flex-col gap-3">
              <Card
                style={highlightStyle(
                  isHighlighted('language locale vietnamese english ngôn ngữ'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.language')}</CardTitle>
                  <CardDescription>{t('settings.languageDesc')}</CardDescription>
                </CardHeader>
                <div className="flex gap-2">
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
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('profile name workspace field tên lĩnh vực'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.profile')}</CardTitle>
                  <CardDescription>{t('settings.profileDesc')}</CardDescription>
                </CardHeader>
                <div className="flex flex-col gap-3">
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
                        variant={
                          profile.workField === opt.id ? 'tonal' : 'secondary'
                        }
                        size="sm"
                        onClick={() => setProfile({ workField: opt.id })}
                      >
                        {t(opt.labelKey)}
                      </Button>
                    ))}
                  </div>
                </div>
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('startup autostart windows login tray khay close khởi động'),
                )}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <CardTitle>{t('settings.autostart')}</CardTitle>
                      <CardDescription>
                        {autostart?.supported
                          ? t('settings.autostartDesc')
                          : t('settings.autostartUnsupported')}
                      </CardDescription>
                    </div>
                    <Switch
                      checked={Boolean(autostart?.enabled)}
                      disabled={!autostart?.supported}
                      onCheckedChange={(v) => void handleToggleAutostart(v)}
                    />
                  </div>
                  <div
                    className="flex items-center justify-between gap-4 pt-3"
                    style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
                  >
                    <div className="min-w-0">
                      <CardTitle>{t('settings.minimizeToTray')}</CardTitle>
                      <CardDescription>
                        {t('settings.minimizeToTrayDesc')}
                      </CardDescription>
                    </div>
                    <Switch
                      checked={tray.minimizeToTrayOnClose}
                      onCheckedChange={(v) =>
                        setTraySettings({ minimizeToTrayOnClose: v })
                      }
                    />
                  </div>
                </div>
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('quick capture shortcut hotkey phím tắt thêm nhanh ctrl shift space'),
                )}
              >
                <CardHeader className="mb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Zap size={14} />
                      {t('settings.quickCapture')}
                    </CardTitle>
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
                  </div>
                  <CardDescription>{t('settings.quickCaptureDesc')}</CardDescription>
                </CardHeader>

                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs font-medium" style={{ color: 'var(--fb-on-surface)' }}>
                      {t('settings.quickCaptureEnabled')}
                    </span>
                    <Switch
                      checked={quickCapture.enabled}
                      onCheckedChange={(v) =>
                        void setQuickCaptureSettings({ enabled: v })
                      }
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {['Ctrl+Shift+Space', 'Ctrl+Alt+N', 'Alt+Shift+Space'].map(
                      (preset) => (
                        <Button
                          key={preset}
                          variant={
                            quickCapture.shortcut === preset
                              ? 'tonal'
                              : 'secondary'
                          }
                          size="sm"
                          className="font-mono text-[11px]"
                          onClick={() => void handleApplyShortcut(preset)}
                        >
                          {preset}
                        </Button>
                      ),
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleApplyShortcut(shortcutDraft);
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <div className="relative flex min-w-[12rem] flex-1 items-center">
                      <Keyboard
                        size={13}
                        className="pointer-events-none absolute left-2.5"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      />
                      <input
                        value={shortcutDraft}
                        onChange={(e) => setShortcutDraft(e.target.value)}
                        aria-label={t('settings.quickCaptureShortcut')}
                        placeholder="Ctrl+Shift+Space"
                        className="fb-input h-8 w-full pl-8 pr-2.5 font-mono text-xs"
                      />
                    </div>
                    <Button variant="secondary" size="sm" type="submit">
                      {t('settings.quickCaptureApply')}
                    </Button>
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => void api.openQuickCapture()}
                    >
                      {t('settings.quickCaptureOpenNow')}
                    </Button>
                  </form>

                  {shortcutStatus?.error ? (
                    <p
                      role="alert"
                      className="m-0 text-xs"
                      style={{ color: 'var(--fb-error)' }}
                    >
                      {shortcutStatus.error}
                    </p>
                  ) : null}
                </div>
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('notification desktop toast reminder due date timer thông báo nhắc hẹn'),
                )}
              >
                <CardHeader className="mb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Bell size={14} />
                      {t('settings.notifications')}
                    </CardTitle>
                    <Switch
                      checked={notifications.enabled}
                      onCheckedChange={(v) =>
                        setNotificationSettings({ enabled: v })
                      }
                    />
                  </div>
                  <CardDescription>{t('settings.notificationsDesc')}</CardDescription>
                </CardHeader>

                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="m-0 text-xs font-medium" style={{ color: 'var(--fb-on-surface)' }}>
                          {t('settings.dueDateReminder')}
                        </p>
                        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                          {t('settings.dueDateReminderDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={notifications.dueDateReminder}
                        disabled={!notifications.enabled}
                        onCheckedChange={(v) =>
                          setNotificationSettings({ dueDateReminder: v })
                        }
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                        {t('settings.dueDateLead')}:
                      </span>
                      {(
                        [
                          [0, 'settings.dueDateLead.today'],
                          [24, 'settings.dueDateLead.24h'],
                          [48, 'settings.dueDateLead.48h'],
                        ] as [number, TranslationKey][]
                      ).map(([hours, labelKey]) => (
                        <Button
                          key={hours}
                          variant={
                            notifications.dueDateLeadHours === hours
                              ? 'tonal'
                              : 'secondary'
                          }
                          size="sm"
                          disabled={
                            !notifications.enabled ||
                            !notifications.dueDateReminder
                          }
                          onClick={() =>
                            setNotificationSettings({ dueDateLeadHours: hours })
                          }
                        >
                          {t(labelKey)}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div
                    className="flex flex-col gap-2 pt-3"
                    style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="m-0 text-xs font-medium" style={{ color: 'var(--fb-on-surface)' }}>
                          {t('settings.timerReminder')}
                        </p>
                        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                          {t('settings.timerReminderDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={notifications.timerReminder}
                        disabled={!notifications.enabled}
                        onCheckedChange={(v) =>
                          setNotificationSettings({ timerReminder: v })
                        }
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                        {t('settings.timerThreshold')}:
                      </span>
                      {[30, 60, 120, 180].map((mins) => (
                        <Button
                          key={mins}
                          variant={
                            notifications.timerThresholdMinutes === mins
                              ? 'tonal'
                              : 'secondary'
                          }
                          size="sm"
                          className="tabular-nums"
                          disabled={
                            !notifications.enabled ||
                            !notifications.timerReminder
                          }
                          onClick={() =>
                            setNotificationSettings({
                              timerThresholdMinutes: mins,
                            })
                          }
                        >
                          {mins}m
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end pt-2"
                    style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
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
                  </div>
                </div>
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('welcome onboarding sample guide quick hướng dẫn'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.onboarding')}</CardTitle>
                  <CardDescription>{t('settings.onboardingDesc')}</CardDescription>
                </CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="tonal"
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
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('update version about github release cập nhật phiên bản'),
                )}
              >
                <CardHeader className="mb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <RefreshCw size={14} />
                      {t('updater.aboutTitle')}
                    </CardTitle>
                    <Badge variant="accent" className="tabular-nums">
                      Ferro Board v{updaterVersion}
                    </Badge>
                  </div>
                  <CardDescription>{t('updater.autoCheckDesc')}</CardDescription>
                </CardHeader>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-4">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {t('updater.autoCheck')}
                    </span>
                    <Switch
                      checked={updaterSettings.autoCheckOnLaunch}
                      onCheckedChange={(v) =>
                        setUpdaterSettings({ autoCheckOnLaunch: v })
                      }
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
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

                  {updaterStatus === 'up-to-date' ? (
                    <p
                      className="m-0 text-xs"
                      style={{ color: 'var(--fb-success)' }}
                    >
                      {t('updater.upToDate', { version: updaterVersion })}
                    </p>
                  ) : updaterStatus === 'available' && updaterAvailableVersion ? (
                    <p
                      className="m-0 text-xs font-medium"
                      style={{ color: 'var(--fb-primary)' }}
                    >
                      {t('updater.availableShort', {
                        version: updaterAvailableVersion,
                      })}
                    </p>
                  ) : updaterStatus === 'unconfigured' ? (
                    <p
                      className="m-0 text-xs"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('updater.unconfigured')}
                    </p>
                  ) : updaterStatus === 'error' && updaterError ? (
                    <p
                      className="m-0 text-xs"
                      style={{ color: 'var(--fb-error)' }}
                    >
                      {t('updater.errorPrefix', { message: updaterError })}
                    </p>
                  ) : null}
                </div>
              </Card>

              {/* Floating Desktop Widget */}
              <Card
                style={highlightStyle(
                  isHighlighted('widget floating desktop always on top opacity'),
                )}
              >
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle>{t('widget.settingsTitle')}</CardTitle>
                      <CardDescription>{t('widget.settingsDesc')}</CardDescription>
                    </div>
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => void api.toggleWidgetWindow()}
                    >
                      {t('widget.toggle')}
                    </Button>
                  </div>
                </CardHeader>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs font-medium" style={{ color: 'var(--fb-on-surface)' }}>
                      {t('widget.openOnStartup')}
                    </div>
                    <Switch
                      checked={widgetSettings.openOnStartup}
                      onCheckedChange={(checked) =>
                        setWidgetSettings({ openOnStartup: checked })
                      }
                      aria-label={t('widget.openOnStartup')}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs font-medium" style={{ color: 'var(--fb-on-surface)' }}>
                      {t('widget.alwaysOnTop')}
                    </div>
                    <Switch
                      checked={widgetSettings.alwaysOnTop}
                      onCheckedChange={(checked) => {
                        setWidgetSettings({ alwaysOnTop: checked });
                        void api.setWidgetAlwaysOnTop(checked);
                      }}
                      aria-label={t('widget.alwaysOnTop')}
                    />
                  </div>
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="flex items-center justify-between" style={{ color: 'var(--fb-on-surface-variant)' }}>
                      <span>{t('widget.opacity')}</span>
                      <span className="tabular-nums font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                        {widgetSettings.opacityPercent}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={50}
                      max={100}
                      step={2}
                      value={widgetSettings.opacityPercent}
                      onChange={(e) =>
                        setWidgetSettings({ opacityPercent: Number(e.target.value) })
                      }
                      className="fb-slider"
                    />
                  </label>
                </div>
              </Card>
            </TabsContent>

            {/* Appearance */}
            <TabsContent value="appearance" className="mt-0 flex flex-col gap-3">
              <Card
                style={highlightStyle(
                  isHighlighted('design system material expressive liquid glass theme'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.designSystem')}</CardTitle>
                  <CardDescription>{t('settings.designSystemDesc')}</CardDescription>
                </CardHeader>
                <div className="flex flex-wrap gap-2">
                  {(['m3-expressive', 'liquid-glass'] as DesignSystem[]).map(
                    (ds) => (
                      <Button
                        key={ds}
                        variant={designSystem === ds ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setDesignSystem(ds)}
                      >
                        {ds === 'm3-expressive'
                          ? t('titlebar.m3')
                          : t('titlebar.glass')}
                      </Button>
                    ),
                  )}
                </div>
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('color mode light dark system sáng tối'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.colorMode')}</CardTitle>
                </CardHeader>
                <div className="flex flex-wrap gap-2">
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
              </Card>

              {/* Accent Color System */}
              <Card
                style={highlightStyle(
                  isHighlighted('accent color seed hex palette màu nhấn'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>{t('accent.title')}</CardTitle>
                  <CardDescription>{t('accent.desc')}</CardDescription>
                </CardHeader>
                <AccentColorPicker />
              </Card>

              {/* Background & Wallpaper */}
              <Card
                style={highlightStyle(
                  isHighlighted('background wallpaper blur dim opacity image hình nền mờ'),
                )}
              >
                <CardHeader className="mb-3">
                  <CardTitle className="flex items-center gap-2">
                    <ImageIcon size={14} />
                    {t('wallpaper.title')}
                  </CardTitle>
                  <CardDescription>{t('wallpaper.desc')}</CardDescription>
                </CardHeader>

                <div className="flex flex-col gap-4">
                  {/* Source Tabs */}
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

                  {/* 6 Offline Presets Grid */}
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
                          className="fb-btn relative flex h-16 cursor-pointer flex-col justify-end overflow-hidden p-2 text-left"
                          style={{
                            backgroundImage: isDark
                              ? preset.previewDark
                              : preset.previewLight,
                            border: active
                              ? '2px solid var(--fb-primary)'
                              : '1px solid var(--fb-outline-variant)',
                            borderRadius: 'var(--fb-radius-input)',
                            boxShadow: active
                              ? '0 0 0 2px var(--fb-focus-ring-soft)'
                              : undefined,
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

                  {/* Custom Wallpaper Upload */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                    style={{
                      background: 'var(--fb-surface-container)',
                      borderRadius: 'var(--fb-radius-input)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {customWallpaperDataUrl ? (
                        <img
                          src={customWallpaperDataUrl}
                          alt="Custom wallpaper preview"
                          className="h-10 w-16 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg"
                          style={{
                            background: 'var(--fb-surface-container-highest)',
                            color: 'var(--fb-on-surface-variant)',
                          }}
                        >
                          <ImageIcon size={16} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p
                          className="m-0 truncate text-xs font-medium"
                          style={{ color: 'var(--fb-on-surface)' }}
                        >
                          {wallpaper.customFile ?? t('wallpaper.source.custom')}
                        </p>
                        <p
                          className="m-0 text-[11px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {t('wallpaper.customHint')}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() => void handlePickWallpaper()}
                      >
                        <Upload size={13} />
                        {wallpaper.customFile
                          ? t('wallpaper.change')
                          : t('wallpaper.upload')}
                      </Button>
                      {wallpaper.customFile ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void removeCustomWallpaper()}
                        >
                          <Trash2 size={13} />
                          {t('wallpaper.remove')}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {wallpaperError ? (
                    <p
                      className="m-0 text-xs"
                      style={{ color: 'var(--fb-error)' }}
                    >
                      {wallpaperError}
                    </p>
                  ) : null}

                  {/* Real-time Sliders */}
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="wp-blur-slider"
                          style={{ color: 'var(--fb-on-surface)' }}
                        >
                          {t('wallpaper.blur')}
                        </label>
                        <Badge variant="outline" className="tabular-nums">
                          {wallpaper.blurPx}px
                        </Badge>
                      </div>
                      <input
                        id="wp-blur-slider"
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={wallpaper.blurPx}
                        onChange={(e) =>
                          setWallpaperSliders({ blurPx: Number(e.target.value) })
                        }
                        className="fb-slider"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="wp-dim-slider"
                          style={{ color: 'var(--fb-on-surface)' }}
                        >
                          {t('wallpaper.dim')}
                        </label>
                        <Badge variant="outline" className="tabular-nums">
                          {wallpaper.dimPercent}%
                        </Badge>
                      </div>
                      <input
                        id="wp-dim-slider"
                        type="range"
                        min={0}
                        max={80}
                        step={1}
                        value={wallpaper.dimPercent}
                        onChange={(e) =>
                          setWallpaperSliders({
                            dimPercent: Number(e.target.value),
                          })
                        }
                        className="fb-slider"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="wp-opacity-slider"
                          style={{ color: 'var(--fb-on-surface)' }}
                        >
                          {t('wallpaper.opacity')}
                        </label>
                        <Badge variant="outline" className="tabular-nums">
                          {wallpaper.opacityPercent}%
                        </Badge>
                      </div>
                      <input
                        id="wp-opacity-slider"
                        type="range"
                        min={20}
                        max={100}
                        step={1}
                        value={wallpaper.opacityPercent}
                        onChange={(e) =>
                          setWallpaperSliders({
                            opacityPercent: Number(e.target.value),
                          })
                        }
                        className="fb-slider"
                      />
                    </div>
                  </div>
                </div>
              </Card>

              {/* Liquid Glass Intensity */}
              <Card
                style={{
                  ...(designSystem === 'liquid-glass'
                    ? {
                        borderColor: 'var(--fb-primary)',
                        boxShadow: '0 0 0 1px var(--fb-focus-ring-soft)',
                      }
                    : {}),
                  ...highlightStyle(
                    isHighlighted('liquid glass clear standard tinted blur rim specular intensity kính'),
                  ),
                }}
              >
                <CardHeader className="mb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Sparkles size={14} />
                      {t('glass.title')}
                    </CardTitle>
                    <div className="flex items-center gap-1.5">
                      {designSystem !== 'liquid-glass' ? (
                        <Button
                          variant="tonal"
                          size="sm"
                          onClick={() => setDesignSystem('liquid-glass')}
                        >
                          {t('glass.switchNow')}
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={resetLiquidGlass}
                      >
                        <RotateCcw size={12} />
                        {t('glass.reset')}
                      </Button>
                    </div>
                  </div>
                  <CardDescription>
                    {designSystem === 'liquid-glass'
                      ? t('glass.desc')
                      : `${t('glass.desc')} ${t('glass.switchHint')}`}
                  </CardDescription>
                </CardHeader>

                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap gap-2">
                    {(['clear', 'standard', 'tinted'] as GlassStylePreset[]).map(
                      (preset) => (
                        <Button
                          key={preset}
                          variant={
                            liquidGlass.preset === preset ? 'primary' : 'secondary'
                          }
                          size="sm"
                          onClick={() => applyGlassPreset(preset)}
                        >
                          {t(`glass.preset.${preset}` as TranslationKey)}
                        </Button>
                      ),
                    )}
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="glass-blur-slider"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {t('glass.blur')}
                      </label>
                      <Badge variant="outline" className="tabular-nums">
                        {liquidGlass.blurPx}px
                      </Badge>
                    </div>
                    <input
                      id="glass-blur-slider"
                      type="range"
                      min={8}
                      max={40}
                      step={1}
                      value={liquidGlass.blurPx}
                      onChange={(e) =>
                        setLiquidGlassValues({ blurPx: Number(e.target.value) })
                      }
                      className="fb-slider"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="glass-opacity-slider"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {t('glass.opacity')}
                      </label>
                      <Badge variant="outline" className="tabular-nums">
                        {liquidGlass.surfaceOpacity}%
                      </Badge>
                    </div>
                    <input
                      id="glass-opacity-slider"
                      type="range"
                      min={25}
                      max={85}
                      step={1}
                      value={liquidGlass.surfaceOpacity}
                      onChange={(e) =>
                        setLiquidGlassValues({
                          surfaceOpacity: Number(e.target.value),
                        })
                      }
                      className="fb-slider"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="glass-rim-slider"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {t('glass.rim')}
                      </label>
                      <Badge variant="outline" className="tabular-nums">
                        {liquidGlass.rimBrightness}%
                      </Badge>
                    </div>
                    <input
                      id="glass-rim-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={liquidGlass.rimBrightness}
                      onChange={(e) =>
                        setLiquidGlassValues({
                          rimBrightness: Number(e.target.value),
                        })
                      }
                      className="fb-slider"
                    />
                  </div>
                </div>
              </Card>
            </TabsContent>

            {/* Board defaults */}
            <TabsContent value="board" className="mt-0 flex flex-col gap-3">
              <Card
                style={highlightStyle(
                  isHighlighted(
                    'board backlog card id priority due date labels module markdown',
                  ),
                )}
              >
                <div className="flex flex-col gap-3">
                  <Switch
                    checked={defaults.showBacklogColumn}
                    onCheckedChange={(v) =>
                      updateDefault({ showBacklogColumn: v })
                    }
                    label="Show Backlog column"
                  />
                  <Switch
                    checked={defaults.showTaskId}
                    onCheckedChange={(v) => updateDefault({ showTaskId: v })}
                    label="Show task IDs (KEY-12)"
                  />
                  <Switch
                    checked={defaults.showPriority}
                    onCheckedChange={(v) => updateDefault({ showPriority: v })}
                    label="Show priority badges"
                  />
                  <Switch
                    checked={defaults.showDueDate}
                    onCheckedChange={(v) => updateDefault({ showDueDate: v })}
                    label="Show due dates"
                  />
                  <Switch
                    checked={defaults.showLabels}
                    onCheckedChange={(v) => updateDefault({ showLabels: v })}
                    label="Show labels on cards"
                  />
                  <Switch
                    checked={defaults.showModule}
                    onCheckedChange={(v) => updateDefault({ showModule: v })}
                    label="Show module badge on cards"
                  />
                  <Switch
                    checked={defaults.liveMarkdownPreview}
                    onCheckedChange={(v) =>
                      updateDefault({ liveMarkdownPreview: v })
                    }
                    label="Markdown Live Preview by default"
                  />
                </div>
              </Card>
            </TabsContent>

            {/* Connectors */}
            <TabsContent value="connectors" className="mt-0">
              <ConnectorsPanel />
            </TabsContent>

            {/* CLI & MCP */}
            <TabsContent value="cli" className="mt-0 flex flex-col gap-3">
              <Card style={highlightStyle(isHighlighted('cli path windows ferroboard'))}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle>{t('settings.cliPath')}</CardTitle>
                    <CardDescription>{t('settings.cliPathDesc')}</CardDescription>
                  </div>
                  <Switch
                    checked={Boolean(cliStatus?.installed)}
                    disabled={!cliStatus?.supported}
                    onCheckedChange={(v) => void handleToggleCliPath(v)}
                  />
                </div>
                {cliStatus?.exePath ? (
                  <p
                    className="m-0 mt-2 break-all font-mono text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {cliStatus.exePath}
                  </p>
                ) : null}
              </Card>

              <Card style={highlightStyle(isHighlighted('mcp claude agent server command'))}>
                <CardHeader className="mb-2">
                  <CardTitle>{t('settings.mcpCommand')}</CardTitle>
                </CardHeader>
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
                      void navigator.clipboard?.writeText(
                        cliStatus?.mcpCommand ?? '',
                      );
                      setCopiedMcp(true);
                      window.setTimeout(() => setCopiedMcp(false), 1600);
                    }}
                  >
                    {copiedMcp ? <Check size={13} /> : <Copy size={13} />}
                    {copiedMcp ? t('common.copied') : t('common.copy')}
                  </Button>
                </div>
              </Card>

              <McpConfigPanel onStatus={setStatusMsg} />
            </TabsContent>

            {/* Local AI */}
            <TabsContent value="local-ai" className="mt-0 flex flex-col gap-3">
              <LocalAiSettingsPanel />
            </TabsContent>

            {/* Templates */}
            <TabsContent value="templates" className="mt-0 flex flex-col gap-3">
              <TemplatesSettingsPanel onStatus={setStatusMsg} />
            </TabsContent>

            {/* Companion (Desktop Pet) */}
            <TabsContent value="companion" className="mt-0 flex flex-col gap-3">
              <CompanionSettingsPanel />
            </TabsContent>

            {/* Automations */}
            <TabsContent value="automations" className="mt-0 flex flex-col gap-3">
              <AutomationsSettingsPanel />
            </TabsContent>

            {/* Zero-Server Sync */}
            <TabsContent value="sync" className="mt-0 flex flex-col gap-3">
              <SyncSettingsPanel />
            </TabsContent>

            {/* Backups & Data */}
            <TabsContent value="backups" className="mt-0 flex flex-col gap-3">
              <Card
                style={highlightStyle(
                  isHighlighted('backups daily snapshot json restore'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle className="flex items-center gap-2">
                    <HardDrive size={14} />
                    {t('settings.backupsTitle')}
                    <Badge variant="outline" className="tabular-nums">
                      {backups.length}/14
                    </Badge>
                  </CardTitle>
                  <CardDescription>{t('settings.backupsDesc')}</CardDescription>
                </CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleBackupNow()}
                  >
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
                  <ul className="m-0 mt-3 flex max-h-36 list-none flex-col gap-1 overflow-y-auto p-0">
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
                          {formatBytes(b.sizeBytes)} ·{' '}
                          {formatTimestamp(b.modifiedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Card>

              <Card
                style={highlightStyle(
                  isHighlighted('export import json v17 jira linear csv github'),
                )}
              >
                <CardHeader className="mb-2">
                  <CardTitle>Import / Export</CardTitle>
                  <CardDescription>
                    Full JSON v17 backup & transfer format, plus
                    Jira/Linear CSV and GitHub JSON import.
                  </CardDescription>
                </CardHeader>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleExportJson()}
                  >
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
                    variant="destructive"
                    size="sm"
                    onClick={() => void handleImportJson('replace')}
                  >
                    <Upload size={13} />
                    {t('settings.importReplace')}
                  </Button>
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={handleImportExternal}
                  >
                    <Upload size={13} />
                    {t('settings.importExternal')}
                  </Button>
                </div>

                <div
                  className="mt-3 flex flex-col gap-2 pt-3"
                  style={{
                    borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                  }}
                >
                  <p
                    className="m-0 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('bundle.desc')}
                  </p>
                  <div className="flex flex-wrap gap-2">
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
                </div>
              </Card>
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </Dialog>
  );
}
