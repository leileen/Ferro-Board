import { describe, expect, it } from 'vitest';

import { en } from '@/i18n/en';
import {
  SETTINGS_CATEGORIES,
  SETTINGS_GROUPS,
  resolveSettingsCategory,
  searchSettings,
  stripDiacritics,
} from '@/features/settings/settingsRegistry';
import {
  normalizeHotkeyCombo,
  validateHotkeyCombo,
} from '@/features/settings/HotkeyRecorder';

const t = (key: keyof typeof en) => en[key];

describe('v1.0.0 Stage 2: Settings 2-Column Master-Detail & Safe Hotkeys', () => {
  it('defines 4 groups and 13 categories and resolves legacy aliases', () => {
    expect(SETTINGS_GROUPS).toHaveLength(4);
    expect(SETTINGS_CATEGORIES).toHaveLength(13);
    expect(resolveSettingsCategory('lan-sync')).toBe('lan-sync');
    expect(resolveSettingsCategory('cli')).toBe('cli-mcp');
    expect(resolveSettingsCategory('backups')).toBe('data-backups');
    expect(resolveSettingsCategory('companion')).toBe('aux-windows');
    expect(resolveSettingsCategory('board')).toBe('general');
    expect(resolveSettingsCategory(undefined)).toBe('general');
  });

  it('strips Vietnamese diacritics accurately including đ/Đ', () => {
    expect(stripDiacritics('Phím tắt toàn cục')).toBe('phim tat toan cuc');
    expect(stripDiacritics('Đồng bộ & Dữ liệu')).toBe('dong bo & du lieu');
  });

  it('searches across categories and rows with Vietnamese accent-insensitive queries', () => {
    expect(searchSettings('phim tat', t).some((r) => r.categoryId === 'shortcuts')).toBe(true);
    expect(searchSettings('sao luu', t).some((r) => r.categoryId === 'data-backups')).toBe(true);
    expect(searchSettings('codex', t).some((r) => r.categoryId === 'cli-mcp')).toBe(true);
    expect(searchSettings('passphrase', t).some((r) => r.categoryId === 'sync')).toBe(true);
    expect(searchSettings('win10', t).some((r) => r.categoryId === 'appearance')).toBe(true);
    expect(searchSettings('ollama', t).some((r) => r.categoryId === 'local-ai')).toBe(true);
  });

  it('validates hotkeys, blocks dangerous OS shortcuts, and detects conflicts', () => {
    expect(normalizeHotkeyCombo('ctrl + shift + space')).toBe('Ctrl+Shift+Space');
    expect(validateHotkeyCombo('Alt+F4').errorCode).toBe('blocked-system');
    expect(validateHotkeyCombo('Ctrl+C').errorCode).toBe('blocked-system');
    expect(validateHotkeyCombo('Ctrl+V').errorCode).toBe('blocked-system');
    expect(validateHotkeyCombo('Win+L').errorCode).toBe('blocked-system');
    expect(validateHotkeyCombo('K').errorCode).toBe('needs-modifier');
    expect(validateHotkeyCombo('').errorCode).toBe('empty');

    const conflict = validateHotkeyCombo('Ctrl+Shift+W', [
      { label: 'Widget', combo: 'ctrl+shift+w' },
    ]);
    expect(conflict.ok).toBe(false);
    expect(conflict.errorCode).toBe('conflict');
    expect(conflict.conflictWith).toBe('Widget');

    expect(
      validateHotkeyCombo('Ctrl+Shift+Space', [
        { label: 'Widget', combo: 'Ctrl+Shift+W' },
      ]).ok,
    ).toBe(true);
  });
});
