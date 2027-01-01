import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clock,
  Database,
  FileText,
  Filter,
  Flame,
  Home,
  Inbox,
  Kanban,
  Keyboard,
  LayoutGrid,
  Network,
  Pin as PinIcon,
  Plus,
  Settings,
  ShieldCheck,
  Star,
  Table2,
  Trash2,
} from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import {
  Badge,
  Button,
  SlidingIndicator,
  Tooltip,
  useSlidingIndicator,
} from '@/design-system/primitives';
import { useT, type TranslationKey } from '@/i18n';
import type { WorkspaceView } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import {
  detectSavedViewBrokenRefs,
  useSavedViewsStore,
} from '@/stores/useSavedViewsStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { VaultSidebarPill } from '@/features/vaults/VaultSidebarPill';

const SAVED_VIEW_ICONS: Record<string, typeof Bookmark> = {
  bookmark: Bookmark,
  flame: Flame,
  clock: Clock,
  filter: Filter,
  star: Star,
  inbox: Inbox,
};

interface SidebarProps {
  open: boolean;
  isCompact: boolean;
  onCloseCompact: () => void;
}

const NAV_ITEMS: { id: WorkspaceView; labelKey: TranslationKey; icon: typeof Home }[] = [
  { id: 'home', labelKey: 'nav.home', icon: Home },
  { id: 'overview', labelKey: 'nav.overview', icon: LayoutGrid },
  { id: 'board', labelKey: 'nav.board', icon: Kanban },
  { id: 'table', labelKey: 'nav.table', icon: Table2 },
  { id: 'docs', labelKey: 'nav.docs', icon: FileText },
  { id: 'calendar', labelKey: 'nav.calendar', icon: CalendarDays },
  { id: 'gantt', labelKey: 'nav.gantt', icon: CalendarClock },
  { id: 'graph', labelKey: 'nav.graph', icon: Network },
  { id: 'mission-control', labelKey: 'nav.missionControl', icon: ShieldCheck },
  { id: 'insights', labelKey: 'nav.insights', icon: BarChart3 },
  { id: 'cycles', labelKey: 'nav.cycles', icon: CalendarRange },
];

