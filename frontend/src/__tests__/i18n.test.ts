import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n';
import { en } from '@/i18n/en';
import { vi } from '@/i18n/vi';

describe('i18n en / vi dictionaries', () => {
  it('keeps exact key parity between English and Vietnamese', () => {
    const enKeys = Object.keys(en).sort();
    const viKeys = Object.keys(vi).sort();
    expect(viKeys).toEqual(enKeys);
  });

  it('interpolates placeholder variables cleanly', () => {
    expect(translate('en', 'board.tasksCount', { count: 12 })).toBe('12 tasks');
    expect(translate('vi', 'board.tasksCount', { count: 12 })).toBe('12 việc');
  });
});
