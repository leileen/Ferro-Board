import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, Clock, Flame, Target } from 'lucide-react';

import { useResizeSuppression } from '@/design-system/motion';
import { paletteHex } from '@/design-system/spaceTheme';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  RollingNumber,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  ActivityHeatmapReport,
  Cycle,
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
import { DeepWorkInsightsCard } from './DeepWorkInsightsCard';

interface InsightsViewProps {
  activeProject: Project | null;
}

const CHART_W = 680;
const CHART_H = 220;

const KpiSummaryGrid = memo(function KpiSummaryGrid({
  timeReport,
  heatmap,
  burndown,
}: {
  timeReport: TimeAnalyticsReport | null;
  heatmap: ActivityHeatmapReport | null;
  burndown: CycleBurndownReport | null;
}) {
  const t = useT();
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="fb-card-chart">
        <CardHeader className="mb-0">
          <div className="flex items-center justify-between gap-2">
            <CardDescription>{t('insights.kpiCompletedWeek')}</CardDescription>
            <CheckCircle2 size={15} className="shrink-0" style={{ color: 'var(--fb-success)' }} />
          </div>
          <p
            className="tabular-nums m-0 text-2xl font-bold leading-tight"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            <RollingNumber value={timeReport?.completedThisWeek ?? 0} />
          </p>
        </CardHeader>
      </Card>

      <Card className="fb-card-chart">
        <CardHeader className="mb-0">
          <div className="flex items-center justify-between gap-2">
            <CardDescription>{t('insights.kpiFocusTime')}</CardDescription>
            <Clock size={15} className="shrink-0" style={{ color: 'var(--fb-primary)' }} />
          </div>
          <p
            className="tabular-nums m-0 text-2xl font-bold leading-tight"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {formatHoursMinutes(timeReport?.totalSeconds ?? 0)}
          </p>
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

      <Card className="fb-card-chart">
        <CardHeader className="mb-0">
          <div className="flex items-center justify-between gap-2">
            <CardDescription>{t('insights.kpiStreak')}</CardDescription>
            <Flame size={15} className="shrink-0" style={{ color: '#f97316' }} />
          </div>
          <p
            className="tabular-nums m-0 text-2xl font-bold leading-tight"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('insights.kpiDays', { count: heatmap?.currentStreak ?? 0 })}
          </p>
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

      <Card className="fb-card-chart">
        <CardHeader className="mb-0">
          <div className="flex items-center justify-between gap-2">
            <CardDescription>{t('insights.kpiCycleCompletion')}</CardDescription>
            <Target size={15} className="shrink-0" style={{ color: 'var(--fb-primary)' }} />
          </div>
          <p
            className="tabular-nums m-0 text-2xl font-bold leading-tight"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {burndown ? <RollingNumber value={burndown.completionRate} suffix="%" /> : '—'}
          </p>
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
  );
});

