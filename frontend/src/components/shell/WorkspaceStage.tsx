import { lazy, Suspense, useEffect, useState } from 'react';
import { AlertCircle, Database, FolderPlus } from 'lucide-react';

import { RootDragCoordinator } from '@/components/shell/RootDragCoordinator';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/design-system/primitives';
import { BoardView } from '@/features/board/BoardView';
import { CalendarView } from '@/features/calendar/CalendarView';
import { InAppCompanion } from '@/features/companion/InAppCompanion';
import { CyclesView } from '@/features/cycles/CyclesView';
import { HomeView } from '@/features/home/HomeView';
import { OverviewView } from '@/features/overview/OverviewView';
import { useT } from '@/i18n';
import type { Project } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import {
  canUseSplitView,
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

const GanttView = lazy(() =>
  import('@/features/gantt/GanttView').then((m) => ({
    default: m.GanttView,
  })),
);

const VirtualTableView = lazy(() =>
  import('@/features/table/VirtualTableView').then((m) => ({
    default: m.VirtualTableView,
  })),
);

const DocsHubView = lazy(() =>
  import('@/features/docs/DocsHubView').then((m) => ({
    default: m.DocsHubView,
  })),
);

const MissionControlView = lazy(() =>
  import('@/features/mission-control/MissionControlView').then((m) => ({
    default: m.MissionControlView,
  })),
);

const SplitViewLayout = lazy(() =>
  import('@/components/shell/SplitViewLayout').then((m) => ({
    default: m.SplitViewLayout,
  })),
);

interface WorkspaceStageProps {
  activeProject: Project | null;
}

export function WorkspaceStage({ activeProject }: WorkspaceStageProps) {
  const t = useT();
  const activeView = useWorkspaceStore((s) => s.activeView);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const error = useWorkspaceStore((s) => s.error);
  const clearError = useWorkspaceStore((s) => s.clearError);
  const importSampleData = useWorkspaceStore((s) => s.importSampleData);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const splitEnabled = useSplitViewStore((s) => s.enabled);

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const showSplit = splitEnabled && canUseSplitView(viewportWidth) && Boolean(activeProject);

  if (isLoading) {
    return (
      <main className="fb-surface-content flex flex-1 items-center justify-center p-8">
        <p className="text-sm" style={{ color: 'var(--fb-on-surface-variant)' }}>
          {t('common.loading')}
        </p>
      </main>
    );
  }

  return (
    <main
      className="fb-surface-content relative flex flex-1 flex-col overflow-hidden"
      style={{ zIndex: 'var(--fb-z-content)' }}
    >
      {error ? (
        <div
          role="alert"
          className="mx-6 mt-4 flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
          style={{
            background: 'var(--fb-error-container)',
            color: 'var(--fb-on-error-container)',
            borderRadius: 'var(--fb-radius-input)',
          }}
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} />
            <span>{error}</span>
          </span>
          <Button variant="ghost" size="sm" onClick={clearError}>
            {t('common.dismiss')}
          </Button>
        </div>
      ) : null}

      <RootDragCoordinator>
        {showSplit && activeProject ? (
          <Suspense
            fallback={
              <div
                className="flex flex-1 items-center justify-center p-8 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('common.loading')}
              </div>
            }
          >
            <SplitViewLayout activeProject={activeProject} />
          </Suspense>
        ) : (
      <div
        key={`${activeView}::${activeProject?.id ?? 'none'}`}
        className="fb-view-enter flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {activeView === 'home' ? (
          <HomeView />
        ) : activeView === 'overview' ? (
          <OverviewView />
        ) : activeView === 'mission-control' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <MissionControlView />
          </Suspense>
        ) : activeView === 'insights' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <InsightsView activeProject={activeProject} />
          </Suspense>
        ) : !activeProject ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <Card variant="elevated" className="w-full max-w-lg p-6">
              <CardHeader>
                <Badge variant="accent" dot className="mb-2 w-fit">
                  Ferro Board
                </Badge>
                <CardTitle
                  className="text-xl"
                  style={{ letterSpacing: 'var(--fb-tracking-display)' }}
                >
                  {t('onboarding.title')}
                </CardTitle>
                <CardDescription>{t('onboarding.subtitle')}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2.5 pt-2">
                <Button
                  variant="primary"
                  onClick={() => openOverlay({ kind: 'create-project' })}
                >
                  <FolderPlus size={15} />
                  {t('nav.newProject')}
                </Button>
                <Button variant="tonal" onClick={() => void importSampleData()}>
                  <Database size={15} />
                  {t('onboarding.loadSample')}
                </Button>
              </CardContent>
            </Card>
          </div>
        ) : activeView === 'calendar' ? (
          <CalendarView project={activeProject} />
        ) : activeView === 'table' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <VirtualTableView project={activeProject} />
          </Suspense>
        ) : activeView === 'docs' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <DocsHubView project={activeProject} />
          </Suspense>
        ) : activeView === 'gantt' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <GanttView project={activeProject} />
          </Suspense>
        ) : activeView === 'graph' ? (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('common.loading')}
              </div>
            }
          >
            <GraphView project={activeProject} />
          </Suspense>
        ) : activeView === 'cycles' ? (
          <CyclesView project={activeProject} />
        ) : (
          <BoardView project={activeProject} />
        )}
      </div>
        )}
      </RootDragCoordinator>
      {!isLoading ? <InAppCompanion /> : null}
    </main>
  );
}
