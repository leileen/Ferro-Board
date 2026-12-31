import { Sunrise } from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import {
  Badge,
  Button,
  RollingNumber,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { useLocaleStore, useT, type TranslationKey } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

import type { HomeMode } from './homeUtils';

interface HomeHeaderProps {
  today: string;
  openCount: number;
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
}

export function HomeHeader({
  today,
  openCount,
  mode,
  onModeChange,
}: HomeHeaderProps) {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const { designSystem } = useTheme();
  const profile = useSettingsStore((s) => s.profile);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const hour = new Date().getHours();
  const greetingKey: TranslationKey =
    hour >= 5 && hour < 12
      ? 'home.greeting.morning'
      : hour >= 12 && hour < 18
        ? 'home.greeting.afternoon'
        : 'home.greeting.evening';
  const displayName = profile.displayName.trim();
  const greeting = displayName
    ? `${t(greetingKey)}, ${displayName}`
    : t(greetingKey);

  const fieldLabelKey = `workField.${profile.workField}` as TranslationKey;

  const formattedDate = new Date(`${today}T00:00:00`).toLocaleDateString(
    locale === 'vi' ? 'vi-VN' : 'en-US',
    {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    },
  );

  return (
    <header className="mx-auto flex w-full max-w-[1380px] flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1
          className="fb-page-title m-0"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {greeting}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span
            className="tabular-nums text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {formattedDate}
          </span>
          <span
            aria-hidden="true"
            className="text-xs"
            style={{ color: 'var(--fb-outline)' }}
          >
            ·
          </span>
          <span
            className="tabular-nums inline-flex items-center gap-1 text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            <RollingNumber value={openCount} />
            <span>{t('overview.open')}</span>
          </span>
          <Badge variant="accent" dot className="text-[10px]">
            {t(fieldLabelKey)}
          </Badge>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="tonal"
          size="sm"
          onClick={() => openOverlay({ kind: 'daily-review' })}
          className="shrink-0"
        >
          <Sunrise size={14} />
          <span>{t('dailyReview.openBtn')}</span>
        </Button>

        <Tabs value={mode} onValueChange={(v) => onModeChange(v as HomeMode)}>
          <TabsList measureKey={`${locale}:${designSystem}`}>
            <TabsTrigger value="day">{t('home.mode.day')}</TabsTrigger>
            <TabsTrigger value="week">{t('home.mode.week')}</TabsTrigger>
            <TabsTrigger value="focus">{t('home.mode.focus')}</TabsTrigger>
            <TabsTrigger value="cards">{t('home.mode.cards')}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </header>
  );
}
