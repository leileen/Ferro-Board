import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Command,
  Database,
  FileText,
  GripVertical,
  Home,
  Image as ImageIcon,
  Kanban,
  Keyboard,
  LayoutGrid,
  ListChecks,
  Moon,
  Palette,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Terminal,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import {
  Badge,
  Button,
  Card,
  Dialog,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const TOTAL_STEPS = 5;

export function QuickGuideDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const markQuickGuideSeen = useSettingsStore((s) => s.markQuickGuideSeen);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);

  const { designSystem, resolvedTheme, setDesignSystem, setColorMode } =
    useTheme();

  const isOpen = activeOverlay?.kind === 'quick-guide';
  const [step, setStep] = useState(1);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
    }
  }, [isOpen]);

  const handleDismiss = useCallback(() => {
    markQuickGuideSeen();
    closeOverlay();
  }, [markQuickGuideSeen, closeOverlay]);

  const handleFinish = useCallback(() => {
    markQuickGuideSeen();
    setActiveView('board');
    closeOverlay();
  }, [markQuickGuideSeen, setActiveView, closeOverlay]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (step < TOTAL_STEPS) {
          setStep((s) => Math.min(TOTAL_STEPS, s + 1));
        } else {
          handleFinish();
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setStep((s) => Math.max(1, s - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, step, handleFinish]);

  const stepMeta: Record<number, { title: string; desc: string }> = {
    1: { title: t('quickGuide.step1.title'), desc: t('quickGuide.step1.desc') },
    2: { title: t('quickGuide.step2.title'), desc: t('quickGuide.step2.desc') },
    3: { title: t('quickGuide.step3.title'), desc: t('quickGuide.step3.desc') },
    4: { title: t('quickGuide.step4.title'), desc: t('quickGuide.step4.desc') },
    5: { title: t('quickGuide.step5.title'), desc: t('quickGuide.step5.desc') },
  };

  return (
    <Dialog
      open={isOpen}
      onClose={handleDismiss}
      title={t('quickGuide.title')}
      description={t('quickGuide.stepLabel', { current: step, total: TOTAL_STEPS })}
      maxWidth="42rem"
    >
      <div className="flex flex-col gap-5">
        {/* Progress indicator */}
        <div className="flex items-center gap-2" aria-label="Quick guide progress">
          {[1, 2, 3, 4, 5].map((idx) => {
            const active = idx === step;
            const completed = idx < step;
            return (
              <button
                key={idx}
                type="button"
                aria-label={`${t('quickGuide.stepLabel', { current: idx, total: TOTAL_STEPS })}: ${stepMeta[idx].title}`}
                onClick={() => setStep(idx)}
                className="flex flex-1 cursor-pointer items-center border-0 bg-transparent p-0"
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
          <div className="mb-1.5 flex items-center gap-2">
            <Badge variant="accent" className="tabular-nums text-[10px]">
              {step} / {TOTAL_STEPS}
            </Badge>
            <h3
              className="m-0 text-lg font-bold"
              style={{
                color: 'var(--fb-on-surface)',
                letterSpacing: 'var(--fb-tracking-title)',
              }}
            >
              {stepMeta[step].title}
            </h3>
          </div>
          <p
            className="m-0 text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {stepMeta[step].desc}
          </p>
        </div>

        {/* Step body */}
        <div className="min-h-[210px]">
          {step === 1 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { icon: Home, label: t('nav.home'), desc: t('quickGuide.step1.home') },
                { icon: LayoutGrid, label: t('nav.overview'), desc: t('quickGuide.step1.overview') },
                { icon: Kanban, label: t('nav.board'), desc: t('quickGuide.step1.board') },
                { icon: CalendarRange, label: t('nav.cycles'), desc: t('quickGuide.step1.cycles') },
              ].map(({ icon: Icon, label, desc }) => (
                <Card key={label} className="flex flex-col gap-1.5 p-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={{
                        background: 'var(--fb-primary-container)',
                        color: 'var(--fb-on-primary-container)',
                      }}
                    >
                      <Icon size={16} />
                    </span>
                    <span
                      className="text-sm font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {label}
                    </span>
                  </div>
                  <p
                    className="m-0 text-xs"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {desc}
                  </p>
                </Card>
              ))}
            </div>
          ) : step === 2 ? (
            <div className="flex flex-col gap-2.5">
              <div
                className="flex items-center justify-between gap-3 px-3.5 py-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      background: 'var(--fb-primary-container)',
                      color: 'var(--fb-on-primary-container)',
                    }}
                  >
                    <Command size={15} />
                  </span>
                  <span className="text-xs" style={{ color: 'var(--fb-on-surface)' }}>
                    {t('quickGuide.step2.palette')}
                  </span>
                </div>
                <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                  Ctrl K
                </Badge>
              </div>

              <div
                className="flex items-center justify-between gap-3 px-3.5 py-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      background: 'var(--fb-primary-container)',
                      color: 'var(--fb-on-primary-container)',
                    }}
                  >
                    <GripVertical size={15} />
                  </span>
                  <span className="text-xs" style={{ color: 'var(--fb-on-surface)' }}>
                    {t('quickGuide.step2.dnd')}
                  </span>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  DnD
                </Badge>
              </div>

              <Card className="flex flex-col gap-2.5 p-3.5">
                <p
                  className="m-0 text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface)' }}
                >
                  {t('quickGuide.step2.panel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="default" className="inline-flex items-center gap-1.5 px-2.5 py-1">
                    <ListChecks size={12} />
                    {t('quickGuide.step2.subtasks')}
                  </Badge>
                  <Badge variant="default" className="inline-flex items-center gap-1.5 px-2.5 py-1">
                    <FileText size={12} />
                    {t('quickGuide.step2.markdown')}
                  </Badge>
                  <Badge variant="default" className="inline-flex items-center gap-1.5 px-2.5 py-1">
                    <Clock size={12} />
                    {t('quickGuide.step2.time')}
                  </Badge>
                </div>
              </Card>
            </div>
          ) : step === 3 ? (
            <div className="flex flex-col gap-3">
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <span
                  className="text-xs font-semibold"
                  style={{ color: 'var(--fb-on-surface)' }}
                >
                  {t('quickGuide.tryNow')}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant={designSystem === 'm3-expressive' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setDesignSystem('m3-expressive')}
                  >
                    {t('titlebar.m3')}
                  </Button>
                  <Button
                    variant={designSystem === 'liquid-glass' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setDesignSystem('liquid-glass')}
                  >
                    {t('titlebar.glass')}
                  </Button>
                  <Button
                    variant="tonal"
                    size="icon"
                    aria-label={t('titlebar.toggleMode')}
                    onClick={() => setColorMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
                  >
                    {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                  </Button>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                {[
                  {
                    icon: Palette,
                    title: t('quickGuide.step3.accent'),
                    desc: t('quickGuide.step3.accentDesc'),
                  },
                  {
                    icon: ImageIcon,
                    title: t('quickGuide.step3.wallpaper'),
                    desc: t('quickGuide.step3.wallpaperDesc'),
                  },
                  {
                    icon: Sparkles,
                    title: t('quickGuide.step3.glass'),
                    desc: t('quickGuide.step3.glassDesc'),
                  },
                ].map(({ icon: Icon, title, desc }) => (
                  <Card key={title} className="flex flex-col gap-1.5 p-3">
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{
                        background: 'var(--fb-primary-container)',
                        color: 'var(--fb-on-primary-container)',
                      }}
                    >
                      <Icon size={14} />
                    </span>
                    <span
                      className="text-xs font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {title}
                    </span>
                    <span
                      className="text-[11px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {desc}
                    </span>
                  </Card>
                ))}
              </div>
            </div>
          ) : step === 4 ? (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Card className="flex flex-col gap-1.5 p-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{
                        background: 'var(--fb-primary-container)',
                        color: 'var(--fb-on-primary-container)',
                      }}
                    >
                      <Database size={14} />
                    </span>
                    <span
                      className="text-xs font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {t('quickGuide.step4.sqlite')}
                    </span>
                  </div>
                  <p
                    className="m-0 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('quickGuide.step4.sqliteDesc')}
                  </p>
                </Card>

                <Card className="flex flex-col gap-1.5 p-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{
                        background: 'var(--fb-primary-container)',
                        color: 'var(--fb-on-primary-container)',
                      }}
                    >
                      <RefreshCw size={14} />
                    </span>
                    <span
                      className="text-xs font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {t('quickGuide.step4.reload')}
                    </span>
                  </div>
                  <p
                    className="m-0 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('quickGuide.step4.reloadDesc')}
                  </p>
                </Card>
              </div>

              <div
                className="flex flex-col gap-2 px-3.5 py-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-2 text-xs font-semibold"
                    style={{ color: 'var(--fb-on-surface)' }}
                  >
                    <Terminal size={14} />
                    {t('quickGuide.step4.cli')}
                  </span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    ferroboard mcp
                  </Badge>
                </div>
                <p
                  className="m-0 text-[11px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('quickGuide.step4.cliDesc')}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div
                className="flex items-center gap-3 px-4 py-3.5"
                style={{
                  background: 'var(--fb-primary-container)',
                  color: 'var(--fb-on-primary-container)',
                  borderRadius: 'var(--fb-radius-card)',
                }}
              >
                <CheckCircle2 size={22} className="shrink-0" />
                <span className="text-xs font-semibold">
                  {t('quickGuide.step5.desc')}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {[
                  { icon: Command, badge: 'Ctrl K', text: t('quickGuide.step5.tipPalette') },
                  { icon: Keyboard, badge: '?', text: t('quickGuide.step5.tipShortcuts') },
                  { icon: Settings, badge: t('settings.tab.general'), text: t('quickGuide.step5.tipSettings') },
                ].map(({ icon: Icon, badge, text }) => (
                  <div
                    key={badge}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    style={{
                      background: 'var(--fb-surface-container)',
                      borderRadius: 'var(--fb-radius-input)',
                    }}
                  >
                    <span
                      className="flex min-w-0 items-center gap-2.5 text-xs"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      <Icon size={14} className="shrink-0" />
                      <span>{text}</span>
                    </span>
                    <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                      {badge}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-3"
          style={{ borderTop: '1px solid var(--fb-divider-color, transparent)' }}
        >
          <Button variant="ghost" size="sm" onClick={handleDismiss}>
            {t('quickGuide.skip')}
          </Button>

          <div className="flex items-center gap-2">
            {step > 1 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={14} />
                {t('quickGuide.back')}
              </Button>
            ) : null}

            {step < TOTAL_STEPS ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS, s + 1))}
              >
                {t('quickGuide.next')}
                <ArrowRight size={14} />
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={handleFinish}>
                <Check size={14} />
                {t('quickGuide.finish')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
