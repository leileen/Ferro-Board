import type { TranslationKey } from '@/i18n';

export type SettingsCategoryId =
  | 'general'
  | 'appearance'
  | 'shortcuts'
  | 'notifications'
  | 'automations'
  | 'templates'
  | 'aux-windows'
  | 'cli-mcp'
  | 'local-ai'
  | 'sync'
  | 'lan-sync'
  | 'data-backups'
  | 'updates-about';

export type SettingsGroupId = 'space' | 'productivity' | 'ai' | 'system';

export interface SettingsCategoryDef {
  id: SettingsCategoryId;
  groupId: SettingsGroupId;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  keywords: string;
}

export interface SettingsGroupDef {
  id: SettingsGroupId;
  titleKey: TranslationKey;
}

export interface SettingsSearchItem {
  rowId: string;
  categoryId: SettingsCategoryId;
  titleKey: TranslationKey;
  descKey?: TranslationKey;
  keywords: string;
}

export const SETTINGS_GROUPS: SettingsGroupDef[] = [
  { id: 'space', titleKey: 'settings.group.space' },
  { id: 'productivity', titleKey: 'settings.group.productivity' },
  { id: 'ai', titleKey: 'settings.group.ai' },
  { id: 'system', titleKey: 'settings.group.system' },
];

export const SETTINGS_CATEGORIES: SettingsCategoryDef[] = [
  {
    id: 'general',
    groupId: 'space',
    titleKey: 'settings.cat.general',
    descKey: 'settings.cat.general.desc',
    keywords: 'chung ngon ngu language locale profile ten ho so board backlog startup autostart khoi dong tray khay',
  },
  {
    id: 'appearance',
    groupId: 'space',
    titleKey: 'settings.cat.appearance',
    descKey: 'settings.cat.appearance.desc',
    keywords: 'giao dien theme liquid glass m3 material dark light sang toi accent mau nhan wallpaper hinh nen blur win10',
  },
  {
    id: 'shortcuts',
    groupId: 'space',
    titleKey: 'settings.cat.shortcuts',
    descKey: 'settings.cat.shortcuts.desc',
    keywords: 'phim tat shortcut hotkey global toan cuc quick capture widget ghost mode',
  },
  {
    id: 'notifications',
    groupId: 'space',
    titleKey: 'settings.cat.notifications',
    descKey: 'settings.cat.notifications.desc',
    keywords: 'tap trung thong bao notification toast reminder nhac hen due date timer timeblock dnd khong lam phien focus',
  },
  {
    id: 'automations',
    groupId: 'productivity',
    titleKey: 'settings.cat.automations',
    descKey: 'settings.cat.automations.desc',
    keywords: 'tu dong hoa automation rule trigger action workflow',
  },
  {
    id: 'templates',
    groupId: 'productivity',
    titleKey: 'settings.cat.templates',
    descKey: 'settings.cat.templates.desc',
    keywords: 'mau templates task project bug feature release',
  },
  {
    id: 'aux-windows',
    groupId: 'productivity',
    titleKey: 'settings.cat.auxWindows',
    descKey: 'settings.cat.auxWindows.desc',
    keywords: 'cua so phu widget companion pet desktop always on top opacity ghost',
  },
  {
    id: 'cli-mcp',
    groupId: 'ai',
    titleKey: 'settings.cat.cliMcp',
    descKey: 'settings.cat.cliMcp.desc',
    keywords: 'cli mcp hub path codex claude antigravity cursor windsurf zed cline roo connectors keychain',
  },
  {
    id: 'local-ai',
    groupId: 'ai',
    titleKey: 'settings.cat.localAi',
    descKey: 'settings.cat.localAi.desc',
    keywords: 'local ai ollama lm studio llm model url base url breakdown summary',
  },
  {
    id: 'sync',
    groupId: 'system',
    titleKey: 'settings.cat.sync',
    descKey: 'settings.cat.sync.desc',
    keywords: 'dong bo sync zero-server onedrive google drive dropbox syncthing e2e passphrase mat khau khoa',
  },
  {
    id: 'lan-sync',
    groupId: 'system',
    titleKey: 'settings.cat.lanSync',
    descKey: 'settings.cat.lanSync.desc',
    keywords: 'lan sync wifi qr ghep doi thiet bi mobile phone tablet hub mdns tls pinning firewall acl thu hoi',
  },
  {
    id: 'data-backups',
    groupId: 'system',
    titleKey: 'settings.cat.dataBackups',
    descKey: 'settings.cat.dataBackups.desc',
    keywords: 'du lieu sao luu backup restore khoi phuc vacuum integrity orphan don rac migration trello csv json bundle export import',
  },
  {
    id: 'updates-about',
    groupId: 'system',
    titleKey: 'settings.cat.updatesAbout',
    descKey: 'settings.cat.updatesAbout.desc',
    keywords: 'cap nhat update version phien ban about thong tin onboarding huong dan quick guide win10 win11 sample data du lieu mau',
  },
];

