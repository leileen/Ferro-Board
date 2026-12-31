import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Database,
  FolderKanban,
  Globe,
  Moon,
  Palette,
  PenTool,
  PlusSquare,
  Rocket,
  ShoppingBag,
  Sun,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
  Switch,
} from '@/design-system/primitives';
import { AccentColorPicker } from '@/features/settings/AccentColorPicker';
import { SUPPORTED_LOCALES, useT, type TranslationKey } from '@/i18n';
import type { WorkFieldId } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { DesignSystemPreviewCard } from './DesignSystemPreviewCard';

const TOTAL_STEPS = 4;

const WORK_FIELDS: {
  id: WorkFieldId;
  labelKey: TranslationKey;
  hintKey: TranslationKey;
  icon: typeof Code2;
}[] = [
  { id: 'dev', labelKey: 'workField.dev', hintKey: 'workField.dev.hint', icon: Code2 },
  { id: 'design', labelKey: 'workField.design', hintKey: 'workField.design.hint', icon: Palette },
  { id: 'business', labelKey: 'workField.business', hintKey: 'workField.business.hint', icon: ShoppingBag },
  { id: 'content', labelKey: 'workField.content', hintKey: 'workField.content.hint', icon: PenTool },
  { id: 'pm', labelKey: 'workField.pm', hintKey: 'workField.pm.hint', icon: FolderKanban },
  { id: 'personal', labelKey: 'workField.personal', hintKey: 'workField.personal.hint', icon: BookOpen },
];

