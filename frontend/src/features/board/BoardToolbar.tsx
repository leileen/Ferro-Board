import { useRef, useState } from 'react';
import { BookmarkPlus, Columns3, List, Plus, Search, Settings2 } from 'lucide-react';

import {
  Button,
  SlidingIndicator,
  Tooltip,
  useSlidingIndicator,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import type {
  BoardDensity,
  BoardLayout,
  BoardPrefs,
  Cycle,
  Module,
  Priority,
  SavedViewDuePreset,
  SwimlaneMode,
  TaskLabel,
} from '@/lib/types';

export interface BoardFilters {
  search: string;
  priority: Priority | 'all';
  labelId: string;
  moduleId: string;
  cycleId: string;
  agent: 'all' | 'claimed' | 'blocked';
  duePreset: SavedViewDuePreset;
}

const VIEW_ICONS = ['bookmark', 'flame', 'clock', 'filter', 'star', 'inbox'] as const;

interface BoardToolbarProps {
  projectName: string;
  projectKey: string;
  taskCount: number;
  laneCount: number;
  labels: TaskLabel[];
  modules: Module[];
  cycles?: Cycle[];
  filters: BoardFilters;
  prefs: BoardPrefs;
  onFiltersChange: (patch: Partial<BoardFilters>) => void;
  onPrefsChange: (patch: Partial<BoardPrefs>) => void;
  onSaveView?: (name: string, icon: string) => void;
  onNewTask: () => void;
  onAddLane: () => void;
  onOpenProjectSettings: () => void;
}

export function BoardToolbar({
  projectName,
  projectKey,
  taskCount,
  laneCount,
  labels,
  modules,
  cycles = [],
  filters,
  prefs,
  onFiltersChange,
  onPrefsChange,
  onSaveView,
  onNewTask,
  onAddLane,
  onOpenProjectSettings,
}: BoardToolbarProps) {
  const t = useT();
  const layoutSwitchRef = useRef<HTMLDivElement>(null);
  const layoutLensRect = useSlidingIndicator(layoutSwitchRef, prefs.layout);
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [viewIcon, setViewIcon] = useState<string>('bookmark');

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = viewName.trim();
    if (!trimmed || !onSaveView) return;
    onSaveView(trimmed, viewIcon);
    setViewName('');
    setSaveOpen(false);
  };

  return (
    <div className="flex shrink-0 flex-col gap-3 px-5 pt-4 pb-3">
      {/* Row 1: Expressive / Airy Title + primary actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <h1
            className="fb-page-title m-0 truncate"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {projectName}
          </h1>
          <span
            className="tabular-nums shrink-0 px-2.5 py-0.5 text-[11px]"
            style={{
              background: 'var(--fb-toolbar-group-bg)',
              color: 'var(--fb-on-surface-variant)',
              border: '1px solid var(--fb-toolbar-group-border)',
              borderRadius: 'var(--fb-radius-pill)',
              fontWeight: 'var(--fb-weight-label, 600)',
            }}
          >
            {projectKey} · {t('board.tasksCount', { count: taskCount })} ·{' '}
            {t('board.lanesCount', { count: laneCount })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onOpenProjectSettings}>
            <Settings2 size={14} />
            <span className="hidden md:inline">{t('board.projectSettings')}</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onAddLane}>
            <Plus size={14} />
            {t('board.addLane')}
          </Button>
          <Button variant="primary" size="sm" onClick={onNewTask}>
            <Plus size={14} />
            {t('board.newTask')}
          </Button>
        </div>
      </div>

      {/* Row 2: Tonal Segmented Groups (M3 Expressive) / Floating Glass Capsules (Liquid Glass) */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search capsule */}
        <div className="fb-toolbar-group relative flex min-w-[170px] max-w-[230px] flex-1 items-center px-1">
          <Search
            size={13}
            className="pointer-events-none ml-2 shrink-0"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          />
          <input
            value={filters.search}
            onChange={(e) => onFiltersChange({ search: e.target.value })}
            placeholder={`${t('common.search')}…`}
            className="fb-borderless-input h-8 w-full border-0 bg-transparent px-2 text-xs"
            style={{ color: 'var(--fb-on-surface)' }}
            aria-label={t('common.search')}
          />
        </div>

        {/* Connected Filters Group */}
        <div
          role="group"
          aria-label="Board filters"
          className="fb-toolbar-group inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[var(--fb-radius-card)] p-1"
          style={{ borderRadius: 'var(--fb-radius-card)' }}
        >
          <select
            value={filters.priority}
            data-active={filters.priority !== 'all' ? 'true' : undefined}
            onChange={(e) =>
              onFiltersChange({ priority: e.target.value as Priority | 'all' })
            }
            className="fb-segment-select h-6 px-2.5 text-xs"
            aria-label={t('board.filterPriority')}
          >
            <option value="all">{t('board.filterPriority')}: {t('common.all')}</option>
            <option value="urgent">{t('priority.urgent')}</option>
            <option value="high">{t('priority.high')}</option>
            <option value="medium">{t('priority.medium')}</option>
            <option value="low">{t('priority.low')}</option>
            <option value="none">{t('priority.none')}</option>
          </select>

          {labels.length > 0 ? (
            <select
              value={filters.labelId}
              data-active={filters.labelId ? 'true' : undefined}
              onChange={(e) => onFiltersChange({ labelId: e.target.value })}
              className="fb-segment-select h-6 px-2.5 text-xs"
              aria-label={t('board.filterLabel')}
            >
              <option value="">{t('board.filterLabel')}: {t('common.all')}</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          ) : null}

          {modules.length > 0 ? (
            <select
              value={filters.moduleId}
              data-active={filters.moduleId ? 'true' : undefined}
              onChange={(e) => onFiltersChange({ moduleId: e.target.value })}
              className="fb-segment-select h-6 px-2.5 text-xs"
              aria-label={t('board.filterModule')}
            >
              <option value="">{t('board.filterModule')}: {t('common.all')}</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : null}

          {cycles.length > 0 ? (
            <select
              value={filters.cycleId}
              data-active={filters.cycleId ? 'true' : undefined}
              onChange={(e) => onFiltersChange({ cycleId: e.target.value })}
              className="fb-segment-select h-6 px-2.5 text-xs"
              aria-label={t('nav.cycles')}
            >
              <option value="">{t('nav.cycles')}: {t('common.all')}</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}

          <select
            value={filters.duePreset}
            data-active={filters.duePreset !== 'all' ? 'true' : undefined}
            onChange={(e) =>
              onFiltersChange({
                duePreset: e.target.value as SavedViewDuePreset,
              })
            }
            className="fb-segment-select h-6 px-2.5 text-xs"
            aria-label={t('task.dueDate')}
          >
            <option value="all">{t('savedViews.dueAll')}</option>
            <option value="today">{t('savedViews.dueToday')}</option>
            <option value="overdue">{t('savedViews.dueOverdue')}</option>
            <option value="next_7_days">{t('savedViews.dueNext7')}</option>
            <option value="none">{t('savedViews.dueNone')}</option>
          </select>

          <select
            value={filters.agent}
            data-active={filters.agent !== 'all' ? 'true' : undefined}
            onChange={(e) =>
              onFiltersChange({
                agent: e.target.value as 'all' | 'claimed' | 'blocked',
              })
            }
            className="fb-segment-select h-6 px-2.5 text-xs"
            aria-label={t('board.filterAgent')}
          >
            <option value="all">{t('board.filterAgent.all')}</option>
            <option value="claimed">{t('board.filterAgent.claimed')}</option>
            <option value="blocked">{t('board.filterAgent.blocked')}</option>
          </select>
        </div>

        {/* Save View button + compact popover */}
        {onSaveView ? (
          <div className="relative">
            <Button
              variant="secondary"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => setSaveOpen((prev) => !prev)}
            >
              <BookmarkPlus size={13} />
              <span className="hidden lg:inline">{t('savedViews.saveCurrent')}</span>
            </Button>
            {saveOpen ? (
              <form
                onSubmit={handleSaveSubmit}
                className="absolute top-9 left-0 z-30 flex w-60 flex-col gap-2.5 p-3"
                style={{
                  background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
                  border: '1px solid var(--fb-outline-variant)',
                  borderRadius: 'var(--fb-radius-card)',
                  boxShadow: 'var(--fb-shadow-elevated)',
                  backdropFilter: 'var(--fb-overlay-blur, none)',
                  WebkitBackdropFilter: 'var(--fb-overlay-blur, none)',
                }}
              >
                <input
                  autoFocus
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder={t('savedViews.namePlaceholder')}
                  className="fb-input h-8 px-2.5 text-xs"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {VIEW_ICONS.map((iconKey) => (
                    <button
                      key={iconKey}
                      type="button"
                      onClick={() => setViewIcon(iconKey)}
                      className="fb-btn cursor-pointer px-2 py-0.5 text-[10px] capitalize"
                      style={{
                        background:
                          viewIcon === iconKey
                            ? 'var(--fb-primary-container)'
                            : 'var(--fb-surface-container-high)',
                        color:
                          viewIcon === iconKey
                            ? 'var(--fb-on-primary-container)'
                            : 'var(--fb-on-surface-variant)',
                        border: '1px solid transparent',
                      }}
                    >
                      {iconKey}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => setSaveOpen(false)}>
                    {t('common.cancel')}
                  </Button>
                  <Button variant="primary" size="sm" type="submit" disabled={!viewName.trim()}>
                    {t('common.save')}
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}

        {/* Right: View Controls Capsule + Sliding Layout Switcher */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="fb-toolbar-group inline-flex items-center gap-0.5 p-1">
            {prefs.layout === 'kanban' ? (
              <select
                value={prefs.swimlane}
                data-active={prefs.swimlane !== 'none' ? 'true' : undefined}
                onChange={(e) =>
                  onPrefsChange({ swimlane: e.target.value as SwimlaneMode })
                }
                className="fb-segment-select h-6 px-2.5 text-xs"
                aria-label={t('board.swimlane')}
              >
                <option value="none">{t('board.swimlane')}: {t('board.swimlane.none')}</option>
                <option value="priority">{t('board.swimlane')}: {t('board.swimlane.priority')}</option>
                <option value="module">{t('board.swimlane')}: {t('board.swimlane.module')}</option>
                <option value="label">{t('board.swimlane')}: {t('board.swimlane.label')}</option>
              </select>
            ) : null}

            <select
              value={prefs.density}
              onChange={(e) =>
                onPrefsChange({ density: e.target.value as BoardDensity })
              }
              className="fb-segment-select h-6 px-2.5 text-xs"
              aria-label={t('board.density')}
            >
              <option value="comfortable">{t('board.density.comfortable')}</option>
              <option value="compact">{t('board.density.compact')}</option>
            </select>
          </div>

          <div
            ref={layoutSwitchRef}
            className="fb-toolbar-group relative inline-flex items-center gap-0.5 p-1"
          >
            <SlidingIndicator rect={layoutLensRect} variant="tab" />
            {(['kanban', 'list'] as BoardLayout[]).map((mode) => {
              const active = prefs.layout === mode;
              return (
                <Tooltip
                  key={mode}
                  content={mode === 'kanban' ? t('board.kanban') : t('board.list')}
                >
                  <button
                    type="button"
                    data-sliding-active={active ? 'true' : undefined}
                    onClick={() => onPrefsChange({ layout: mode })}
                    aria-pressed={active}
                    aria-label={mode === 'kanban' ? t('board.kanban') : t('board.list')}
                    className="fb-btn relative z-10 inline-flex h-6 w-7 cursor-pointer items-center justify-center"
                    style={{
                      background: 'transparent',
                      color: active
                        ? 'var(--fb-tab-active-fg, var(--fb-on-surface))'
                        : 'var(--fb-on-surface-variant)',
                      border: '1px solid transparent',
                    }}
                  >
                    {mode === 'kanban' ? <Columns3 size={14} /> : <List size={14} />}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