export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  { rowId: 'language', categoryId: 'general', titleKey: 'settings.language', descKey: 'settings.languageDesc', keywords: 'ngon ngu language locale tieng viet english' },
  { rowId: 'profile', categoryId: 'general', titleKey: 'settings.profile', descKey: 'settings.profileDesc', keywords: 'ho so profile display name ten linh vuc work field' },
  { rowId: 'startup-tray', categoryId: 'general', titleKey: 'settings.autostart', descKey: 'settings.autostartDesc', keywords: 'khoi dong cung windows autostart startup tray khay minimize' },
  { rowId: 'board-defaults', categoryId: 'general', titleKey: 'settings.tab.board', keywords: 'board bang backlog task id priority due date labels module markdown preview' },
  { rowId: 'design-system', categoryId: 'appearance', titleKey: 'settings.designSystem', descKey: 'settings.designSystemDesc', keywords: 'giao dien liquid glass m3 expressive material design system win10' },
  { rowId: 'color-mode', categoryId: 'appearance', titleKey: 'settings.colorMode', keywords: 'mau sac light dark system sang toi theme' },
  { rowId: 'accent-color', categoryId: 'appearance', titleKey: 'accent.title', descKey: 'accent.desc', keywords: 'mau nhan accent color seed hex palette' },
  { rowId: 'wallpaper', categoryId: 'appearance', titleKey: 'wallpaper.title', descKey: 'wallpaper.desc', keywords: 'hinh nen wallpaper background preset custom blur dim opacity' },
  { rowId: 'liquid-glass', categoryId: 'appearance', titleKey: 'glass.title', descKey: 'glass.desc', keywords: 'kinh long liquid glass clear standard tinted blur rim specular intensity win10' },
  { rowId: 'shortcut-qc', categoryId: 'shortcuts', titleKey: 'settings.quickCapture', descKey: 'settings.quickCaptureDesc', keywords: 'phim tat them nhanh quick capture hotkey shortcut ctrl shift space' },
  { rowId: 'shortcut-widget', categoryId: 'shortcuts', titleKey: 'settings.widgetShortcut', descKey: 'settings.widgetShortcutDesc', keywords: 'phim tat widget desktop toggle hotkey shortcut' },
  { rowId: 'notifications-master', categoryId: 'notifications', titleKey: 'settings.notifications', descKey: 'settings.notificationsDesc', keywords: 'thong bao desktop toast notification reminder nhac hen' },
  { rowId: 'notifications-due', categoryId: 'notifications', titleKey: 'settings.dueDateReminder', descKey: 'settings.dueDateReminderDesc', keywords: 'nhac han due date deadline qua han' },
  { rowId: 'notifications-timer', categoryId: 'notifications', titleKey: 'settings.timerReminder', descKey: 'settings.timerReminderDesc', keywords: 'timer bo dem gio focus quen tat' },
  { rowId: 'automations-panel', categoryId: 'automations', titleKey: 'settings.tab.automations', keywords: 'tu dong hoa automation rule trigger action' },
  { rowId: 'templates-panel', categoryId: 'templates', titleKey: 'settings.tab.templates', keywords: 'mau cong viec du an template bug feature release' },
  { rowId: 'widget-panel', categoryId: 'aux-windows', titleKey: 'widget.settingsTitle', descKey: 'widget.settingsDesc', keywords: 'floating widget cua so phu always on top opacity' },
  { rowId: 'companion-panel', categoryId: 'aux-windows', titleKey: 'companion.title', descKey: 'companion.subtitle', keywords: 'companion pet tro ly desktop ghost mode' },
  { rowId: 'cli-path', categoryId: 'cli-mcp', titleKey: 'settings.cliPath', descKey: 'settings.cliPathDesc', keywords: 'cli path windows ferroboard command terminal' },
  { rowId: 'mcp-config', categoryId: 'cli-mcp', titleKey: 'settings.mcpCommand', keywords: 'mcp claude codex antigravity cursor windsurf zed cline roo' },
  { rowId: 'connectors-panel', categoryId: 'cli-mcp', titleKey: 'settings.tab.connectors', keywords: 'connectors ket noi keychain github linear' },
  { rowId: 'local-ai-panel', categoryId: 'local-ai', titleKey: 'localAi.title', descKey: 'localAi.desc', keywords: 'ollama lm studio local ai base url model timeout' },
  { rowId: 'sync-panel', categoryId: 'sync', titleKey: 'sync.title', descKey: 'sync.subtitle', keywords: 'dong bo sync folder path onedrive dropbox google drive e2e passphrase mat khau' },
  { rowId: 'lan-sync-panel', categoryId: 'lan-sync', titleKey: 'lanSync.title', descKey: 'lanSync.subtitle', keywords: 'lan sync hub wifi qr ghep doi thiet bi phone tablet mdns tls firewall acl diagnostics' },
  { rowId: 'backups-list', categoryId: 'data-backups', titleKey: 'settings.backupsTitle', descKey: 'settings.backupsDesc', keywords: 'sao luu backup sqlite vacuum into restore khoi phuc snapshot' },
  { rowId: 'diagnostics-panel', categoryId: 'data-backups', titleKey: 'diagnostics.title', descKey: 'diagnostics.desc', keywords: 'suc khoe du lieu storage diagnostics dung luong integrity check vacuum orphan don rac' },
  { rowId: 'import-export', categoryId: 'data-backups', titleKey: 'settings.importExportTitle', keywords: 'nhap xuat import export json v17 bundle trello csv notion todoist jira linear markdown html pdf' },
  { rowId: 'updater-panel', categoryId: 'updates-about', titleKey: 'updater.aboutTitle', descKey: 'updater.autoCheckDesc', keywords: 'cap nhat update version phien ban ed25519 github release win10 win11' },
  { rowId: 'onboarding-panel', categoryId: 'updates-about', titleKey: 'settings.onboarding', descKey: 'settings.onboardingDesc', keywords: 'onboarding chao mung huong dan quick guide changelog demo sandbox tour whats new sample data du lieu mau xoa' },
];

