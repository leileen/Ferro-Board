import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Monitor,
  Play,
  Sparkles,
  Wrench,
} from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

import {
  CHANGELOG_VERSIONS,
  pickText,
  type ChangelogCategory,
  type ChangelogFeature,
} from './registry';

export const APP_RELEASE_VERSION = '1.1.0';

type FilterKind = 'all' | 'interactive' | 'unseen';

const CATEGORY_META: Record<
  ChangelogCategory,
  {
    icon: typeof Sparkles;
    label: { vi: string; en: string };
    variant: 'accent' | 'default' | 'success';
  }
> = {
  new: {
    icon: Sparkles,
    label: { vi: 'Mới', en: 'New' },
    variant: 'accent',
  },
  improved: {
    icon: Wrench,
    label: { vi: 'Cải tiến', en: 'Improved' },
    variant: 'default',
  },
  'windows-native': {
    icon: Monitor,
    label: { vi: 'Win 10/11 Native', en: 'Win 10/11 Native' },
    variant: 'success',
  },
};

export function ChangelogModal() {
  const locale = useLocaleStore((s) => s.locale);
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const setLastSeenVersion = useSettingsStore((s) => s.setLastSeenVersion);
  const seenFeatureIds = useDemoSandboxStore((s) => s.seenFeatureIds);
  const startDemo = useDemoSandboxStore((s) => s.startDemo);

  const [selectedVersion, setSelectedVersion] = useState(CHANGELOG_VERSIONS[0].version);
  const [filter, setFilter] = useState<FilterKind>('all');

  const isOpen = activeOverlay?.kind === 'whats-new';

  const currentVersionDef = useMemo(
    () =>
      CHANGELOG_VERSIONS.find((v) => v.version === selectedVersion) ??
      CHANGELOG_VERSIONS[0],
    [selectedVersion],
  );

  const unseenCount = useMemo(
    () => currentVersionDef.features.filter((f) => !seenFeatureIds.includes(f.id)).length,
    [currentVersionDef, seenFeatureIds],
  );

  const filteredFeatures = useMemo(() => {
    return currentVersionDef.features.filter((f) => {
      if (filter === 'interactive') return Boolean(f.demoConfig);
      if (filter === 'unseen') return !seenFeatureIds.includes(f.id);
      return true;
    });
  }, [currentVersionDef, filter, seenFeatureIds]);

  const handleClose = () => {
    setLastSeenVersion(APP_RELEASE_VERSION);
    closeOverlay();
  };

  const handleLaunchDemo = (feature: ChangelogFeature) => {
    setLastSeenVersion(APP_RELEASE_VERSION);
    closeOverlay();
    window.setTimeout(() => startDemo(feature), 40);
  };

  const isVi = locale === 'vi';

  const filters: { id: FilterKind; label: string; count?: number }[] = [
    { id: 'all', label: isVi ? 'Tất cả' : 'All' },
    { id: 'interactive', label: isVi ? 'Có Demo tương tác' : 'Interactive Demos' },
    { id: 'unseen', label: isVi ? 'Chưa xem' : 'Unseen', count: unseenCount },
  ];

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      title={isVi ? 'Có gì mới & Demo tương tác' : "What's New & Interactive Demos"}
      description={
        isVi
          ? 'Khám phá từng bản phát hành và chạy thử an toàn ngay trên dữ liệu Sandbox.'
          : 'Explore each release and test features safely in an ephemeral RAM sandbox.'
      }
      maxWidth="64rem"
      bodyScroll={false}
    >
      <div className="fb-changelog-shell">
        {/* Left rail: Version timeline + filters (collapses into horizontal pill strip on compact widths via @container) */}
        <aside className="fb-changelog-rail" aria-label={isVi ? 'Bộ lọc và phiên bản' : 'Filters and timeline'}>
          <div className="fb-changelog-rail-group">
            <span className="fb-changelog-rail-label">
              {isVi ? 'Bộ lọc' : 'Filters'}
            </span>
            <div className="fb-changelog-rail-items">
              {filters.map((item) => {
                const active = filter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(item.id)}
                    className="fb-btn fb-changelog-rail-btn shrink-0 cursor-pointer items-center justify-between gap-2 text-left text-xs"
                    style={{
                      borderRadius: 'var(--fb-radius-nav)',
                      background: active ? 'var(--fb-nav-active-bg)' : 'transparent',
                      color: active ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface-variant)',
                      fontWeight: active ? 600 : 500,
                      border: '1px solid transparent',
                    }}
                  >
                    <span className="whitespace-nowrap">{item.label}</span>
                    {item.count !== undefined ? (
                      <span className="tabular-nums text-[11px] opacity-80">{item.count}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="fb-changelog-rail-divider h-px shrink-0"
            style={{ background: 'var(--fb-divider-color, var(--fb-outline-variant))' }}
          />

          <div className="fb-changelog-rail-group">
            <span className="fb-changelog-rail-label">
              {isVi ? 'Phiên bản' : 'Timeline'}
            </span>
            <div className="fb-changelog-rail-items">
              {CHANGELOG_VERSIONS.map((ver) => {
                const active = ver.version === currentVersionDef.version;
                return (
                  <button
                    key={ver.version}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedVersion(ver.version)}
                    className="fb-btn fb-changelog-rail-btn shrink-0 cursor-pointer flex-col items-start gap-0.5 text-left"
                    style={{
                      borderRadius: 'var(--fb-radius-nav)',
                      background: active ? 'var(--fb-nav-active-bg)' : 'transparent',
                      color: active ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface)',
                      border: '1px solid transparent',
                    }}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="tabular-nums text-xs font-semibold whitespace-nowrap">
                        v{ver.version}
                      </span>
                      {ver.badge ? (
                        <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                          {pickText(ver.badge, locale)}
                        </Badge>
                      ) : null}
                    </span>
                    <span
                      className="fb-changelog-ver-date tabular-nums text-[11px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {ver.releasedAt}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right scrollable detail pane */}
        <section className="fb-changelog-pane">
          <div className="flex flex-col gap-3.5 pb-4">
            <header
              className="rounded-[var(--fb-radius-card)] p-4"
              style={{
                background: 'var(--fb-surface-container)',
                border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent" className="tabular-nums">
                  v{currentVersionDef.version}
                </Badge>
                <span
                  className="text-sm font-semibold leading-snug"
                  style={{ color: 'var(--fb-on-surface)' }}
                >
                  {pickText(currentVersionDef.title, locale)}
                </span>
              </div>
              <p
                className="m-0 mt-1.5 text-xs leading-relaxed"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {pickText(currentVersionDef.subtitle, locale)}
              </p>
            </header>

            {filteredFeatures.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center gap-2 rounded-[var(--fb-radius-card)] p-10 text-center text-xs"
                style={{
                  background: 'var(--fb-surface-container-low)',
                  color: 'var(--fb-on-surface-variant)',
                }}
              >
                <Eye size={18} />
                <span>
                  {isVi
                    ? 'Bạn đã xem hết các mục trong bộ lọc này.'
                    : 'You have explored all items in this filter.'}
                </span>
              </div>
            ) : (
              <div className="fb-changelog-grid">
                {filteredFeatures.map((feature) => {
                  const cat = CATEGORY_META[feature.category];
                  const CatIcon = cat.icon;
                  const seen = seenFeatureIds.includes(feature.id);
                  const isSandbox = feature.demoConfig.mode === 'ephemeral-sandbox';
                  const modeLabel = isSandbox
                    ? 'RAM Sandbox'
                    : feature.demoConfig.mode === 'live-simulator'
                      ? isVi
                        ? 'Simulator 15s'
                        : '15s Simulator'
                      : 'Spotlight Tour';
                  const CtaIcon = isSandbox || feature.demoConfig.simulatorKind === 'deep-work-soundscape'
                    ? Sparkles
                    : Play;
                  const ctaText = pickText(feature.demoConfig.ctaLabel, locale);

                  return (
                    <article
                      key={feature.id}
                      className="flex h-full flex-col justify-between gap-3 rounded-[var(--fb-radius-card)] p-4"
                      style={{
                        background: 'var(--fb-surface-container)',
                        border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
                      }}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={cat.variant} className="gap-1 px-2 py-0.5 text-[10px]">
                            <CatIcon size={11} />
                            {pickText(cat.label, locale)}
                          </Badge>
                          {!seen ? (
                            <span
                              title={isVi ? 'Chưa xem' : 'Unseen'}
                              aria-label={isVi ? 'Chưa xem' : 'Unseen'}
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: 'var(--fb-primary)' }}
                            />
                          ) : null}
                        </div>
                        <h3
                          className="m-0 text-[13px] font-semibold leading-snug"
                          style={{ color: 'var(--fb-on-surface)' }}
                        >
                          {pickText(feature.title, locale)}
                        </h3>
                        <p
                          className="m-0 text-xs leading-relaxed"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {pickText(feature.summary, locale)}
                        </p>
                      </div>

                      <div
                        className="flex items-center justify-between gap-2 pt-2.5"
                        style={{
                          borderTop: '1px solid var(--fb-divider-color, rgba(128,128,128,0.16))',
                        }}
                      >
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {modeLabel}
                        </span>
                        <Button
                          variant="tonal"
                          size="sm"
                          aria-label={`${ctaText} — ${pickText(feature.title, locale)}`}
                          onClick={() => handleLaunchDemo(feature)}
                          className="h-8 shrink-0 px-3 text-xs"
                        >
                          <CtaIcon size={13} />
                          <span>{ctaText}</span>
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Dedicated sticky footer — always visible on every window size */}
      <footer
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-5 py-3"
        style={{
          borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
          background: 'var(--fb-overlay-bg, var(--fb-surface-container-low))',
        }}
      >
        <span
          className="tabular-nums text-xs"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {isVi
            ? `v${currentVersionDef.version} · ${currentVersionDef.releasedAt} · ${filteredFeatures.length} mục`
            : `v${currentVersionDef.version} · ${currentVersionDef.releasedAt} · ${filteredFeatures.length} items`}
        </span>
        <Button variant="primary" size="sm" onClick={handleClose} className="h-8 px-4 text-xs">
          <CheckCircle2 size={14} />
          <span>{isVi ? 'Đã hiểu' : 'Got it'}</span>
        </Button>
      </footer>
    </Dialog>
  );
}