export function OnboardingDialog() {
  const t = useT();
  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const profile = useSettingsStore((s) => s.profile);
  const setProfile = useSettingsStore((s) => s.setProfile);
  const accent = useSettingsStore((s) => s.accent);
  const autostart = useSettingsStore((s) => s.autostart);
  const setAutostart = useSettingsStore((s) => s.setAutostart);
  const completeOnboarding = useSettingsStore((s) => s.completeOnboarding);

  const { designSystem, resolvedTheme, setDesignSystem, setColorMode } =
    useTheme();

  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const projects = useWorkspaceStore((s) => s.projects);
  const importSampleData = useWorkspaceStore((s) => s.importSampleData);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);

  const isOpen = activeOverlay?.kind === 'onboarding';
  const [step, setStep] = useState(1);
  const [dataChoice, setDataChoice] = useState<'sample' | 'fresh'>('sample');
  const [autostartError, setAutostartError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setDataChoice(projects.length === 0 ? 'sample' : 'fresh');
    setAutostartError(null);
  }, [isOpen, projects.length]);

  const hour = new Date().getHours();
  const greetingKey: TranslationKey =
    hour >= 5 && hour < 12
      ? 'home.greeting.morning'
      : hour >= 12 && hour < 18
        ? 'home.greeting.afternoon'
        : 'home.greeting.evening';
  const trimmedName = profile.displayName.trim();
  const greetingPreview = trimmedName
    ? `${t(greetingKey)}, ${trimmedName}`
    : t(greetingKey);

  const previewAccentHex =
    accent.mode === 'custom' ? accent.customHex : '#5856D6';

  const handleToggleAutostart = async (enabled: boolean) => {
    setAutostartError(null);
    try {
      await setAutostart(enabled);
    } catch (err) {
      setAutostartError(err instanceof Error ? err.message : String(err));
    }
  };

  const finish = async (loadSample: boolean) => {
    if (loadSample) {
      await importSampleData();
    }
    completeOnboarding();
    setActiveView('home');
    if (!useSettingsStore.getState().hasSeenQuickGuide) {
      openOverlay({ kind: 'quick-guide' });
    } else {
      closeOverlay();
    }
  };

  const skip = () => {
    completeOnboarding();
    closeOverlay();
  };

  const stepMeta: Record<number, { title: string; desc: string }> = {
    1: { title: t('onboarding.step1.title'), desc: t('onboarding.step1.desc') },
    2: { title: t('onboarding.step2.title'), desc: t('onboarding.step2.desc') },
    3: { title: t('onboarding.step3.title'), desc: t('onboarding.step3.desc') },
    4: { title: t('onboarding.step4.title'), desc: t('onboarding.step4.desc') },
  };

  return (
    <Dialog
      open={isOpen}
      onClose={skip}
      title={t('onboarding.title')}
      description={t('onboarding.stepLabel', { current: step, total: TOTAL_STEPS })}
      maxWidth="44rem"
    >
      <div className="flex flex-col gap-5">
        {/* Progress indicator */}
        <div className="flex items-center gap-2" aria-label="Onboarding progress">
          {[1, 2, 3, 4].map((idx) => {
            const active = idx === step;
            const completed = idx < step;
            return (
              <button
                key={idx}
                type="button"
                aria-label={`${t('onboarding.stepLabel', { current: idx, total: TOTAL_STEPS })}: ${stepMeta[idx].title}`}
                onClick={() => setStep(idx)}
                className="flex flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0"
              >
                <span
                  className="h-1.5 flex-1 rounded-full transition-colors duration-200"
                  style={{
                    background:
                      active || completed
                        ? 'var(--fb-primary)'
                        : 'var(--fb-surface-container-highest)',
                    opacity: active ? 1 : completed ? 0.72 : 1,
                  }}
                />
              </button>
            );
          })}
        </div>

        {/* Step header */}
        <div>
          <h3
            className="m-0 text-lg font-bold"
            style={{
              color: 'var(--fb-on-surface)',
              letterSpacing: 'var(--fb-tracking-title)',
            }}
          >
            {stepMeta[step].title}
          </h3>
          <p
            className="m-0 mt-1 text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {stepMeta[step].desc}
          </p>
        </div>

        {/* Step body */}
        <div className="min-h-[240px]">
          {step === 1 ? (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              {SUPPORTED_LOCALES.map((item) => {
                const selected = locale === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setLocale(item.code)}
                    className="fb-btn flex cursor-pointer items-center justify-between gap-3 p-4 text-left"
                    style={{
                      background: selected
                        ? 'var(--fb-primary-container)'
                        : 'var(--fb-card-bg)',
                      color: selected
                        ? 'var(--fb-on-primary-container)'
                        : 'var(--fb-on-surface)',
                      border: selected
                        ? '2px solid var(--fb-primary)'
                        : '1px solid var(--fb-outline-variant)',
                      borderRadius: 'var(--fb-radius-card)',
                    }}
                  >
                    <span className="flex items-center gap-3">
                      <span
                        className="flex h-10 w-10 items-center justify-center rounded-full"
                        style={{
                          background: selected
                            ? 'var(--fb-primary)'
                            : 'var(--fb-surface-container-high)',
                          color: selected
                            ? 'var(--fb-on-primary)'
                            : 'var(--fb-on-surface-variant)',
                        }}
                      >
                        <Globe size={18} />
                      </span>
                      <span className="flex flex-col">
                        <span className="text-sm font-semibold">
                          {item.nativeName}
                        </span>
                        <span
                          className="text-xs"
                          style={{
                            color: selected
                              ? 'var(--fb-on-primary-container)'
                              : 'var(--fb-on-surface-variant)',
                            opacity: 0.85,
                          }}
                        >
                          {item.name}
                        </span>
                      </span>
                    </span>
                    {selected ? <Check size={16} strokeWidth={3} /> : null}
                  </button>
                );
              })}
            </div>
          ) : step === 2 ? (
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr]">
                <Input
                  autoFocus
                  label={t('onboarding.displayName')}
                  placeholder={t('onboarding.displayNamePlaceholder')}
                  value={profile.displayName}
                  onChange={(e) => setProfile({ displayName: e.target.value })}
                />
                <div
                  className="flex flex-col justify-center px-3.5 py-2"
                  style={{
                    background: 'var(--fb-primary-container)',
                    color: 'var(--fb-on-primary-container)',
                    borderRadius: 'var(--fb-radius-input)',
                  }}
                >
                  <span className="text-[10px] font-semibold opacity-80">
                    {t('onboarding.greetingPreview')}
                  </span>
                  <span className="truncate text-sm font-bold">
                    {greetingPreview}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span
                  className="text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('onboarding.workFieldPrompt')}
                </span>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {WORK_FIELDS.map(({ id, labelKey, icon: Icon }) => {
                    const selected = profile.workField === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setProfile({ workField: id })}
                        className="fb-btn flex cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left text-xs font-medium"
                        style={{
                          background: selected
                            ? 'var(--fb-primary-container)'
                            : 'var(--fb-card-bg)',
                          color: selected
                            ? 'var(--fb-on-primary-container)'
                            : 'var(--fb-on-surface)',
                          border: selected
                            ? '2px solid var(--fb-primary)'
                            : '1px solid var(--fb-outline-variant)',
                          borderRadius: 'var(--fb-radius-input)',
                        }}
                      >
                        <Icon size={15} className="shrink-0" />
                        <span className="truncate">{t(labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : step === 3 ? (
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <DesignSystemPreviewCard
                  kind="m3-expressive"
                  selected={designSystem === 'm3-expressive'}
                  isDark={resolvedTheme === 'dark'}
                  accentHex={previewAccentHex}
                  title={t('titlebar.m3')}
                  description={t('onboarding.m3Desc')}
                  onSelect={() => setDesignSystem('m3-expressive')}
                />
                <DesignSystemPreviewCard
                  kind="liquid-glass"
                  selected={designSystem === 'liquid-glass'}
                  isDark={resolvedTheme === 'dark'}
                  accentHex={previewAccentHex}
                  title={t('titlebar.glass')}
                  description={t('onboarding.glassDesc')}
                  onSelect={() => setDesignSystem('liquid-glass')}
                />
              </div>

              <div
                className="flex flex-col gap-3 p-3.5"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="text-xs font-semibold"
                    style={{ color: 'var(--fb-on-surface)' }}
                  >
                    {t('settings.colorMode')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant={resolvedTheme === 'light' ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setColorMode('light')}
                    >
                      <Sun size={13} />
                      {t('settings.colorMode.light')}
                    </Button>
                    <Button
                      variant={resolvedTheme === 'dark' ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setColorMode('dark')}
                    >
                      <Moon size={13} />
                      {t('settings.colorMode.dark')}
                    </Button>
                  </div>
                </div>

                <AccentColorPicker compact />
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <Card>
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2">
                      <Rocket size={14} />
                      {t('settings.autostart')}
                    </CardTitle>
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
                {autostartError ? (
                  <p className="m-0 mt-2 text-xs" style={{ color: 'var(--fb-error)' }}>
                    {autostartError}
                  </p>
                ) : null}
              </Card>

              <div className="grid gap-3 sm:grid-cols-2">
                <Card
                  variant="interactive"
                  onClick={() => setDataChoice('sample')}
                  style={{
                    border:
                      dataChoice === 'sample'
                        ? '2px solid var(--fb-primary)'
                        : '1px solid var(--fb-outline-variant)',
                    boxShadow:
                      dataChoice === 'sample'
                        ? '0 0 0 2px var(--fb-focus-ring-soft)'
                        : undefined,
                  }}
                >
                  <CardHeader className="mb-0">
                    <CardTitle className="flex items-center gap-2">
                      <Database size={15} />
                      {t('onboarding.loadSample')}
                    </CardTitle>
                    <CardDescription>{t('onboarding.loadSampleDesc')}</CardDescription>
                  </CardHeader>
                </Card>

                <Card
                  variant="interactive"
                  onClick={() => setDataChoice('fresh')}
                  style={{
                    border:
                      dataChoice === 'fresh'
                        ? '2px solid var(--fb-primary)'
                        : '1px solid var(--fb-outline-variant)',
                    boxShadow:
                      dataChoice === 'fresh'
                        ? '0 0 0 2px var(--fb-focus-ring-soft)'
                        : undefined,
                  }}
                >
                  <CardHeader className="mb-0">
                    <CardTitle className="flex items-center gap-2">
                      <PlusSquare size={15} />
                      {t('onboarding.startFresh')}
                    </CardTitle>
                    <CardDescription>{t('onboarding.startFreshDesc')}</CardDescription>
                  </CardHeader>
                </Card>
              </div>
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-3"
          style={{ borderTop: '1px solid var(--fb-divider-color, transparent)' }}
        >
          <Button variant="ghost" size="sm" onClick={skip}>
            {t('onboarding.skip')}
          </Button>

          <div className="flex items-center gap-2">
            {step > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={14} />
                {t('onboarding.back')}
              </Button>
            ) : null}

            {step < TOTAL_STEPS ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS, s + 1))}
              >
                {t('onboarding.next')}
                <ArrowRight size={14} />
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void finish(dataChoice === 'sample')}
              >
                <Check size={14} />
                {t('onboarding.getStarted')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
