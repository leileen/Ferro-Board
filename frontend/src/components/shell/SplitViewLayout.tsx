import { lazy, Suspense, useRef } from 'react';
import { X } from 'lucide-react';

import { Button, Tooltip } from '@/design-system/primitives';
import { BoardView } from '@/features/board/BoardView';
import { CalendarView } from '@/features/calendar/CalendarView';
import { CyclesView } from '@/features/cycles/CyclesView';
import { HomeView } from '@/features/home/HomeView';
import { OverviewView } from '@/features/overview/OverviewView';
import { useT } from '@/i18n';
import type { Project, SplitPaneView, WorkspaceView } from '@/lib/types';
import {
  SPLIT_VIEW_MIN_PANE_PX,
  useSplitViewStore,
} from '@/stores/useSplitViewStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const InsightsView = lazy(() =>
  import('@/features/insights/InsightsView').then((m) => ({
    default: m.InsightsView,
  })),
);

const GraphView = lazy(() =>
  import('@/features/graph/GraphView').then((m) => ({
    default: m.GraphView,
  })),
);

const TimeBlockingView = lazy(() =>
  import('@/features/calendar/TimeBlockingView').then((m) => ({
    default: m.TimeBlockingView,
  })),
);

interface SplitViewLayoutProps {
  activeProject: Project;
}

const RIGHT_VIEW_OPTIONS: SplitPaneView[] = [
  'time-block',
  'calendar',
  'board',
  'cycles',
  'graph',
  'insights',
];

function renderLeftView(
  activeView: WorkspaceView,
  project: Project,
  isActivePane: boolean,
) {
  if (activeView === 'home') return <HomeView />;
  if (activeView === 'overview') return <OverviewView />;
  if (activeView === 'calendar') return <CalendarView project={project} paneId="left" />;
  if (activeView === 'cycles') return <CyclesView project={project} />;
  if (activeView === 'insights') {
    return (
      <Suspense fallback={null}>
        <InsightsView activeProject={project} />
      </Suspense>
    );
  }
  if (activeView === 'graph') {
    return (
      <Suspense fallback={null}>
        <GraphView project={project} />
      </Suspense>
    );
  }
  return <BoardView project={project} paneId="left" isActivePane={isActivePane} />;
}

function renderRightView(
  rightView: SplitPaneView,
  project: Project,
  isActivePane: boolean,
) {
  if (rightView === 'time-block') {
    return (
      <Suspense fallback={null}>
        <TimeBlockingView project={project} anchorDate={new Date()} paneId="right" />
      </Suspense>
    );
  }
  if (rightView === 'calendar') {
    return <CalendarView project={project} paneId="right" />;
  }
  if (rightView === 'cycles') return <CyclesView project={project} />;
  if (rightView === 'insights') {
    return (
      <Suspense fallback={null}>
        <InsightsView activeProject={project} />
      </Suspense>
    );
  }
  if (rightView === 'graph') {
    return (
      <Suspense fallback={null}>
        <GraphView project={project} />
      </Suspense>
    );
  }
  return <BoardView project={project} paneId="right" isActivePane={isActivePane} />;
}

export function SplitViewLayout({ activeProject }: SplitViewLayoutProps) {
  const t = useT();
  const activeView = useWorkspaceStore((s) => s.activeView);
  const ratio = useSplitViewStore((s) => s.ratio);
  const rightView = useSplitViewStore((s) => s.rightView);
  const activePane = useSplitViewStore((s) => s.activePane);
  const setRatio = useSplitViewStore((s) => s.setRatio);
  const setRightView = useSplitViewStore((s) => s.setRightView);
  const setActivePane = useSplitViewStore((s) => s.setActivePane);
  const setEnabled = useSplitViewStore((s) => s.setEnabled);
  const setIsResizing = useSplitViewStore((s) => s.setIsResizing);

  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = true;
    setIsResizing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDividerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nextRatio = (e.clientX - rect.left) / rect.width;
    setRatio(nextRatio, rect.width);
  };

  const handleDividerPointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsResizing(false);
  };

  const rightLabel = (v: SplitPaneView) => {
    if (v === 'time-block') return t('calendar.timeBlock');
    if (v === 'calendar') return t('nav.calendar');
    if (v === 'board') return t('nav.board');
    if (v === 'cycles') return t('nav.cycles');
    if (v === 'graph') return t('nav.graph');
    return t('nav.insights');
  };

  return (
    <div
      ref={containerRef}
      className="flex min-h-0 flex-1 overflow-hidden"
      data-split-layout="true"
    >
      {/* Left Pane */}
      <section
        id="split-pane-left"
        aria-label={t('splitView.paneLeft')}
        data-split-pane="left"
        data-split-active={activePane === 'left' ? 'true' : undefined}
        onPointerDownCapture={() => setActivePane('left')}
        onFocusCapture={() => setActivePane('left')}
        className="flex min-h-0 flex-col overflow-hidden transition-[box-shadow] duration-150"
        style={{
          flex: `0 0 calc(${(ratio * 100).toFixed(2)}% - 4px)`,
          minWidth: `${SPLIT_VIEW_MIN_PANE_PX}px`,
          boxShadow:
            activePane === 'left'
              ? 'inset 0 2px 0 var(--fb-primary)'
              : 'none',
        }}
      >
        {renderLeftView(activeView, activeProject, activePane === 'left')}
      </section>

      {/* Draggable Splitter Divider */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize split view"
        onPointerDown={handleDividerPointerDown}
        onPointerMove={handleDividerPointerMove}
        onPointerUp={handleDividerPointerUp}
        onPointerCancel={handleDividerPointerUp}
        className="group relative flex w-2 shrink-0 cursor-col-resize items-center justify-center select-none"
      >
        <div
          className="h-full w-px transition-colors group-hover:w-[2px]"
          style={{
            background: 'var(--fb-divider-color, var(--fb-outline-variant))',
          }}
        />
      </div>

      {/* Right Pane */}
      <section
        id="split-pane-right"
        aria-label={t('splitView.paneRight')}
        data-split-pane="right"
        data-split-active={activePane === 'right' ? 'true' : undefined}
        onPointerDownCapture={() => setActivePane('right')}
        onFocusCapture={() => setActivePane('right')}
        className="flex min-h-0 flex-1 flex-col overflow-hidden transition-[box-shadow] duration-150"
        style={{
          minWidth: `${SPLIT_VIEW_MIN_PANE_PX}px`,
          boxShadow:
            activePane === 'right'
              ? 'inset 0 2px 0 var(--fb-primary)'
              : 'none',
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5"
          style={{
            borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
          }}
        >
          <div className="fb-toolbar-group inline-flex flex-wrap items-center gap-0.5 p-0.5">
            {RIGHT_VIEW_OPTIONS.map((v) => (
              <button
                key={v}
                type="button"
                data-active={rightView === v ? 'true' : undefined}
                onClick={() => setRightView(v)}
                className="fb-segment-select h-6 px-2 text-[11px]"
              >
                {rightLabel(v)}
              </button>
            ))}
          </div>
          <Tooltip content={t('splitView.close')}>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              aria-label={t('splitView.close')}
              onClick={() => setEnabled(false)}
            >
              <X size={13} />
            </Button>
          </Tooltip>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderRightView(rightView, activeProject, activePane === 'right')}
        </div>
      </section>
    </div>
  );
}