const BurndownChartCard = memo(function BurndownChartCard({
  burndown,
  cycles,
  selectedCycleId,
  onSelectCycle,
}: {
  burndown: CycleBurndownReport | null;
  cycles: Cycle[];
  selectedCycleId: string;
  onSelectCycle: (id: string) => void;
}) {
  const t = useT();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingIdxRef = useRef<number | null>(null);

  const geometry = useMemo(() => {
    if (!burndown || burndown.points.length === 0) return null;
    return buildBurndownGeometry(burndown.points, CHART_W, CHART_H);
  }, [burndown]);

  useEffect(() => {
    setHoveredIdx(null);
  }, [selectedCycleId]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scheduleHover = useCallback((idx: number | null) => {
    pendingIdxRef.current = idx;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const next = pendingIdxRef.current;
      setHoveredIdx((prev) => (prev === next ? prev : next));
    });
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (!geometry || geometry.idealPoints.length === 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((event.clientX - rect.left) / rect.width) * CHART_W;
      const frac = Math.min(
        1,
        Math.max(0, (svgX - geometry.padding.left) / geometry.innerW),
      );
      const idx = Math.round(frac * (geometry.idealPoints.length - 1));
      scheduleHover(idx);
    },
    [geometry, scheduleHover],
  );

  const hoveredPoint =
    hoveredIdx !== null && burndown?.points[hoveredIdx]
      ? burndown.points[hoveredIdx]
      : null;
  const hoveredSvgPt =
    hoveredIdx !== null && geometry?.idealPoints[hoveredIdx]
      ? geometry.idealPoints[hoveredIdx]
      : null;
  const hoveredActualPt =
    hoveredPoint && geometry
      ? geometry.actualByDate[hoveredPoint.date] ?? null
      : null;

  return (
    <Card className="fb-card-chart">
      <CardHeader className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>{t('insights.burndownTitle')}</CardTitle>
            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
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
              onChange={(e) => onSelectCycle(e.target.value)}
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
          <div className="flex flex-col gap-2">
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="h-auto w-full cursor-crosshair select-none overflow-visible"
              role="img"
              aria-label={t('insights.burndownTitle')}
              onPointerMove={handlePointerMove}
              onPointerLeave={() => scheduleHover(null)}
            >
              <defs>
                <linearGradient id="fbBurnFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--fb-primary)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--fb-primary)" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Horizontal gridlines */}
              {geometry.yTicks.map((val) => {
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
              })}

              {/* Ideal dashed line */}
              <polyline
                fill="none"
                stroke="var(--fb-outline)"
                strokeWidth="1.75"
                strokeDasharray="5 5"
                points={geometry.idealLine}
              />

              {/* Actual area + line (pathLength + stroke-dashoffset & clip-path reveal) */}
              {geometry.actualAreaPath ? (
                <path
                  key={`area-${selectedCycleId}-${burndown.completedTasks}`}
                  d={geometry.actualAreaPath}
                  fill="url(#fbBurnFill)"
                  className="fb-area-reveal"
                />
              ) : null}
              {geometry.actualLine ? (
                <path
                  key={`line-${selectedCycleId}-${burndown.completedTasks}`}
                  d={`M ${geometry.actualLine.replace(/\s+/g, ' L ')}`}
                  fill="none"
                  stroke="var(--fb-primary)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1}
                  className="fb-line-draw"
                />
              ) : null}

              {/* Date ticks & actual dots (O(1) lookup via actualByDate) */}
              {geometry.idealPoints.map((pt, idx) => {
                const actualPt = geometry.actualByDate[pt.point.date];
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
                        r={3}
                        fill="var(--fb-primary)"
                        stroke="var(--fb-card-bg)"
                        strokeWidth="1.5"
                      />
                    ) : null}
                  </g>
                );
              })}

              {/* Crosshair overlay (single GPU-friendly line + highlight dot) */}
              {hoveredSvgPt ? (
                <g pointerEvents="none">
                  <line
                    x1={hoveredSvgPt.x}
                    x2={hoveredSvgPt.x}
                    y1={geometry.padding.top}
                    y2={geometry.padding.top + geometry.innerH}
                    stroke="var(--fb-primary)"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  {hoveredActualPt ? (
                    <circle
                      cx={hoveredActualPt.x}
                      cy={hoveredActualPt.y}
                      r={5}
                      fill="var(--fb-primary)"
                      stroke="var(--fb-card-bg)"
                      strokeWidth="2"
                    />
                  ) : null}
                </g>
              ) : null}
            </svg>

            {/* Fixed-height readout strip to prevent ANY layout shift on hover */}
            <div className="flex h-6 items-center gap-2 text-[11px]">
              {hoveredPoint ? (
                <>
                  <Badge variant="outline" className="tabular-nums px-2 py-0 text-[10px]">
                    {hoveredPoint.date}
                  </Badge>
                  <span className="tabular-nums" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {t('insights.burndownIdeal')}: {hoveredPoint.idealRemaining.toFixed(1)}
                  </span>
                  <span className="tabular-nums font-semibold" style={{ color: 'var(--fb-primary)' }}>
                    {t('insights.burndownActual')}: {hoveredPoint.actualRemaining ?? '—'}
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('insights.burndownIdleHint')}
                </span>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});

