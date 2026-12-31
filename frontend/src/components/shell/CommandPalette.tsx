import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  Cloud,
  Compass,
  Database,
  FolderPlus,
  Home,
  Kanban,
  Keyboard,
  Layers,
  LayoutGrid,
  Moon,
  Network,
  PictureInPicture2,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Timer,
  Upload,
  Workflow,
  Zap,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { Badge, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { openQuickCapture, searchItems, toggleWidgetWindow } from '@/lib/tauri';
import type { SearchResults } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  action: () => void;
}

export function CommandPalette() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const importSampleData = useWorkspaceStore((s) => s.importSampleData);

  const { designSystem, resolvedTheme, toggleDesignSystem, cycleColorMode } =
    useTheme();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [results, setResults] = useState<SearchResults>({
    tasks: [],
    projects: [],
    cycles: [],
  });
  const inputRef = useRef<HTMLInputElement>(null);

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
    setResults({ tasks: [], projects: [], cycles: [] });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ tasks: [], projects: [], cycles: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      void searchItems(trimmed, 12).then((res) => {
        setResults(res);
        setSelectedIndex(0);
      });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [isOpen, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const actions: PaletteItem[] = [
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
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
      ) {
        list.push(item);
      }
    }

    for (const project of projects) {
      if (
        !q ||
        project.name.toLowerCase().includes(q) ||
        project.key.toLowerCase().includes(q)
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

    for (const task of results.tasks) {
      list.push({
        id: `task-${task.id}`,
        group: 'Search Results',
        label: task.title,
        hint: task.status,
        icon: Search,
        action: () => {
          void selectProject(task.project_id).then(() => {
            openOverlay({ kind: 'task-sheet', taskId: task.id });
          });
        },
      });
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
    results.tasks,
    t,
  ]);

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
    <Dialog open={isOpen} onClose={closeOverlay} maxWidth="36rem" hideHeader>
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
          className="h-7 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none"
          style={{ color: 'var(--fb-on-surface)' }}
          aria-label="Command palette search"
        />
        <Badge variant="outline" className="tabular-nums text-[10px]">
          Esc
        </Badge>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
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
                    className="fb-btn flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-xs"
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
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon size={14} className="shrink-0" />
                      <span className="truncate font-medium">{item.label}</span>
                    </span>
                    <span
                      className="shrink-0 text-[10px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {item.hint ?? item.group}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