export function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function resolveSettingsCategory(tab?: string): SettingsCategoryId {
  switch (tab) {
    case 'appearance':
      return 'appearance';
    case 'shortcuts':
      return 'shortcuts';
    case 'notifications':
      return 'notifications';
    case 'automations':
      return 'automations';
    case 'templates':
      return 'templates';
    case 'aux-windows':
    case 'companion':
    case 'widget':
      return 'aux-windows';
    case 'cli-mcp':
    case 'cli':
    case 'connectors':
      return 'cli-mcp';
    case 'local-ai':
      return 'local-ai';
    case 'sync':
      return 'sync';
    case 'lan-sync':
      return 'lan-sync';
    case 'data-backups':
    case 'backups':
      return 'data-backups';
    case 'updates-about':
    case 'about':
      return 'updates-about';
    case 'general':
    case 'board':
    default:
      return 'general';
  }
}

export function searchSettings(
  query: string,
  t: (key: TranslationKey) => string,
): SettingsSearchItem[] {
  const needle = stripDiacritics(query);
  if (!needle) return [];
  const terms = needle.split(/\s+/).filter(Boolean);

  return SETTINGS_SEARCH_ITEMS.filter((item) => {
    const cat = SETTINGS_CATEGORIES.find((c) => c.id === item.categoryId);
    const haystack = stripDiacritics(
      [
        t(item.titleKey),
        item.descKey ? t(item.descKey) : '',
        item.keywords,
        cat ? t(cat.titleKey) : '',
        cat ? cat.keywords : '',
      ].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
}
