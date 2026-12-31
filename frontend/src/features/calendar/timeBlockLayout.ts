import type { TimeBlock } from '@/lib/types';

export const START_HOUR = 6;
export const END_HOUR = 23;
export const START_MINUTE = START_HOUR * 60;
export const END_MINUTE = END_HOUR * 60;
export const SLOT_MINUTES = 15;
export const PIXELS_PER_HOUR = 64;
export const PIXELS_PER_MINUTE = PIXELS_PER_HOUR / 60;

export function snapMinute(raw: number): number {
  const snapped = Math.round(raw / SLOT_MINUTES) * SLOT_MINUTES;
  return Math.min(1425, Math.max(0, snapped));
}

export function formatMinuteOfDay(minute: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(minute)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatMinutesLabel(totalMinutes: number, locale: string): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (locale === 'vi') {
    if (h > 0 && m > 0) return `${h}g ${m}p`;
    if (h > 0) return `${h}g`;
    return `${m}p`;
  }
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function toIsoLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateSpan(anchor: Date, spanDays: 1 | 3 | 5 | 7): string[] {
  const out: string[] = [];
  const base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  for (let i = 0; i < spanDays; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    out.push(toIsoLocal(d));
  }
  return out;
}

export interface OverlapPlacement {
  column: number;
  totalColumns: number;
}

/**
 * Partitions overlapping time blocks on a single day into side-by-side columns
 * so concurrent blocks divide width cleanly without ever hiding each other.
 */
export function computeOverlapColumns(
  blocks: TimeBlock[],
): Map<string, OverlapPlacement> {
  const result = new Map<string, OverlapPlacement>();
  if (blocks.length === 0) return result;

  const sorted = [...blocks].sort((a, b) => {
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    if (a.durationMinutes !== b.durationMinutes) return b.durationMinutes - a.durationMinutes;
    return a.id.localeCompare(b.id);
  });

  // Group into connected overlapping clusters
  const clusters: TimeBlock[][] = [];
  let currentCluster: TimeBlock[] = [];
  let clusterEnd = -1;

  for (const block of sorted) {
    const blockEnd = block.startMinute + block.durationMinutes;
    if (currentCluster.length === 0 || block.startMinute < clusterEnd) {
      currentCluster.push(block);
      clusterEnd = Math.max(clusterEnd, blockEnd);
    } else {
      clusters.push(currentCluster);
      currentCluster = [block];
      clusterEnd = blockEnd;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  for (const cluster of clusters) {
    const columnEndTimes: number[] = [];
    const assigned = new Map<string, number>();

    for (const block of cluster) {
      const end = block.startMinute + block.durationMinutes;
      let colIdx = columnEndTimes.findIndex((colEnd) => colEnd <= block.startMinute);
      if (colIdx === -1) {
        colIdx = columnEndTimes.length;
        columnEndTimes.push(end);
      } else {
        columnEndTimes[colIdx] = end;
      }
      assigned.set(block.id, colIdx);
    }

    const totalColumns = Math.max(1, columnEndTimes.length);
    for (const block of cluster) {
      result.set(block.id, {
        column: assigned.get(block.id) ?? 0,
        totalColumns,
      });
    }
  }

  return result;
}
