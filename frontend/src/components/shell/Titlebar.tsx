import { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Columns2,
  Copy,
  Gift,
  Layers,
  Minus,
  Moon,
  PanelLeft,
  PictureInPicture2,
  Search,
  Sparkles,
  Square,
  Sun,
  Timer,
  X,
} from 'lucide-react';

import { FerroLogo } from '@/components/FerroLogo';
import { useTheme } from '@/design-system/ThemeProvider';
import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import {
  closeWindow,
  isTauri,
  isWindowMaximized,
  listActiveAgentClaims,
  minimizeWindow,
  toggleMaximizeWindow,
  toggleWidgetWindow,
} from '@/lib/tauri';
import type { Project } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { canUseSplitView, useSplitViewStore } from '@/stores/useSplitViewStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { APP_RELEASE_VERSION } from '@/features/changelog/ChangelogModal';
import { LanSyncTopbarIndicator } from '@/features/lan-sync/LanSyncTopbarIndicator';

interface TitlebarProps {
  activeProject: Project | null;
  onToggleSidebar: () => void;
  sidebarOpen: boolean;
  unreadNotifications?: number;
}

export function Titlebar({
  activeProject,
  onToggleSidebar,
  sidebarOpen,
  unreadNotifications = 0,
}: TitlebarProps) {
  const t = useT();
  const { designSystem, resolvedTheme, toggleDesignSystem, cycleColorMode } =
    useTheme();
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const lastSeenVersion = useSettingsStore((s) => s.lastSeenVersion);
  const hasUnreadChangelog = lastSeenVersion !== APP_RELEASE_VERSION;
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const pendingReload = useWorkspaceStore((s) => s.pendingReload);
  const splitEnabled = useSplitViewStore((s) => s.enabled);
  const toggleSplitView = useSplitViewStore((s) => s.toggle);
  const focusStatus = useFocusStore((s) => s.status);
  const focusRemaining = useFocusStore((s) => s.remainingSeconds);
  const focusClock = `${String(Math.floor(focusRemaining / 60)).padStart(2, '0')}:${String(focusRemaining % 60).padStart(2, '0')}`;
  const [maximized, setMaximized] = useState(false);
  const [activeClaimCount, setActiveClaimCount] = useState(0);
  const inTauri = isTauri();

  useEffect(() => {
    let active = true;
    void listActiveAgentClaims()
      .then((claims) => {
        if (active) setActiveClaimCount(claims.length);
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      active = false;
    };
  }, [externalSyncCount]);

  useEffect(() => {
    if (!inTauri) return;
    let active = true;
    const sync = async () => {
      try {
        const next = await isWindowMaximized();
        if (active) setMaximized(next);
      } catch {
        // ignore
      }
    };
    void sync();
    window.addEventListener('resize', sync);
    return () => {
      active = false;
      window.removeEventListener('resize', sync);
    };
  }, [inTauri]);

  const handleToggleMaximize = async () => {
    await toggleMaximizeWindow();
    if (inTauri) {
      setMaximized(await isWindowMaximized());
    }
  };

  return (
    <header
      className="fb-titlebar relative flex shrink-0 select-none items-center justify-between gap-2 px-2.5"
      style={{ zIndex: 'var(--fb-z-titlebar)' }}
      data-tauri-drag-region
    >
      {/* Left: Sidebar toggle + brand + active project */}
      <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
        <Tooltip content={sidebarOpen ? t('titlebar.hideSidebar') : t('titlebar.showSidebar')}>
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? t('titlebar.hideSidebar') : t('titlebar.showSidebar')}
            aria-pressed={sidebarOpen}
          >
            <PanelLeft size={16} />
          </Button>
        </Tooltip>

        <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
          <FerroLogo size={24} className="shrink-0" />
          <span
            className="truncate text-xs font-semibold"
            style={{
              color: 'var(--fb-on-surface)',
              letterSpacing: 'var(--fb-tracking-title)',
            }}
            data-tauri-drag-region
          >
            Ferro Board
          </span>
          {activeProject ? (
            <>
              <span
                aria-hidden="true"
                className="hidden text-xs md:inline"
                style={{ color: 'var(--fb-outline)' }}
                data-tauri-drag-region
              >
                /
              </span>
              <span
                className="hidden truncate text-xs font-medium md:inline"
                style={{ color: 'var(--fb-on-surface-variant)' }}
                data-tauri-drag-region
              >
                {activeProject.name}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {/* Center: Command Palette trigger */}
      <div className="flex min-w-0 flex-1 justify-center px-1 sm:px-2" data-tauri-drag-region>
        <button
          type="button"
          onClick={() => openOverlay({ kind: 'command-palette' })}
          className="fb-btn fb-btn-expressive flex h-8 w-full max-w-[180px] cursor-pointer items-center justify-between gap-2 px-3 text-xs md:max-w-[260px] lg:max-w-xs"
          style={{
            background: 'var(--fb-input-bg)',
            border: '1px solid var(--fb-input-border)',
            color: 'var(--fb-on-surface-variant)',
          }}
          aria-label="Open Command Palette"
        >
          <span className="flex items-center gap-2 truncate">
            <Search size={13} />
            <span className="truncate">{t('titlebar.searchPlaceholder')}</span>
          </span>
          <kbd
            className="tabular-nums hidden shrink-0 px-1.5 py-0.5 text-[10px] font-medium sm:inline-block"
            style={{
              background: 'var(--fb-surface-container-highest)',
              color: 'var(--fb-on-surface-variant)',
              borderRadius: 'var(--fb-radius-badge)',
            }}
          >
            Ctrl K
          </kbd>
        </button>
      </div>

      {/* Right: Sync/ReloadGuard indicator, DS switcher, Theme toggle, Window controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        {pendingReload ? (
          <Badge variant="warning" dot className="hidden md:inline-flex">
            {t('titlebar.reloadQueued')}
          </Badge>
        ) : externalSyncCount > 0 ? (
          <Badge variant="success" dot className="tabular-nums hidden md:inline-flex">
            {t('titlebar.synced', { count: externalSyncCount })}
          </Badge>
        ) : null}

        <LanSyncTopbarIndicator />

        <Tooltip content={t('whatsNew.openBtn')}>
          <Button
            variant="ghost"
            size="icon"
            className="relative h-7 w-7"
            data-tour-id="topbar.changelog"
            onClick={() => openOverlay({ kind: 'whats-new' })}
            aria-label={t('whatsNew.openBtn')}
          >
            <Gift size={14} />
            {hasUnreadChangelog ? (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 h-2 w-2 rounded-full"
                style={{
                  background: 'var(--fb-primary)',
                  boxShadow: '0 0 0 2px var(--fb-surface)',
                }}
              />
            ) : null}
          </Button>
        </Tooltip>

        <Tooltip content={t('inbox.title')}>
          <Button
            variant={unreadNotifications > 0 ? 'tonal' : 'ghost'}
            size={unreadNotifications > 0 ? 'sm' : 'icon'}
            className={
              unreadNotifications > 0
                ? 'tabular-nums h-7 px-2 text-[11px]'
                : 'h-7 w-7'
            }
            onClick={() => openOverlay({ kind: 'notification-inbox' })}
            aria-label={t('inbox.title')}
          >
            <Bell size={14} />
            {unreadNotifications > 0 ? <span>{unreadNotifications}</span> : null}
          </Button>
        </Tooltip>

        <Tooltip content={t('agentFeed.topbarTooltip', { count: activeClaimCount })}>
          <Button
            variant={activeClaimCount > 0 ? 'tonal' : 'ghost'}
            size={activeClaimCount > 0 ? 'sm' : 'icon'}
            className={
              activeClaimCount > 0
                ? 'tabular-nums h-7 px-2 text-[11px]'
                : 'h-7 w-7'
            }
            data-tour-id="topbar.agent"
            onClick={() => openOverlay({ kind: 'agent-activity' })}
            aria-label={t('agentFeed.title')}
          >
            <Bot size={14} />
            {activeClaimCount > 0 ? <span>{activeClaimCount}</span> : null}
          </Button>
        </Tooltip>

        <Tooltip content={t('focus.title')}>
          <Button
            variant={focusStatus === 'running' ? 'primary' : 'ghost'}
            size={focusStatus === 'running' ? 'sm' : 'icon'}
            className={
              focusStatus === 'running'
                ? 'tabular-nums h-7 px-2.5 text-[11px]'
                : 'h-7 w-7'
            }
            data-tour-id="topbar.focus"
            onClick={() => openOverlay({ kind: 'focus-mode' })}
            aria-label={t('focus.title')}
          >
            <Timer size={14} />
            {focusStatus === 'running' ? <span>{focusClock}</span> : null}
          </Button>
        </Tooltip>

        <Tooltip content={t('splitView.toggle')}>
          <Button
            variant={splitEnabled ? 'tonal' : 'ghost'}
            size="icon"
            className="h-7 w-7"
            aria-label={t('splitView.toggle')}
            aria-pressed={splitEnabled}
            onClick={() => {
              if (!splitEnabled && !canUseSplitView(window.innerWidth)) {
                useToastStore.getState().pushToast({
                  tone: 'warning',
                  message: t('splitView.tooNarrow'),
                });
                return;
              }
              toggleSplitView();
            }}
          >
            <Columns2 size={14} />
          </Button>
        </Tooltip>

        <Tooltip content={t('widget.toggle')}>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => void toggleWidgetWindow()}
            aria-label={t('widget.toggle')}
          >
            <PictureInPicture2 size={14} />
          </Button>
        </Tooltip>

        <Tooltip content={t('titlebar.switchDs')}>
          <Button
            variant="tonal"
            size="sm"
            data-tour-id="topbar.design-system"
            onClick={toggleDesignSystem}
            className="h-7 px-2.5 text-[11px]"
            aria-label={t('titlebar.switchDs')}
          >
            {designSystem === 'm3-expressive' ? (
              <>
                <Sparkles size={13} />
                <span className="hidden sm:inline">{t('titlebar.m3')}</span>
              </>
            ) : (
              <>
                <Layers size={13} />
                <span className="hidden sm:inline">{t('titlebar.glass')}</span>
              </>
            )}
          </Button>
        </Tooltip>

        <Tooltip content={t('titlebar.toggleMode')}>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            data-tour-id="topbar.theme-mode"
            onClick={cycleColorMode}
            aria-label={t('titlebar.toggleMode')}
          >
            {resolvedTheme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </Button>
        </Tooltip>

        <div
          aria-hidden="true"
          className="mx-0.5 h-4 w-px"
          style={{ background: 'var(--fb-divider-color, transparent)' }}
        />

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-8"
            onClick={() => void minimizeWindow()}
            aria-label="Minimize window"
          >
            <Minus size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-8"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? 'Restore window' : 'Maximize window'}
          >
            {maximized ? <Copy size={12} /> : <Square size={12} />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-8"
            onClick={() => void closeWindow()}
            aria-label="Close window"
          >
            <X size={14} />
          </Button>
        </div>
      </div>
    </header>
  );
}
