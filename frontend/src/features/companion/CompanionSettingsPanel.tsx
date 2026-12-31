import { useEffect, useState } from 'react';
import {
  Ghost,
  Keyboard,
  Moon,
  Sparkles,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Switch,
} from '@/design-system/primitives';
import { useT, type TranslationKey } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  CompanionCorner,
  CompanionDesktopMode,
  CompanionPersona,
  CompanionSkin,
  PetState,
} from '@/lib/types';
import { useCompanionStore } from '@/stores/useCompanionStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

import { PetAvatar } from './PetAvatar';
import { getCompanionDialogue } from './companionDialogue';

const SKINS: CompanionSkin[] = ['orb', 'bot', 'cat'];
const PERSONAS: CompanionPersona[] = ['zen', 'friendly', 'coach'];
const STATES: PetState[] = [
  'normal',
  'focus',
  'break',
  'overdue',
  'celebrate',
  'mcp',
  'sleep',
  'ghost',
];
const CORNERS: CompanionCorner[] = ['tl', 'tr', 'bl', 'br'];
const DESKTOP_MODES: CompanionDesktopMode[] = ['pet', 'widget', 'both'];

export function CompanionSettingsPanel() {
  const t = useT();
  const { designSystem, resolvedTheme } = useTheme();
  const locale = useSettingsStore((s) => s.locale);
  const localAiEnabled = useSettingsStore((s) => s.localAi.enabled);

  const prefs = useCompanionStore((s) => s.prefs);
  const desktopVisible = useCompanionStore((s) => s.desktopVisible);
  const ghostShortcutStatus = useCompanionStore((s) => s.ghostShortcutStatus);
  const updatePrefs = useCompanionStore((s) => s.updatePrefs);
  const refreshStatus = useCompanionStore((s) => s.refreshStatus);

  const [previewState, setPreviewState] = useState<PetState>('normal');
  const [shortcutDraft, setShortcutDraft] = useState(prefs.ghostShortcut);

  useEffect(() => {
    setShortcutDraft(prefs.ghostShortcut);
  }, [prefs.ghostShortcut]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const sampleDialogue = getCompanionDialogue({
    persona: prefs.persona,
    locale,
    state: previewState,
    overdueCount: 2,
    dueTodayCount: 4,
    completedTodayCount: 3,
    topFocusTitles: [locale === 'vi' ? 'Hoàn thiện Ferro Companion' : 'Ship Ferro Companion'],
    focusElapsedMinutes: 25,
    mcpActiveCount: 1,
    ghostShortcut: prefs.ghostShortcut,
  });

  const handleToggleDesktop = async () => {
    await api.toggleCompanion();
    await refreshStatus();
  };

  const handleToggleSleep = async () => {
    await api.toggleCompanionSleep();
    await refreshStatus();
  };

  const handleSnapCorner = async (corner: CompanionCorner) => {
    await api.snapCompanionToCorner(corner);
    await updatePrefs({ corner });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Live Preview Stage */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div
              className="flex h-[108px] w-[108px] shrink-0 items-center justify-center rounded-2xl"
              style={{
                background: 'var(--fb-surface-container-low)',
                border: '1px solid var(--fb-outline-variant)',
              }}
            >
              <PetAvatar
                skin={prefs.skin}
                state={previewState}
                designSystem={designSystem}
                resolvedTheme={resolvedTheme}
                size={88}
                progress={0.62}
                interactive
              />
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold" style={{ color: 'var(--fb-on-surface)' }}>
                  {t(`companion.skin.${prefs.skin}` as TranslationKey)}
                </span>
                <Badge variant="accent" className="text-[10px]">
                  {t(`companion.persona.${prefs.persona}` as TranslationKey)}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {designSystem === 'liquid-glass' ? 'Liquid Glass' : 'M3 Expressive'}
                </Badge>
              </div>
              <p
                className="m-0 max-w-md text-xs leading-relaxed"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                “{sampleDialogue}”
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-1.5">
            <Button
              variant={desktopVisible ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => void handleToggleDesktop()}
            >
              {desktopVisible ? t('companion.hideDesktop') : t('companion.showDesktop')}
            </Button>
            <Button
              variant={prefs.sleepMode ? 'tonal' : 'ghost'}
              size="sm"
              onClick={() => void handleToggleSleep()}
            >
              <Moon size={13} />
              {prefs.sleepMode ? t('companion.wake') : t('companion.sleepPeek')}
            </Button>
          </div>
        </div>

        {/* 8-State Preview Pills */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {STATES.map((st) => (
            <Button
              key={st}
              variant={previewState === st ? 'tonal' : 'ghost'}
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => setPreviewState(st)}
            >
              {t(`companion.state.${st}` as TranslationKey)}
            </Button>
          ))}
        </div>
      </Card>

      {/* Skin Selector (3 variants) */}
      <Card>
        <CardHeader className="mb-2.5">
          <CardTitle>{t('companion.skin')}</CardTitle>
          <CardDescription>{t('companion.subtitle')}</CardDescription>
        </CardHeader>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {SKINS.map((skin) => {
            const active = prefs.skin === skin;
            return (
              <button
                key={skin}
                type="button"
                aria-pressed={active}
                onClick={() => void updatePrefs({ skin })}
                className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border p-3 text-center transition-all"
                style={{
                  background: active
                    ? 'var(--fb-primary-container)'
                    : 'var(--fb-surface-container-low)',
                  borderColor: active
                    ? 'var(--fb-primary)'
                    : 'var(--fb-outline-variant)',
                  color: 'var(--fb-on-surface)',
                }}
              >
                <PetAvatar
                  skin={skin}
                  state={active ? 'celebrate' : 'normal'}
                  designSystem={designSystem}
                  resolvedTheme={resolvedTheme}
                  size={60}
                  interactive={false}
                />
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold">
                    {t(`companion.skin.${skin}` as TranslationKey)}
                  </span>
                  <span
                    className="text-[10.5px] leading-snug"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t(`companion.skin.${skin}Desc` as TranslationKey)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Persona Selector */}
      <Card>
        <CardHeader className="mb-2.5">
          <CardTitle>{t('companion.persona')}</CardTitle>
        </CardHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {PERSONAS.map((persona) => {
            const active = prefs.persona === persona;
            return (
              <button
                key={persona}
                type="button"
                aria-pressed={active}
                onClick={() => void updatePrefs({ persona })}
                className="flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors"
                style={{
                  background: active
                    ? 'var(--fb-primary-container)'
                    : 'var(--fb-surface-container-low)',
                  borderColor: active
                    ? 'var(--fb-primary)'
                    : 'var(--fb-outline-variant)',
                  color: 'var(--fb-on-surface)',
                }}
              >
                <span className="text-xs font-bold">
                  {t(`companion.persona.${persona}` as TranslationKey)}
                </span>
                <span
                  className="text-[11px] leading-snug"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t(`companion.persona.${persona}Desc` as TranslationKey)}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Behavior & Shortcuts */}
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                {t('companion.enabled')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('companion.enabledDesc')}
              </div>
            </div>
            <Switch
              checked={prefs.enabled}
              onCheckedChange={(checked) => void updatePrefs({ enabled: checked })}
              aria-label={t('companion.enabled')}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                {t('companion.autoPopOnFocus')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('companion.autoPopOnFocusDesc')}
              </div>
            </div>
            <Switch
              checked={prefs.autoPopOnFocus}
              onCheckedChange={(checked) => void updatePrefs({ autoPopOnFocus: checked })}
              aria-label={t('companion.autoPopOnFocus')}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                <Ghost size={12} />
                {t('companion.ghostMode')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('companion.ghostModeDesc')}
              </div>
            </div>
            <Switch
              checked={prefs.ghostMode}
              onCheckedChange={(checked) => void updatePrefs({ ghostMode: checked })}
              aria-label={t('companion.ghostMode')}
            />
          </div>

          <div className="flex flex-wrap items-end gap-2 pt-1">
            <div className="min-w-[190px] flex-1">
              <Input
                label={t('companion.ghostShortcut')}
                value={shortcutDraft}
                onChange={(e) => setShortcutDraft(e.target.value)}
                placeholder="Alt+Shift+P"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-9"
              onClick={() =>
                void updatePrefs({
                  ghostShortcut: shortcutDraft.trim() || 'Alt+Shift+P',
                })
              }
            >
              <Keyboard size={13} />
              {t('companion.ghostShortcutApply')}
            </Button>
            {ghostShortcutStatus ? (
              <Badge
                variant={ghostShortcutStatus.registered ? 'success' : 'warning'}
                className="mb-1.5"
              >
                {ghostShortcutStatus.registered
                  ? t('companion.ghostShortcutRegistered')
                  : ghostShortcutStatus.error ?? 'Unregistered'}
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                <Sparkles size={12} />
                {t('companion.localAiBriefing')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('companion.localAiBriefingDesc')}
                {!localAiEnabled ? ` ${t('companion.localAiDisabledHint')}` : ''}
              </div>
            </div>
            <Switch
              checked={prefs.localAiBriefing}
              onCheckedChange={(checked) => void updatePrefs({ localAiBriefing: checked })}
              aria-label={t('companion.localAiBriefing')}
            />
          </div>
        </div>
      </Card>

      {/* Coexistence with Floating Widget & Corner Snap */}
      <Card>
        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
              {t('companion.desktopMode')}
            </div>
            <div className="flex flex-wrap gap-2">
              {DESKTOP_MODES.map((mode) => (
                <Button
                  key={mode}
                  variant={prefs.desktopMode === mode ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => void updatePrefs({ desktopMode: mode })}
                >
                  {t(`companion.desktopMode.${mode}` as TranslationKey)}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
              {t('companion.cornerSnap')}
            </div>
            <div className="flex flex-wrap gap-2">
              {CORNERS.map((corner) => (
                <Button
                  key={corner}
                  variant={prefs.corner === corner ? 'tonal' : 'secondary'}
                  size="sm"
                  onClick={() => void handleSnapCorner(corner)}
                >
                  {t(`companion.corner.${corner}` as TranslationKey)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