const TimeDistributionGrid = memo(function TimeDistributionGrid({
  timeReport,
}: {
  timeReport: TimeAnalyticsReport | null;
}) {
  const t = useT();

  const maxProjectSeconds = useMemo(
    () => Math.max(1, ...(timeReport?.byProject.map((s) => s.seconds) ?? [0])),
    [timeReport?.byProject],
  );
  const maxLabelSeconds = useMemo(
    () => Math.max(1, ...(timeReport?.byLabel.map((s) => s.seconds) ?? [0])),
    [timeReport?.byLabel],
  );

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="fb-card-chart">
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
                const ratio = Math.max(0.04, Math.min(1, slice.seconds / maxProjectSeconds));
                const color = slice.color.startsWith('#')
                  ? slice.color
                  : paletteHex(slice.color);
                return (
                  <li key={slice.projectId} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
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
                        className="fb-bar-fill h-full w-full rounded-full"
                        style={{
                          clipPath: `inset(0 ${((1 - ratio) * 100).toFixed(2)}% 0 0 round 9999px)`,
                          background: color,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="fb-card-chart">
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
                const ratio = Math.max(0.04, Math.min(1, slice.seconds / maxLabelSeconds));
                const color = slice.color.startsWith('#')
                  ? slice.color
                  : paletteHex(slice.color);
                return (
                  <li key={slice.labelId} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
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
                        className="fb-bar-fill h-full w-full rounded-full"
                        style={{
                          clipPath: `inset(0 ${((1 - ratio) * 100).toFixed(2)}% 0 0 round 9999px)`,
                          background: color,
                        }}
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
  );
});

const ActivityHeatmapCard = memo(function ActivityHeatmapCard({
  heatmap,
  heatmapDays,
  onChangeHeatmapDays,
}: {
  heatmap: ActivityHeatmapReport | null;
  heatmapDays: 180 | 365;
  onChangeHeatmapDays: (days: 180 | 365) => void;
}) {
  const t = useT();
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingDayRef = useRef<HeatmapDay | null>(null);

  const days = heatmap?.days ?? [];
  const heatmapCols = useMemo(() => buildHeatmapColumns(days), [days]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scheduleHover = useCallback((day: HeatmapDay | null) => {
    pendingDayRef.current = day;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const next = pendingDayRef.current;
      setHoveredDay((prev) => (prev?.date === next?.date ? prev : next));
    });
  }, []);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const target = event.target as SVGElement | null;
      const rawIdx = target?.getAttribute?.('data-day-idx');
      if (!rawIdx) {
        scheduleHover(null);
        return;
      }
      const idx = Number.parseInt(rawIdx, 10);
      scheduleHover(Number.isFinite(idx) && days[idx] ? days[idx] : null);
    },
    [days, scheduleHover],
  );

  const svgWidth = Math.max(360, heatmapCols.length * 14 + 12);

  return (
    <Card className="fb-card-chart">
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
          <div className="flex flex-wrap items-center gap-3">
            <div className="fb-toolbar-group inline-flex p-0.5">
              {([180, 365] as const).map((span) => (
                <button
                  key={span}
                  type="button"
                  data-active={heatmapDays === span ? 'true' : undefined}
                  onClick={() => onChangeHeatmapDays(span)}
                  className="fb-segment-select tabular-nums h-6 px-2 text-[11px]"
                >
                  {span === 180
                    ? t('insights.heatmapRange180')
                    : t('insights.heatmapRange365')}
                </button>
              ))}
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
        </div>
      </CardHeader>

      <CardContent>
        <div className="overflow-x-auto pb-1">
          <svg
            key={`hm-${heatmapDays}`}
            width={svgWidth}
            height={116}
            viewBox={`0 0 ${svgWidth} 116`}
            className="fb-heatmap-fade block h-auto max-w-full select-none"
            role="img"
            aria-label={t('insights.heatmapTitle')}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => scheduleHover(null)}
          >
            {heatmapCols.map((col) => (
              <g key={col.weekIndex} transform={`translate(${col.weekIndex * 14 + 4}, 0)`}>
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
                {col.cells.map(({ day, dayIndex, row }) => (
                  <rect
                    key={day.date}
                    data-day-idx={dayIndex}
                    x={0}
                    y={19 + row * 13}
                    width={10}
                    height={10}
                    rx={2.5}
                    fill={heatmapLevelColor(day.level)}
                  />
                ))}
              </g>
            ))}
          </svg>
        </div>
        {/* Fixed-height footer prevents layout jump while scrubbing across cells */}
        <p
          className="tabular-nums m-0 mt-2 h-5 text-[11px] leading-5"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {hoveredDay
            ? t('insights.heatmapTooltip', {
                date: hoveredDay.date,
                completed: hoveredDay.tasksCompleted,
                minutes: hoveredDay.minutesLogged,
              })
            : t('insights.heatmapIdleHint')}
        </p>
      </CardContent>
    </Card>
  );
});

export function InsightsView({ activeProject }: InsightsViewProps) {
  const t = useT();
  const isResizing = useResizeSuppression();
  const cycles = useWorkspaceStore((s) => s.cycles);
  const projects = useWorkspaceStore((s) => s.projects);

  const [scope, setScope] = useState<'all' | 'project'>(
    activeProject ? 'project' : 'all',
  );
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [heatmapDays, setHeatmapDays] = useState<180 | 365>(180);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [burndown, setBurndown] = useState<CycleBurndownReport | null>(null);
  const [timeReport, setTimeReport] = useState<TimeAnalyticsReport | null>(null);
  const [heatmap, setHeatmap] = useState<ActivityHeatmapReport | null>(null);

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
    void api
      .getInsightsBundle({
        projectId: effectiveProjectId,
        rangeDays,
        heatmapDays,
        cycleId: selectedCycleId || null,
        utcOffsetMinutes: offset,
      })
      .then((bundle) => {
        if (!active) return;
        setTimeReport(bundle.timeReport);
        setHeatmap(bundle.heatmap);
        setBurndown(bundle.burndown);
      })
      .catch(() => {
        if (!active) return;
        setBurndown(null);
      });
    return () => {
      active = false;
    };
  }, [effectiveProjectId, rangeDays, heatmapDays, selectedCycleId]);

  return (
    <div
      className="flex-1 overflow-y-auto p-6"
      data-resizing={isResizing ? 'true' : undefined}
    >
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

        <KpiSummaryGrid
          timeReport={timeReport}
          heatmap={heatmap}
          burndown={burndown}
        />

        <DeepWorkInsightsCard rangeDays={rangeDays} />

        <BurndownChartCard
          burndown={burndown}
          cycles={cycles}
          selectedCycleId={selectedCycleId}
          onSelectCycle={setSelectedCycleId}
        />

        <TimeDistributionGrid timeReport={timeReport} />

        <ActivityHeatmapCard
          heatmap={heatmap}
          heatmapDays={heatmapDays}
          onChangeHeatmapDays={setHeatmapDays}
        />
      </div>
    </div>
  );
}
