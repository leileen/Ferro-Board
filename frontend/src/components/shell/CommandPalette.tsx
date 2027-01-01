import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Cloud,
  Columns2,
  Compass,
  Database,
  FolderPlus,
  History,
  Home,
  Kanban,
  Keyboard,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Moon,
  Network,
  PictureInPicture2,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Sunrise,
  Timer,
  Upload,
  Workflow,
  Zap,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { Badge, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { foldVietnamese } from '@/lib/smartTaskParser';
import {
  createTaskFromTemplate,
  listTaskTemplates,
  openQuickCapture,
  spotlightSearch,
  toggleWidgetWindow,
} from '@/lib/tauri';
import type {
  SpotlightHistoryHit,
  SpotlightSearchResponse,
  SpotlightTaskHit,
  TaskTemplate,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';
import { getAllInteractiveDemos, pickText } from '@/features/changelog/registry';
import { useLocaleStore } from '@/i18n';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const SpotlightPreviewPane = lazy(() =>
  import('./SpotlightPreviewPane').then((m) => ({
    default: m.SpotlightPreviewPane,
  })),
);

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  badge?: string;
  icon: typeof Search;
  taskHit?: SpotlightTaskHit;
  historyHit?: SpotlightHistoryHit;
  action: () => void;
}

const EMPTY_SPOTLIGHT: SpotlightSearchResponse = {
  tasks: [],
  projects: [],
  history: [],
};

export function CommandPalette() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const importSampleData = useWorkspaceStore((s) => s.importSampleData);

  const { designSystem, resolvedTheme, toggleDesignSystem, cycleColorMode } =
    useTheme();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [results, setResults] = useState<SpotlightSearchResponse>(EMPTY_SPOTLIGHT);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);

  const isOpen = activeOverlay?.kind === 'command-palette';

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable ||
        Boolean(target?.closest?.('[contenteditable="true"], .cm-editor, .cm-content'));

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        usePresentationStore
          .getState()
          .toggleOverlay({ kind: 'command-palette' });
      } else if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault();
        usePresentationStore.getState().openOverlay({ kind: 'settings' });
      } else if (!inInput && event.key === '?') {
        event.preventDefault();
        usePresentationStore.getState().openOverlay({ kind: 'shortcuts' });
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    setResults(EMPTY_SPOTLIGHT);
    requestSeqRef.current += 1;
    requestAnimationFrame(() => inputRef.current?.focus());
    void listTaskTemplates()
      .then((list) => setTemplates(list))
      .catch(() => setTemplates([]));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      requestSeqRef.current += 1;
      setResults(EMPTY_SPOTLIGHT);
      return;
    }
    const seq = ++requestSeqRef.current;
    const timer = window.setTimeout(() => {
      void spotlightSearch(trimmed, 20).then((res) => {
        if (requestSeqRef.current !== seq) return;
        setResults(res);
        setSelectedIndex(0);
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [isOpen, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = foldVietnamese(query.trim());
    const list: PaletteItem[] = [];

    // Weighted task search hits first when user types a query
    if (q) {
      for (const hit of results.tasks) {
        list.push({
          id: `task-${hit.task.id}`,
          group: 'Search Results',
          label: `${hit.projectKey}-${hit.task.number}  ${hit.task.title}`,
          hint: hit.projectName,
          badge: t(`spotlight.matchField.${hit.matchField}` as 'spotlight.matchField.title'),
          icon: Search,
          taskHit: hit,
          action: () => {
            void selectProject(hit.task.project_id).then(() => {
              openOverlay({ kind: 'task-sheet', taskId: hit.task.id });
            });
          },
        });
      }
    }

    const actions: PaletteItem[] = [
      {
        id: 'action-daily-review',
        group: 'Actions',
        label: t('dailyReview.title'),
        hint: 'Review',
        icon: Sunrise,
        action: () => openOverlay({ kind: 'daily-review' }),
      },
      {
        id: 'action-split-view',
        group: 'Actions',
        label: t('shortcuts.splitView'),
        hint: 'Ctrl+\\',
        icon: Columns2,
        action: () => {
          window.dispatchEvent(new CustomEvent('ferro:toggle-split-view'));
          closeOverlay();
        },
      },
      {
        id: 'action-ds',
        group: 'Appearance',
        label:
          designSystem === 'm3-expressive'
            ? 'Switch to Liquid Glass'
            : 'Switch to Material 3 Expressive',
        hint: 'Design System',
        icon: designSystem === 'm3-expressive' ? Layers : Sparkles,
        action: () => {
          toggleDesignSystem();
          closeOverlay();
        },
      },
      {
        id: 'action-mode',
        group: 'Appearance',
        label:
          resolvedTheme === 'light'
            ? 'Switch to Dark Mode'
            : 'Switch to Light Mode',
        hint: 'Color Mode',
        icon: resolvedTheme === 'light' ? Moon : Sun,
        action: () => {
          cycleColorMode();
          closeOverlay();
        },
      },
      {
        id: 'action-settings',
        group: 'Actions',
        label: t('common.settings'),
        hint: 'Ctrl ,',
        icon: Settings,
        action: () => openOverlay({ kind: 'settings' }),
      },
      {
        id: 'action-automations',
        group: 'Actions',
        label: t('settings.tab.automations'),
        hint: 'If/Then',
        icon: Workflow,
        action: () => openOverlay({ kind: 'settings', tab: 'automations' }),
      },
      {
        id: 'action-sync',
        group: 'Actions',
        label: t('settings.tab.sync'),
        hint: 'Cloud E2E',
        icon: Cloud,
        action: () => openOverlay({ kind: 'settings', tab: 'sync' }),
      },
      {
        id: 'action-shortcuts',
        group: 'Actions',
        label: t('nav.shortcuts'),
        hint: '?',
        icon: Keyboard,
        action: () => openOverlay({ kind: 'shortcuts' }),
      },
      {
        id: 'action-quick-guide',
        group: 'Actions',
        label: t('settings.openQuickGuide'),
        hint: 'Guide',
        icon: Compass,
        action: () => openOverlay({ kind: 'quick-guide' }),
      },
      {
        id: 'action-vault-switcher',
        group: 'Actions',
        label: t('vaults.switchVault'),
        hint: 'Ctrl+Shift+W',
        icon: Compass,
        action: () => openOverlay({ kind: 'vault-switcher' }),
      },
      {
        id: 'nav-table-view',
        group: 'Actions',
        label: t('nav.table'),
        hint: 'View',
        icon: Sparkles,
        action: () => setActiveView('table'),
      },
      {
        id: 'nav-docs-hub',
        group: 'Actions',
        label: t('nav.docs'),
        hint: 'Markdown',
        icon: Sparkles,
        action: () => setActiveView('docs'),
      },
      {
        id: 'action-changelog',
        group: 'Demo',
        label: useLocaleStore.getState().locale === 'vi' ? 'Changelog & Demo tương tác (v1.2.0)' : 'Changelog & Interactive Demos (v1.2.0)',
        hint: 'v1.2.0',
        icon: Sparkles,
        action: () => openOverlay({ kind: 'whats-new' }),
      },
      ...getAllInteractiveDemos().map((feature) => {
        const loc = useLocaleStore.getState().locale;
        return {
          id: `demo-${feature.id}`,
          group: 'Demo',
          label: `Demo: ${pickText(feature.title, loc)}`,
          hint: `v${feature.version}`,
          icon: Zap,
          action: () => {
            closeOverlay();
            window.setTimeout(() => useDemoSandboxStore.getState().startDemo(feature), 40);
          },
        };
      }),
      {
        id: 'action-new-project',
        group: 'Actions',
        label: t('nav.newProject'),
        icon: FolderPlus,
        action: () => openOverlay({ kind: 'create-project' }),
      },
      {
        id: 'action-new-task',
        group: 'Actions',
        label: t('board.newTask'),
        icon: Plus,
        action: () => openOverlay({ kind: 'create-task', laneId: lanes[0]?.id }),
      },
      {
        id: 'action-quick-capture',
        group: 'Actions',
        label: t('quickCapture.title'),
        hint: 'Ctrl+Shift+Space',
        icon: Zap,
        action: () => {
          closeOverlay();
          void openQuickCapture();
        },
      },
      {
        id: 'action-focus-mode',
        group: 'Actions',
        label: t('focus.title'),
        hint: 'F',
        icon: Timer,
        action: () => openOverlay({ kind: 'focus-mode' }),
      },
      {
        id: 'action-toggle-widget',
        group: 'Actions',
        label: t('widget.toggle'),
        hint: 'Desktop',
        icon: PictureInPicture2,
        action: () => {
          closeOverlay();
          void toggleWidgetWindow();
        },
      },
      {
        id: 'action-import-wizard',
        group: 'Actions',
        label: t('importWizard.title'),
        icon: Upload,
        action: () => openOverlay({ kind: 'import-wizard' }),
      },
      {
        id: 'action-import-sample',
        group: 'Actions',
        label: 'Import Sample Data (FerroBoard JSON v17)',
        icon: Database,
        action: () => {
          closeOverlay();
          void importSampleData();
        },
      },
      {
        id: 'view-home',
        group: 'Navigate',
        label: t('nav.home'),
        icon: Home,
        action: () => {
          setActiveView('home');
          closeOverlay();
        },
      },
      {
        id: 'view-overview',
        group: 'Navigate',
        label: t('nav.overview'),
        icon: LayoutGrid,
        action: () => {
          setActiveView('overview');
          closeOverlay();
        },
      },
      {
        id: 'view-board',
        group: 'Navigate',
        label: t('nav.board'),
        icon: Kanban,
        action: () => {
          setActiveView('board');
          closeOverlay();
        },
      },
      {
        id: 'view-calendar',
        group: 'Navigate',
        label: t('nav.calendar'),
        icon: CalendarDays,
        action: () => {
          setActiveView('calendar');
          closeOverlay();
        },
      },
      {
        id: 'view-gantt',
        group: 'Navigate',
        label: t('nav.gantt'),
        hint: 'Gantt',
        icon: CalendarClock,
        action: () => {
          setActiveView('gantt');
          closeOverlay();
        },
      },
      {
        id: 'view-graph',
        group: 'Navigate',
        label: t('nav.graph'),
        icon: Network,
        action: () => {
          setActiveView('graph');
          closeOverlay();
        },
      },
      {
        id: 'view-insights',
        group: 'Navigate',
        label: t('nav.insights'),
        icon: BarChart3,
        action: () => {
          setActiveView('insights');
          closeOverlay();
        },
      },
      {
        id: 'view-cycles',
        group: 'Navigate',
        label: t('nav.cycles'),
        icon: CalendarRange,
        action: () => {
          setActiveView('cycles');
          closeOverlay();
        },
      },
    ];

    for (const item of actions) {
      if (
        !q ||
        foldVietnamese(item.label).includes(q) ||
        foldVietnamese(item.group).includes(q)
      ) {
        list.push(item);
      }
    }

    for (const tpl of templates) {
      if (
        !q ||
        foldVietnamese(tpl.name).includes(q) ||
        foldVietnamese('template mau').includes(q)
      ) {
        list.push({
          id: `template-${tpl.id}`,
          group: 'Templates',
          label: tpl.name,
          hint: 'Template',
          icon: LayoutTemplate,
          action: () => {
            const firstLane = lanes[0];
            if (!firstLane) {
              closeOverlay();
              return;
            }
            void createTaskFromTemplate({
              laneId: firstLane.id,
              title: tpl.name,
              templateId: tpl.id,
            }).then(async (created) => {
              await refreshActiveProject();
              openOverlay({ kind: 'task-sheet', taskId: created.id });
            });
          },
        });
      }
    }

    for (const project of projects) {
      if (
        !q ||
        foldVietnamese(project.name).includes(q) ||
        foldVietnamese(project.key).includes(q)
      ) {
        list.push({
          id: `project-${project.id}`,
          group: 'Projects',
          label: project.name,
          hint: project.key,
          icon: Kanban,
          action: () => {
            void selectProject(project.id);
            setActiveView('board');
            closeOverlay();
          },
        });
      }
    }

    if (q) {
      for (const h of results.history.slice(0, 5)) {
        list.push({
          id: `hist-${h.seq}-${h.taskId}`,
          group: t('spotlight.historyGroup'),
          label: `${h.taskKey} · ${h.taskTitle}`,
          hint: h.field,
          badge: t('spotlight.matchField.history'),
          icon: History,
          historyHit: h,
          action: () => {
            void selectProject(h.projectId).then(() => {
              openOverlay({ kind: 'task-sheet', taskId: h.taskId });
            });
          },
        });
      }
    }

    return list;
  }, [
    query,
    designSystem,
    resolvedTheme,
    toggleDesignSystem,
    cycleColorMode,
    closeOverlay,
    openOverlay,
    lanes,
    importSampleData,
    setActiveView,
    projects,
    selectProject,
    refreshActiveProject,
    templates,
    results,
    t,
  ]);

  const activeItem = items[selectedIndex] ?? null;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((idx) =>
        items.length ? (idx - 1 + items.length) % items.length : 0,
      );
    } else if (event.key === 'Enter' && items[selectedIndex]) {
      event.preventDefault();
      items[selectedIndex].action();
    }
  };

  return (
    <Dialog open={isOpen} onClose={closeOverlay} maxWidth="54rem" hideHeader>
      <div
        className="flex items-center gap-2.5 px-4 py-3"
        style={{ borderBottom: '1px solid var(--fb-divider-color, transparent)' }}
      >
        <Search size={16} style={{ color: 'var(--fb-on-surface-variant)' }} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('titlebar.searchPlaceholder')}
          className="fb-borderless-input h-7 flex-1 bg-transparent text-sm"
          style={{ color: 'var(--fb-on-surface)' }}
          aria-label="Command palette search"
        />
        <Badge variant="outline" className="tabular-nums text-[10px]">
          Esc
        </Badge>
      </div>

      <div className="grid max-h-[26rem] min-h-[18rem] grid-cols-1 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Left column: Results list */}
        <div
          className="overflow-y-auto p-2"
          style={{
            borderRight: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
          }}
        >
          {items.length === 0 ? (
            <p
              className="px-3 py-6 text-center text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              No matching commands or items.
            </p>
          ) : (
            <ul role="listbox" className="m-0 flex list-none flex-col gap-0.5 p-0">
              {items.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === selectedIndex;
                return (
                  <li key={item.id} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={item.action}
                      className="fb-btn flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs"
                      style={{
                        borderRadius: 'var(--fb-radius-nav)',
                        background: active
                          ? 'var(--fb-nav-active-bg)'
                          : 'transparent',
                        color: active
                          ? 'var(--fb-nav-active-fg)'
                          : 'var(--fb-on-surface)',
                        border: '1px solid transparent',
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon size={14} className="shrink-0" />
                        <span className="truncate font-medium">{item.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {item.badge ? (
                          <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                            {item.badge}
                          </Badge>
                        ) : null}
                        <span
                          className="text-[10px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {item.hint ?? item.group}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right column: Live read-only Markdown Preview (lazy, zero CodeMirror) */}
        <div className="hidden min-h-0 overflow-hidden md:block">
          <Suspense
            fallback={
              <div
                className="flex h-full items-center justify-center p-4 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('common.loading')}
              </div>
            }
          >
            <SpotlightPreviewPane
              taskHit={activeItem?.taskHit ?? null}
              historyHit={activeItem?.historyHit ?? null}
              commandLabel={activeItem && !activeItem.taskHit && !activeItem.historyHit ? activeItem.label : undefined}
              commandHint={activeItem && !activeItem.taskHit && !activeItem.historyHit ? (activeItem.hint ?? activeItem.group) : undefined}
            />
          </Suspense>
        </div>
      </div>
    </Dialog>
  );
}
