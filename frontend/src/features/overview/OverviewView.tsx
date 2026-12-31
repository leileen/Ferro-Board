import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';

import { useResizeSuppression } from '@/design-system/motion';
import { paletteHex } from '@/design-system/spaceTheme';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  RollingNumber,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import { todayIso } from '@/lib/format';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

type OverviewMode = 'tiles' | 'map' | 'story' | 'cards';

export function OverviewView() {
  const t = useT();
  const projects = useWorkspaceStore((s) => s.projects);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const isResizing = useResizeSuppression();
  const [mode, setMode] = useState<OverviewMode>('tiles');

  const today = todayIso();

  const stats = useMemo(
    () =>
      projects.map((project) => {
        const items = allTasks.filter(
          (item) => item.project_id === project.id && !item.archived_at,
        );
        const done = items.filter((item) => item.status === 'done').length;
        const doing = items.filter((item) => item.status === 'doing').length;
        const open = items.length - done;
        const overdue = items.filter(
          (item) =>
            item.status !== 'done' && item.due_date && item.due_date < today,
        ).length;
        const pct = items.length === 0 ? 0 : Math.round((done / items.length) * 100);
        return { project, total: items.length, open, doing, done, overdue, pct };
      }),
    [projects, allTasks, today],
  );

  const openProject = (id: string) => {
    void selectProject(id);
    setActiveView('board');
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-6"
      data-resizing={isResizing ? 'true' : undefined}
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1
            className="fb-page-title m-0"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('overview.title')}
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="tonal"
              size="sm"
              onClick={() => openOverlay({ kind: 'ai-summary' })}
            >
              <Sparkles size={13} />
              {t('localAi.weeklyReportBtn')}
            </Button>
            <Tabs value={mode} onValueChange={(v) => setMode(v as OverviewMode)}>
              <TabsList>
                <TabsTrigger value="tiles">{t('overview.mode.tiles')}</TabsTrigger>
                <TabsTrigger value="map">{t('overview.mode.map')}</TabsTrigger>
                <TabsTrigger value="story">{t('overview.mode.story')}</TabsTrigger>
                <TabsTrigger value="cards">{t('overview.mode.cards')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        {mode === 'tiles' ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {stats.map(({ project, open, done, overdue, pct }) => (
              <Card
                key={project.id}
                variant="interactive"
                onClick={() => openProject(project.id)}
              >
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          background:
                            project.theme_colors[0] ?? paletteHex(project.color),
                        }}
                      />
                      {project.name}
                    </CardTitle>
                    <Badge variant="outline" className="tabular-nums">
                      {project.key}
                    </Badge>
                  </div>
                  <CardDescription className="tabular-nums">
                    {open} {t('overview.open')} · {done} {t('overview.done')}
                    {overdue > 0 ? ` · ${overdue} ${t('overview.overdue')}` : ''}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                      {t('overview.progress')}
                    </span>
                    <span className="tabular-nums font-semibold">
                      <RollingNumber value={pct} suffix="%" />
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full"
                    style={{ background: 'var(--fb-surface-container-highest)' }}
                  >
                    <div
                      className="fb-bar-fill h-full w-full rounded-full"
                      style={{
                        clipPath: `inset(0 ${(100 - pct).toFixed(2)}% 0 0 round 9999px)`,
                        background:
                          project.theme_colors[0] ?? 'var(--fb-primary)',
                      }}
                    />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : mode === 'map' ? (
          <div className="flex flex-wrap gap-3">
            {stats.map(({ project, total, open, pct }) => (
              <button
                key={project.id}
                type="button"
                onClick={() => openProject(project.id)}
                className="fb-card fb-card-interactive flex cursor-pointer flex-col justify-between p-4 text-left"
                style={{
                  minWidth: '180px',
                  flex: `${Math.max(1, total)} 1 180px`,
                  borderLeft: `4px solid ${project.theme_colors[0] ?? paletteHex(project.color)}`,
                }}
              >
                <span className="text-sm font-semibold">{project.name}</span>
                <span
                  className="tabular-nums mt-3 text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {open} {t('overview.open')} · {pct}%
                </span>
              </button>
            ))}
          </div>
        ) : mode === 'story' ? (
          <div className="flex flex-col gap-3">
            {stats.map(({ project, open, doing, done, overdue }) => (
              <Card
                key={project.id}
                variant="interactive"
                onClick={() => openProject(project.id)}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="m-0 text-sm font-semibold">{project.name}</h3>
                    <p
                      className="m-0 mt-1 text-xs"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {project.notes || `${open} open items, ${doing} actively in progress, ${done} completed.`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="accent" className="tabular-nums">{doing} {t('status.doing')}</Badge>
                    <Badge variant="success" className="tabular-nums">{done} {t('overview.done')}</Badge>
                    {overdue > 0 ? (
                      <Badge variant="danger" className="tabular-nums">{overdue} {t('overview.overdue')}</Badge>
                    ) : null}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {stats.map(({ project, total, open, doing, done, overdue, pct }) => (
              <Card
                key={project.id}
                variant="interactive"
                onClick={() => openProject(project.id)}
              >
                <CardHeader>
                  <CardTitle>{project.name}</CardTitle>
                  <CardDescription className="tabular-nums">
                    {total} {t('overview.total')} · {pct}% {t('overview.done')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-4 gap-2 text-center">
                  <div>
                    <p className="tabular-nums m-0 text-lg font-semibold">{open}</p>
                    <p className="m-0 text-[10px] capitalize" style={{ color: 'var(--fb-on-surface-variant)' }}>{t('overview.open')}</p>
                  </div>
                  <div>
                    <p className="tabular-nums m-0 text-lg font-semibold">{doing}</p>
                    <p className="m-0 text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>{t('status.doing')}</p>
                  </div>
                  <div>
                    <p className="tabular-nums m-0 text-lg font-semibold">{done}</p>
                    <p className="m-0 text-[10px] capitalize" style={{ color: 'var(--fb-on-surface-variant)' }}>{t('overview.done')}</p>
                  </div>
                  <div>
                    <p className="tabular-nums m-0 text-lg font-semibold">{overdue}</p>
                    <p className="m-0 text-[10px] capitalize" style={{ color: 'var(--fb-on-surface-variant)' }}>{t('overview.overdue')}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
