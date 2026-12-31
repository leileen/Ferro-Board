import { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Clock, Flame, Target } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  ActivityHeatmapReport,
  CycleBurndownReport,
  HeatmapDay,
  Project,
  TimeAnalyticsReport,
} from '@/lib/types';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  buildBurndownGeometry,
  buildHeatmapColumns,
  formatHoursMinutes,
  heatmapLevelColor,
} from './insightsUtils';

interface InsightsViewProps {
  activeProject: Project | null;
}

const CHART_W = 680;
const CHART_H = 220;

export function InsightsView({ activeProject }: InsightsViewProps) {
  const t = useT();
  const cycles = useWorkspaceStore((s) => s.cycles);
  const projects = useWorkspaceStore((s) => s.projects);

  const [scope, setScope] = useState<'all' | 'project'>(
    activeProject ? 'project' : 'all',
  );
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [burndown, setBurndown] = useState<CycleBurndownReport | null>(null);
  const [timeReport, setTimeReport] = useState<TimeAnalyticsReport | null>(null);
  const [heatmap, setHeatmap] = useState<ActivityHeatmapReport | null>(null);
  const [hoveredBurnIdx, setHoveredBurnIdx] = useState<number | null>(null);
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);

  const effectiveProjectId =
    scope === 'project' && activeProject ? activeProject.id : null;

  useEffect(() => {
    if (!activeProject && scope === 'project') {
      setScope('all');
    }
  }, [activeProject, scope]);

  useEffect(() => {
    if (cycles.length === 0) {
      setSelectedCycleId('');
      setBurndown(null);
      return;
    }
    if (!selectedCycleId || !cycles.some((c) => c.id === selectedCycleId)) {
      setSelectedCycleId(cycles[0].id);
    }
  }, [cycles, selectedCycleId]);

  useEffect(() => {
    const offset = api.getLocalUtcOffsetMinutes();
    let active = true;
    void Promise.all([
      api.getTimeAnalytics({
        projectId: effectiveProjectId,
        rangeDays,
        utcOffsetMinutes: offset,
      }),
      api.getActivityHeatmap({
        days: 180,
        projectId: effectiveProjectId,
        utcOffsetMinutes: offset,
      }),
    ]).then(([tr, hm]) => {
      if (!active) return;
      setTimeReport(tr);
      setHeatmap(hm);
    });
    return () => {
      active = false;
    };
  }, [effectiveProjectId, rangeDays]);

  useEffect(() => {
    if (!selectedCycleId) {
      setBurndown(null);
      return;
    }
    let active = true;
    void api
      .getCycleBurndown(selectedCycleId, api.getLocalUtcOffsetMinutes())
      .then((res) => {
        if (active) setBurndown(res);
      })
      .catch(() => {
        if (active) setBurndown(null);
      });
    return () => {
      active = false;
    };
  }, [selectedCycleId]);

  const geometry = useMemo(() => {
    if (!burndown || burndown.points.length === 0) return null;
    return buildBurndownGeometry(burndown.points, CHART_W, CHART_H);
  }, [burndown]);

  const heatmapCols = useMemo(
    () => buildHeatmapColumns(heatmap?.days ?? []),
    [heatmap],
  );

  const maxProjectSeconds = Math.max(
    1,
    ...(timeReport?.byProject.map((s) => s.seconds) ?? [0]),
  );
  const maxLabelSeconds = Math.max(
    1,
    ...(timeReport?.byLabel.map((s) => s.seconds) ?? [0]),
  );

  const hoveredBurn =
    hoveredBurnIdx !== null && burndown?.points[hoveredBurnIdx]
      ? burndown.points[hoveredBurnIdx]
      : null;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-5">
        {/* Header & controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1
              className="fb-page-title m-0 flex items-center gap-2"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <BarChart3 size={20} style={{ color: 'var(--fb-primary)' }} />
              {t('insights.title')}
            </h1>
            <p
              className="m-0 mt-0.5 text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('insights.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeProject && projects.length > 0 ? (
              <div className="fb-toolbar-group inline-flex p-0.5">
                <button
                  type="button"
                  data-active={scope === 'project' ? 'true' : undefined}
                  onClick={() => setScope('project')}
                  className="fb-segment-select h-7 px-2.5 text-xs"
                >
                  {t('insights.scopeProject')}
                </button>
                <button
                  type="button"
                  data-active={scope === 'all' ? 'true' : undefined}
                  onClick={() => setScope('all')}
                  className="fb-segment-select h-7 px-2.5 text-xs"
                >
                  {t('insights.scopeAll')}
                </button>
              </div>
            ) : null}

            <div className="fb-toolbar-group inline-flex p-0.5">
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  data-active={rangeDays === days ? 'true' : undefined}
                  onClick={() => setRangeDays(days)}
                  className="fb-segment-select tabular-nums h-7 px-2.5 text-xs"
                >
                  {t(`insights.range${days}d`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 4 KPI Summary Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="mb-0">
              <div className="flex items-center justify-between">
                <CardDescription>{t('insights.kpiCompletedWeek')}</CardDescription>
                <CheckCircle2 size={15} style={{ color: 'var(--fb-success)' }} />
              </div>
              <CardTitle className="tabular-nums text-2xl">
                {timeReport?.completedThisWeek ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="mb-0">
              <div className="flex items-center justify-between">
                <CardDescription>{t('insights.kpiFocusTime')}</CardDescription>
                <Clock size={15} style={{ color: 'var(--fb-primary)' }} />
              </div>
              <CardTitle className="tabular-nums text-2xl">
                {formatHoursMinutes(timeReport?.totalSeconds ?? 0)}
              </CardTitle>
              <span
                className="tabular-nums text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('insights.kpiPomodoros', {
                  count: timeReport?.pomodoroSessions ?? 0,
                })}
              </span>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="mb-0">
              <div className="flex items-center justify-between">
                <CardDescription>{t('insights.kpiStreak')}</CardDescription>
                <Flame size={15} style={{ color: '#f97316' }} />
              </div>
              <CardTitle className="tabular-nums text-2xl">
                {t('insights.kpiDays', { count: heatmap?.currentStreak ?? 0 })}
              </CardTitle>
              <span
                className="tabular-nums text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('insights.kpiLongestStreak', {
                  count: heatmap?.longestStreak ?? 0,
                })}
              </span>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="mb-0">
              <div className="flex items-center justify-between">
                <CardDescription>{t('insights.kpiCycleCompletion')}</CardDescription>
                <Target size={15} style={{ color: 'var(--fb-primary)' }} />
              </div>
              <CardTitle className="tabular-nums text-2xl">
                {burndown ? `${burndown.completionRate.toFixed(0)}%` : '—'}
              </CardTitle>
              <span
                className="tabular-nums text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {burndown
                  ? t('insights.kpiCycleMeta', {
                      done: burndown.completedTasks,
                      total: burndown.totalTasks,
                    })
                  : t('insights.burndownEmpty')}
              </span>
            </CardHeader>
          </Card>
        </div>

        {/* Cycle Burndown SVG Chart */}
        <Card>
          <CardHeader className="mb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <CardTitle>{t('insights.burndownTitle')}</CardTitle>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-0.5 w-4 border-t-2 border-dashed"
                      style={{ borderColor: 'var(--fb-outline)' }}
                    />
                    {t('insights.burndownIdeal')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-0.5 w-4 rounded"
                      style={{ background: 'var(--fb-primary)' }}
                    />
                    {t('insights.burndownActual')}
                  </span>
                </div>
              </div>

              {cycles.length > 0 ? (
                <select
                  aria-label="Select cycle"
                  value={selectedCycleId}
                  onChange={(e) => setSelectedCycleId(e.target.value)}
                  className="fb-input h-8 px-2.5 text-xs"
                >
                  {cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.start_date} → {c.end_date})
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </CardHeader>

          <CardContent>
            {!geometry || !burndown ? (
              <p
                className="m-0 py-8 text-center text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('insights.burndownEmpty')}
              </p>
            ) : (
              <div className="relative flex flex-col gap-2">
                <svg
                  viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                  className="h-auto w-full overflow-visible"
                  role="img"
                  aria-label={t('insights.burndownTitle')}
                >
                  <defs>
                    <linearGradient id="fbBurnFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--fb-primary)" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="var(--fb-primary)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal gridlines (exact integer ticks so points align with labels) */}
                  {(() => {
                    const step = Math.max(1, Math.ceil(geometry.maxY / 5));
                    const ticks: number[] = [];
                    for (let v = 0; v < geometry.maxY; v += step) ticks.push(v);
                    if (ticks[ticks.length - 1] !== geometry.maxY) ticks.push(geometry.maxY);
                    return ticks.map((val) => {
                      const frac = val / geometry.maxY;
                      const y = geometry.padding.top + geometry.innerH * (1 - frac);
                      return (
                        <g key={val}>
                          <line
                            x1={geometry.padding.left}
                            x2={CHART_W - geometry.padding.right}
                            y1={y}
                            y2={y}
                            stroke="var(--fb-outline-variant)"
                            strokeOpacity="0.55"
                            strokeDasharray="3 4"
                          />
                          <text
                            x={geometry.padding.left - 8}
                            y={y + 3}
                            textAnchor="end"
                            fontSize="10"
                            fill="var(--fb-on-surface-variant)"
                          >
                            {val}
                          </text>
                        </g>
                      );
                    });
                  })()}

                  {/* Ideal dashed line */}
                  <polyline
                    fill="none"
                    stroke="var(--fb-outline)"
                    strokeWidth="1.75"
                    strokeDasharray="5 5"
                    points={geometry.idealLine}
                  />

                  {/* Actual area + line */}
                  {geometry.actualAreaPath ? (
                    <path d={geometry.actualAreaPath} fill="url(#fbBurnFill)" />
                  ) : null}
                  {geometry.actualLine ? (
                    <polyline
                      fill="none"
                      stroke="var(--fb-primary)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={geometry.actualLine}
                    />
                  ) : null}

                  {/* Interactive points & date labels */}
                  {geometry.idealPoints.map((pt, idx) => {
                    const actualPt = geometry.actualPoints.find(
                      (a) => a.point.date === pt.point.date,
                    );
                    const showTick =
                      idx === 0 ||
                      idx === geometry.idealPoints.length - 1 ||
                      idx % Math.max(1, Math.ceil(geometry.idealPoints.length / 6)) === 0;
                    return (
                      <g key={pt.point.date}>
                        {showTick ? (
                          <text
                            x={pt.x}
                            y={CHART_H - 8}
                            textAnchor="middle"
                            fontSize="9.5"
                            fill="var(--fb-on-surface-variant)"
                          >
                            {pt.point.date.slice(5)}
                          </text>
                        ) : null}
                        {actualPt ? (
                          <circle
                            cx={actualPt.x}
                            cy={actualPt.y}
                            r={hoveredBurnIdx === idx ? 5 : 3}
                            fill="var(--fb-primary)"
                            stroke="var(--fb-card-bg)"
                            strokeWidth="1.5"
                          />
                        ) : null}
                        <rect
                          x={pt.x - 10}
                          y={geometry.padding.top}
                          width={20}
                          height={geometry.innerH}
                          fill="transparent"
                          onMouseEnter={() => setHoveredBurnIdx(idx)}
                          onMouseLeave={() => setHoveredBurnIdx(null)}
                        />
                      </g>
                    );
                  })}
                </svg>

                {hoveredBurn ? (
                  <div className="flex items-center gap-2 text-[11px]">
                    <Badge variant="outline" className="tabular-nums">
                      {hoveredBurn.date}
                    </Badge>
                    <span className="tabular-nums" style={{ color: 'var(--fb-on-surface-variant)' }}>
                      {t('insights.burndownIdeal')}: {hoveredBurn.idealRemaining.toFixed(1)}
                    </span>
                    <span className="tabular-nums font-semibold" style={{ color: 'var(--fb-primary)' }}>
                      {t('insights.burndownActual')}:{' '}
                      {hoveredBurn.actualRemaining ?? '—'}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Time Distribution */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader className="mb-3">
              <CardTitle>{t('insights.timeByProject')}</CardTitle>
            </CardHeader>
            <CardContent>
              {!timeReport || timeReport.byProject.length === 0 ? (
                <p
                  className="m-0 py-4 text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('insights.timeEmpty')}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {timeReport.byProject.map((slice) => {
                    const pct = Math.max(
                      4,
                      Math.round((slice.seconds / maxProjectSeconds) * 100),
                    );
                    const color = slice.color.startsWith('#')
                      ? slice.color
                      : paletteHex(slice.color);
                    return (
                      <li key={slice.projectId} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 truncate font-medium">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: color }}
                            />
                            <span className="truncate">{slice.projectName}</span>
                          </span>
                          <span
                            className="tabular-nums shrink-0 text-[11px]"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {formatHoursMinutes(slice.seconds)}
                          </span>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full"
                          style={{ background: 'var(--fb-surface-container-highest)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, background: color }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="mb-3">
              <CardTitle>{t('insights.timeByLabel')}</CardTitle>
            </CardHeader>
            <CardContent>
              {!timeReport || timeReport.byLabel.length === 0 ? (
                <p
                  className="m-0 py-4 text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('insights.timeEmpty')}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {timeReport.byLabel.map((slice) => {
                    const pct = Math.max(
                      4,
                      Math.round((slice.seconds / maxLabelSeconds) * 100),
                    );
                    const color = slice.color.startsWith('#')
                      ? slice.color
                      : paletteHex(slice.color);
                    return (
                      <li key={slice.labelId} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 truncate font-medium">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: color }}
                            />
                            <span className="truncate">{slice.labelName}</span>
                          </span>
                          <span
                            className="tabular-nums shrink-0 text-[11px]"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {formatHoursMinutes(slice.seconds)}
                          </span>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full"
                          style={{ background: 'var(--fb-surface-container-highest)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, background: color }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Productivity Heatmap (Pure SVG 6-Month Grid) */}
        <Card>
          <CardHeader className="mb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{t('insights.heatmapTitle')}</CardTitle>
                <CardDescription className="tabular-nums">
                  {t('insights.heatmapMeta', {
                    completed: heatmap?.totalCompleted ?? 0,
                    minutes: heatmap?.totalMinutes ?? 0,
                  })}
                </CardDescription>
              </div>
              <div
                className="flex items-center gap-1 text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                <span>{t('insights.heatmapLess')}</span>
                {[0, 1, 2, 3, 4].map((lvl) => (
                  <span
                    key={lvl}
                    className="inline-block h-2.5 w-2.5 rounded-[2px]"
                    style={{ background: heatmapLevelColor(lvl) }}
                  />
                ))}
                <span>{t('insights.heatmapMore')}</span>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div className="overflow-x-auto pb-1">
              <svg
                width={Math.max(360, heatmapCols.length * 15 + 16)}
                height={118}
                viewBox={`0 0 ${Math.max(360, heatmapCols.length * 15 + 16)} 118`}
                className="block h-auto max-w-full"
                role="img"
                aria-label={t('insights.heatmapTitle')}
              >
                {heatmapCols.map((col) => (
                  <g key={col.weekIndex} transform={`translate(${col.weekIndex * 15 + 4}, 0)`}>
                    {col.monthLabel ? (
                      <text
                        x={0}
                        y={11}
                        fontSize="10"
                        fontWeight="500"
                        fill="var(--fb-on-surface-variant)"
                      >
                        {col.monthLabel}
                      </text>
                    ) : null}
                    {col.cells.map(({ day, row }) => (
                      <rect
                        key={day.date}
                        x={0}
                        y={19 + row * 13}
                        width={10.5}
                        height={10.5}
                        rx={2.5}
                        fill={heatmapLevelColor(day.level)}
                        onMouseEnter={() => setHoveredDay(day)}
                        onMouseLeave={() => setHoveredDay(null)}
                      >
                        <title>
                          {t('insights.heatmapTooltip', {
                            date: day.date,
                            completed: day.tasksCompleted,
                            minutes: day.minutesLogged,
                          })}
                        </title>
                      </rect>
                    ))}
                  </g>
                ))}
              </svg>
            </div>
            {hoveredDay ? (
              <p
                className="tabular-nums m-0 mt-2 text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('insights.heatmapTooltip', {
                  date: hoveredDay.date,
                  completed: hoveredDay.tasksCompleted,
                  minutes: hoveredDay.minutesLogged,
                })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