export function Sidebar({ open, isCompact, onCloseCompact }: SidebarProps) {
  const t = useT();
  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const activeView = useWorkspaceStore((s) => s.activeView);
  const pins = useWorkspaceStore((s) => s.pins);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const modules = useWorkspaceStore((s) => s.modules);
  const cycles = useWorkspaceStore((s) => s.cycles);
  const labels = useWorkspaceStore((s) => s.labels);
  const health = useWorkspaceStore((s) => s.health);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const savedViews = useSavedViewsStore((s) => s.views);
  const activeSavedViewId = useSavedViewsStore((s) => s.activeViewId);
  const hydrateSavedViews = useSavedViewsStore((s) => s.hydrate);
  const selectSavedView = useSavedViewsStore((s) => s.selectView);
  const deleteSavedView = useSavedViewsStore((s) => s.deleteView);

  useEffect(() => {
    void hydrateSavedViews();
  }, [hydrateSavedViews]);

  const navRef = useRef<HTMLElement>(null);
  const projectsListRef = useRef<HTMLUListElement>(null);

  const navLensRect = useSlidingIndicator(navRef, open ? activeView : null);
  const projectLensRect = useSlidingIndicator(
    projectsListRef,
    open ? `${activeProjectId ?? ''}:${projects.length}` : null,
  );

  if (!open) return null;

  const resolvePinLabel = (kind: string, itemId: string) => {
    if (kind === 'task') {
      return tasks.find((item) => item.id === itemId)?.title ?? 'Pinned task';
    }
    if (kind === 'cycle') {
      return cycles.find((c) => c.id === itemId)?.name ?? 'Pinned cycle';
    }
    return modules.find((m) => m.id === itemId)?.name ?? 'Pinned module';
  };

  const sidebarBody = (
    <aside
      aria-label="Workspace navigation"
      className="fb-sidebar flex h-full shrink-0 flex-col overflow-hidden"
      style={{ zIndex: 'var(--fb-z-sidebar)' }}
    >
      <VaultSidebarPill />

      {/* Navigation Views with Sliding Glass Lens / M3 Expressive Pill */}
      <nav ref={navRef} className="relative flex flex-col gap-0.5 px-3 pt-2.5">
        <SlidingIndicator rect={navLensRect} variant="nav" />
        {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveView(id);
                if (isCompact) onCloseCompact();
              }}
              aria-current={active ? 'page' : undefined}
              data-sliding-active={active ? 'true' : undefined}
              data-tour-id={`sidebar.nav-${id}`}
              className="fb-btn relative z-10 flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-xs"
              style={{
                borderRadius: 'var(--fb-radius-nav)',
                background: 'transparent',
                color: active
                  ? 'var(--fb-nav-active-fg)'
                  : 'var(--fb-on-surface-variant)',
                fontWeight: active ? 'var(--fb-weight-label, 600)' : 500,
                border: '1px solid transparent',
              }}
            >
              <Icon size={15} />
              <span>{t(labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <div
        className="mx-3 my-3 h-px"
        style={{ background: 'var(--fb-divider-color, transparent)' }}
      />

      {/* Scrollable middle: Saved Views + Pins + Projects */}
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        {savedViews.length > 0 ? (
          <section className="mb-4">
            <div
              className="mb-1.5 flex items-center gap-1.5 px-2 text-[11px]"
              style={{
                color: 'var(--fb-on-surface-variant)',
                fontWeight: 'var(--fb-weight-label, 600)',
              }}
            >
              <Bookmark size={11} />
              <span>{t('savedViews.title')}</span>
            </div>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {savedViews.map((sv) => {
                const Icon = SAVED_VIEW_ICONS[sv.icon] ?? Bookmark;
                const active = activeSavedViewId === sv.id && activeView === 'board';
                const broken = detectSavedViewBrokenRefs(
                  sv,
                  projects,
                  sv.projectId === activeProjectId ? labels : labels,
                  sv.projectId === activeProjectId ? modules : modules,
                  sv.projectId === activeProjectId ? cycles : cycles,
                );
                return (
                  <li key={sv.id} className="group flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectSavedView(sv.id);
                        if (target?.projectId && projects.some((p) => p.id === target.projectId)) {
                          void selectProject(target.projectId);
                        }
                        setActiveView('board');
                        if (isCompact) onCloseCompact();
                      }}
                      className="fb-btn flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 text-left text-xs"
                      style={{
                        borderRadius: 'var(--fb-radius-nav)',
                        background: active ? 'var(--fb-nav-active-bg)' : 'transparent',
                        color: active ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface)',
                        border: '1px solid transparent',
                      }}
                    >
                      <Icon size={12} className="shrink-0" />
                      <span className="truncate">{sv.name}</span>
                      {broken.projectMissing ||
                      (sv.projectId === activeProjectId &&
                        (broken.labelMissing || broken.moduleMissing || broken.cycleMissing)) ? (
                        <Tooltip content={t('savedViews.brokenRef')}>
                          <AlertTriangle size={11} className="shrink-0" style={{ color: '#d97706' }} />
                        </Tooltip>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      aria-label={t('common.delete')}
                      onClick={() => {
                        void deleteSavedView(sv.id).then(() => {
                          useToastStore.getState().pushToast({
                            tone: 'info',
                            message: t('savedViews.deletedToast', { name: sv.name }),
                          });
                        });
                      }}
                      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 transition-opacity group-hover:opacity-75 hover:opacity-100"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {pins.length > 0 ? (
          <section className="mb-4">
            <div
              className="mb-1.5 flex items-center gap-1.5 px-2 text-[11px]"
              style={{
                color: 'var(--fb-on-surface-variant)',
                fontWeight: 'var(--fb-weight-label, 600)',
              }}
            >
              <PinIcon size={11} />
              <span>{t('nav.pinned')}</span>
            </div>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {pins.map((pin) => (
                <li key={pin.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (pin.kind === 'task') {
                        openOverlay({ kind: 'task-sheet', taskId: pin.item_id });
                      } else if (pin.kind === 'cycle') {
                        setActiveView('cycles');
                      }
                      if (isCompact) onCloseCompact();
                    }}
                    className="fb-btn flex h-7 w-full cursor-pointer items-center justify-between gap-2 px-2 text-left text-xs"
                    style={{
                      borderRadius: 'var(--fb-radius-nav)',
                      color: 'var(--fb-on-surface)',
                      background: 'transparent',
                      border: '1px solid transparent',
                    }}
                  >
                    <span className="truncate">
                      {resolvePinLabel(pin.kind, pin.item_id)}
                    </span>
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {pin.kind}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span
              className="text-[11px]"
              style={{
                color: 'var(--fb-on-surface-variant)',
                fontWeight: 'var(--fb-weight-label, 600)',
              }}
            >
              {t('nav.projects')}
            </span>
            <Tooltip content={t('nav.newProject')}>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => openOverlay({ kind: 'create-project' })}
                aria-label={t('nav.newProject')}
              >
                <Plus size={14} />
              </Button>
            </Tooltip>
          </div>

          {projects.length === 0 ? (
            <p
              className="px-2 py-2 text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('nav.noProjects')}
            </p>
          ) : (
            <ul
              ref={projectsListRef}
              className="relative m-0 flex list-none flex-col gap-0.5 p-0"
            >
              <SlidingIndicator rect={projectLensRect} variant="nav" />
              {projects.map((project) => {
                const selected = project.id === activeProjectId;
                const dotColor =
                  project.theme_colors[0] ?? paletteHex(project.color);
                return (
                  <li key={project.id} className="relative z-10">
                    <button
                      type="button"
                      data-sliding-active={selected ? 'true' : undefined}
                      onClick={() => {
                        void selectProject(project.id);
                        if (isCompact) onCloseCompact();
                      }}
                      className="fb-btn flex h-8 w-full cursor-pointer items-center justify-between gap-2 px-2.5 text-left text-xs"
                      style={{
                        borderRadius: 'var(--fb-radius-nav)',
                        background: 'transparent',
                        color: selected
                          ? 'var(--fb-nav-active-fg)'
                          : 'var(--fb-on-surface)',
                        fontWeight: selected ? 'var(--fb-weight-label, 600)' : 500,
                        border: '1px solid transparent',
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: dotColor }}
                        />
                        <span className="truncate">{project.name}</span>
                      </span>
                      <span
                        className="tabular-nums shrink-0 text-[10px]"
                        style={{
                          color: selected
                            ? 'var(--fb-nav-active-fg)'
                            : 'var(--fb-on-surface-variant)',
                          fontWeight: 'var(--fb-weight-label, 600)',
                          opacity: selected ? 0.9 : 0.85,
                        }}
                      >
                        {project.key}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Footer: Settings + Shortcuts + DB status */}
      <div
        className="flex flex-col gap-1 px-2.5 py-2.5"
        style={{ borderTop: '1px solid var(--fb-divider-color, transparent)' }}
      >
        <div className="flex items-center justify-between gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 flex-1 justify-start px-2 text-xs"
            onClick={() => {
              openOverlay({ kind: 'settings' });
              if (isCompact) onCloseCompact();
            }}
          >
            <Settings size={14} />
            {t('common.settings')}
          </Button>
          <Tooltip content={t('nav.shortcuts')}>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={t('nav.shortcuts')}
              onClick={() => {
                openOverlay({ kind: 'shortcuts' });
                if (isCompact) onCloseCompact();
              }}
            >
              <Keyboard size={14} />
            </Button>
          </Tooltip>
        </div>

        <div
          className="flex items-center justify-between gap-2 px-2 py-0.5 text-[10px]"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Database size={11} />
            <span className="truncate">
              {health?.ok ? 'SQLite WAL Ready' : 'Connecting…'}
            </span>
          </span>
          {health ? (
            <span className="tabular-nums shrink-0">v{health.dataVersion}</span>
          ) : null}
        </div>
      </div>
    </aside>
  );

  if (isCompact) {
    return (
      <div
        className="fixed inset-0 flex"
        style={{
          top: 'calc(var(--fb-titlebar-height) + var(--fb-shell-padding))',
          zIndex: 'var(--fb-z-sidebar)',
        }}
      >
        <div
          className="fb-scrim absolute inset-0"
          onClick={onCloseCompact}
          aria-hidden="true"
        />
        <div
          className="relative h-full"
          style={{ padding: 'var(--fb-shell-padding)' }}
        >
          {sidebarBody}
        </div>
      </div>
    );
  }

  return sidebarBody;
}
