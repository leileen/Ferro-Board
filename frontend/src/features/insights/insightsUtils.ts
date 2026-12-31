import type { BurndownPoint, HeatmapDay } from '@/lib/types';

export interface SvgPoint {
  x: number;
  y: number;
  point: BurndownPoint;
}

export interface HeatmapWeekColumn {
  weekIndex: number;
  monthLabel: string | null;
  cells: {
    day: HeatmapDay;
    row: number; // 0 = Mon .. 6 = Sun
  }[];
}

export function buildBurndownGeometry(
  points: BurndownPoint[],
  width: number,
  height: number,
  padding = { top: 18, right: 20, bottom: 28, left: 36 },
) {
  const innerW = Math.max(1, width - padding.left - padding.right);
  const innerH = Math.max(1, height - padding.top - padding.bottom);
  const maxY = Math.max(
    1,
    ...points.map((p) => Math.max(p.idealRemaining, p.actualRemaining ?? 0)),
  );
  const denomX = Math.max(1, points.length - 1);

  const mapX = (i: number) => padding.left + (i / denomX) * innerW;
  const mapY = (val: number) => padding.top + innerH - (val / maxY) * innerH;

  const idealPoints: SvgPoint[] = points.map((p, i) => ({
    x: mapX(i),
    y: mapY(p.idealRemaining),
    point: p,
  }));

  const actualPoints: SvgPoint[] = points
    .map((p, i) =>
      p.actualRemaining === null
        ? null
        : { x: mapX(i), y: mapY(p.actualRemaining), point: p },
    )
    .filter((v): v is SvgPoint => v !== null);

  const toPolyline = (list: SvgPoint[]) =>
    list.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const actualAreaPath =
    actualPoints.length >= 2
      ? [
          `M ${actualPoints[0].x.toFixed(1)} ${(padding.top + innerH).toFixed(1)}`,
          ...actualPoints.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${actualPoints[actualPoints.length - 1].x.toFixed(1)} ${(padding.top + innerH).toFixed(1)}`,
          'Z',
        ].join(' ')
      : '';

  return {
    innerW,
    innerH,
    maxY,
    padding,
    idealLine: toPolyline(idealPoints),
    actualLine: toPolyline(actualPoints),
    actualAreaPath,
    idealPoints,
    actualPoints,
  };
}

export function buildHeatmapColumns(days: HeatmapDay[]): HeatmapWeekColumn[] {
  if (days.length === 0) return [];
  const columns: HeatmapWeekColumn[] = [];
  let current: HeatmapWeekColumn | null = null;
  let lastMonth = -1;

  for (const day of days) {
    const parts = day.date.split('-').map((n) => Number.parseInt(n, 10));
    const dt = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
    const jsDay = dt.getDay(); // 0=Sun..6=Sat
    const row = jsDay === 0 ? 6 : jsDay - 1; // 0=Mon..6=Sun

    if (!current || row === 0) {
      const month = dt.getMonth();
      const monthLabel =
        month !== lastMonth
          ? dt.toLocaleString(undefined, { month: 'short' })
          : null;
      lastMonth = month;
      current = { weekIndex: columns.length, monthLabel, cells: [] };
      columns.push(current);
    }

    current.cells.push({ day, row });
  }

  return columns;
}

export function heatmapLevelColor(level: number): string {
  switch (level) {
    case 1:
      return 'color-mix(in oklab, var(--fb-primary) 26%, var(--fb-surface-container-highest))';
    case 2:
      return 'color-mix(in oklab, var(--fb-primary) 50%, var(--fb-surface-container-highest))';
    case 3:
      return 'color-mix(in oklab, var(--fb-primary) 75%, var(--fb-surface-container-highest))';
    case 4:
      return 'var(--fb-primary)';
    default:
      return 'var(--fb-surface-container-highest)';
  }
}

export function formatHoursMinutes(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}
