import { describe, expect, it } from 'vitest';

import {
  evaluateFocusMilestone,
  getCompanionDialogue,
  getMilestoneNudge,
  getMorningBriefing,
  shouldShowDailyReviewNudge,
  type FocusMilestone,
} from '@/features/companion/companionDialogue';
import { en } from '@/i18n/en';
import { vi } from '@/i18n/vi';
import type { CompanionPersona, PetState } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';

describe('v0.1.9 companionDialogue — 3 personas x 8 states x VI/EN', () => {
  const personas: CompanionPersona[] = ['zen', 'friendly', 'coach'];
  const states: PetState[] = [
    'normal',
    'focus',
    'break',
    'overdue',
    'celebrate',
    'mcp',
    'sleep',
    'ghost',
  ];
  const locales: ('en' | 'vi')[] = ['en', 'vi'];

  it('produces non-empty, persona-distinct messages across every state and locale', () => {
    for (const locale of locales) {
      for (const state of states) {
        const replies = personas.map((persona) =>
          getCompanionDialogue({
            persona,
            locale,
            state,
            hour: 9,
            overdueCount: 2,
            dueTodayCount: 5,
            completedTodayCount: 3,
            topFocusTitles: ['Ship v0.1.9'],
            focusElapsedMinutes: 25,
            mcpActiveCount: 2,
            ghostShortcut: 'Alt+Shift+P',
          }),
        );
        for (const msg of replies) {
          expect(msg.trim().length).toBeGreaterThan(0);
        }
        expect(new Set(replies).size).toBe(3);
      }
    }
  });

  it('tailors morning briefing to overdue counts and time of day', () => {
    const overdueVi = getMorningBriefing({
      persona: 'coach',
      locale: 'vi',
      hour: 8,
      overdueCount: 3,
      dueTodayCount: 4,
      topFocusTitles: ['Chốt bản release'],
    });
    expect(overdueVi).toContain('3');
    expect(overdueVi).toContain('Chốt bản release');

    const calmEn = getMorningBriefing({
      persona: 'zen',
      locale: 'en',
      hour: 20,
      overdueCount: 0,
      dueTodayCount: 1,
      topFocusTitles: ['Wrap notes'],
    });
    expect(calmEn).toContain('Good evening');
  });

  it('fires each focus milestone once (halfway, 25m, 45m, 60m, 90m_warn)', () => {
    const fired = new Set<FocusMilestone>();
    const total = 60 * 60; // 60m session

    expect(evaluateFocusMilestone(1499, 1500, total, fired)).toBe('25m');
    expect(evaluateFocusMilestone(1500, 1501, total, fired)).toBeNull();
    expect(evaluateFocusMilestone(1799, 1800, total, fired)).toBe('halfway');
    expect(evaluateFocusMilestone(2699, 2700, total, fired)).toBe('45m');
    expect(evaluateFocusMilestone(3599, 3600, total, fired)).toBe('60m');
    expect(evaluateFocusMilestone(5399, 5400, total, fired)).toBe('90m_warn');
    expect(evaluateFocusMilestone(5400, 6000, total, fired)).toBeNull();

    for (const ms of ['halfway', '25m', '45m', '60m', '90m_warn', 'work_done', 'break_done'] as FocusMilestone[]) {
      expect(getMilestoneNudge(ms, 'friendly', 'vi', 'Task A').length).toBeGreaterThan(0);
      expect(getMilestoneNudge(ms, 'zen', 'en', 'Task A').length).toBeGreaterThan(0);
    }
  });

  it('triggers daily review nudge only after 17:30 with open tasks and deduplicates per day', () => {
    const before = new Date(2026, 11, 31, 17, 29, 0);
    const after = new Date(2026, 11, 31, 17, 30, 0);

    expect(shouldShowDailyReviewNudge(before, 2, null)).toBe(false);
    expect(shouldShowDailyReviewNudge(after, 0, null)).toBe(false);
    expect(shouldShowDailyReviewNudge(after, 2, '2026-12-31')).toBe(false);
    expect(shouldShowDailyReviewNudge(after, 2, '2026-12-30')).toBe(true);
  });
});

describe('v0.1.9 focus store timer sync helpers', () => {
  it('tracks startedAtMs and supports addMinutes(+5)', () => {
    useFocusStore.getState().reset();
    useFocusStore.getState().setPreset(25, 5);
    expect(useFocusStore.getState().startedAtMs).toBeNull();

    useFocusStore.getState().start('task-1');
    expect(useFocusStore.getState().status).toBe('running');
    expect(useFocusStore.getState().startedAtMs).not.toBeNull();
    expect(useFocusStore.getState().lastSyncReason).toBe('start');

    const beforeAdd = useFocusStore.getState().remainingSeconds;
    useFocusStore.getState().addMinutes(5);
    expect(useFocusStore.getState().remainingSeconds).toBe(beforeAdd + 300);
    expect(useFocusStore.getState().workMinutes).toBe(30);
    expect(useFocusStore.getState().lastSyncReason).toBe('plus5');

    useFocusStore.getState().pause();
    expect(useFocusStore.getState().startedAtMs).toBeNull();
    expect(useFocusStore.getState().lastSyncReason).toBe('pause');

    useFocusStore.getState().reset();
    useFocusStore.getState().setPreset(25, 5);
  });
});

describe('v0.1.9 i18n parity', () => {
  it('keeps EN and VI companion keys strictly identical', () => {
    const enKeys = Object.keys(en).filter((k) => k.startsWith('companion.') || k === 'settings.tab.companion').sort();
    const viKeys = Object.keys(vi).filter((k) => k.startsWith('companion.') || k === 'settings.tab.companion').sort();
    expect(viKeys).toEqual(enKeys);
  });
});
