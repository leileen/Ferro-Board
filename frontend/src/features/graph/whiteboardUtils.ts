import type { CanvasItem, NodePosition } from '@/lib/types';

import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH } from './graphLayout';

export const WHITEBOARD_GRID_SIZE = 20;
export const VIEWPORT_CULL_MARGIN = 240;

export const STICKY_PALETTE = [
  { id: 'yellow', light: '#fef9c3', dark: 'rgba(234,179,8,0.22)', border: '#eab308' },
  { id: 'blue', light: '#dbeafe', dark: 'rgba(59,130,246,0.22)', border: '#3b82f6' },
  { id: 'green', light: '#dcfce7', dark: 'rgba(16,185,129,0.22)', border: '#10b981' },
  { id: 'rose', light: '#ffe4e6', dark: 'rgba(244,63,94,0.22)', border: '#f43f5e' },
  { id: 'purple', light: '#f3e8ff', dark: 'rgba(168,85,247,0.22)', border: '#a855f7' },
] as const;

export const FRAME_PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function snapToGrid(value: number, enabled: boolean, grid = WHITEBOARD_GRID_SIZE): number {
  if (!enabled) return Math.round(value);
  return Math.round(value / grid) * grid;
}

/**
 * Viewport culling check in world coordinates with generous padding margin
 * so off-screen nodes/stickies/frames never bloat layout/paint.
 */
export function isRectInViewport(
  rect: RectBox,
  viewport: { x: number; y: number; zoom: number },
  screenWidth: number,
  screenHeight: number,
  margin = VIEWPORT_CULL_MARGIN,
): boolean {
  const z = Math.max(0.1, viewport.zoom);
  const worldLeft = -viewport.x / z - margin;
  const worldTop = -viewport.y / z - margin;
  const worldRight = (screenWidth - viewport.x) / z + margin;
  const worldBottom = (screenHeight - viewport.y) / z + margin;

  return !(
    rect.x + rect.width < worldLeft ||
    rect.x > worldRight ||
    rect.y + rect.height < worldTop ||
    rect.y > worldBottom
  );
}

/**
 * Finds all non-frame canvas items & task nodes whose center point lies inside `frame`.
 */
export function findItemsInsideFrame(
  frame: CanvasItem,
  items: CanvasItem[],
  taskPositions: Record<string, NodePosition>,
): { childItemIds: string[]; childTaskIds: string[] } {
  const childItemIds: string[] = [];
  for (const item of items) {
    if (item.id === frame.id || item.kind === 'frame') continue;
    const cx = item.x + item.width / 2;
    const cy = item.y + item.height / 2;
    if (
      cx >= frame.x &&
      cx <= frame.x + frame.width &&
      cy >= frame.y &&
      cy <= frame.y + frame.height
    ) {
      childItemIds.push(item.id);
    }
  }

  const childTaskIds: string[] = [];
  for (const [taskId, pos] of Object.entries(taskPositions)) {
    const cx = pos.x + GRAPH_NODE_WIDTH / 2;
    const cy = pos.y + GRAPH_NODE_HEIGHT / 2;
    if (
      cx >= frame.x &&
      cx <= frame.x + frame.width &&
      cy >= frame.y &&
      cy <= frame.y + frame.height
    ) {
      childTaskIds.push(taskId);
    }
  }

  return { childItemIds, childTaskIds };
}

export interface WhiteboardUndoSnapshot {
  items: CanvasItem[];
  taskPositions: Record<string, NodePosition>;
}

/**
 * Applies a single atomic group-frame drag delta returning both updated snapshot
 * and a 1-step Undo entry without intermediate mutations.
 */
export function applyFrameDragCommit(
  frameId: string,
  childItemIds: string[],
  childTaskIds: string[],
  dx: number,
  dy: number,
  items: CanvasItem[],
  taskPositions: Record<string, NodePosition>,
): { nextItems: CanvasItem[]; nextTaskPositions: Record<string, NodePosition>; undo: WhiteboardUndoSnapshot } {
  const undo: WhiteboardUndoSnapshot = {
    items: items.map((i) => ({ ...i })),
    taskPositions: Object.fromEntries(
      Object.entries(taskPositions).map(([k, v]) => [k, { ...v }]),
    ),
  };
  const movedItemSet = new Set([frameId, ...childItemIds]);
  const nextItems = items.map((item) =>
    movedItemSet.has(item.id)
      ? { ...item, x: Math.round(item.x + dx), y: Math.round(item.y + dy) }
      : item,
  );
  const nextTaskPositions = { ...taskPositions };
  for (const tid of childTaskIds) {
    const cur = taskPositions[tid];
    if (cur) {
      nextTaskPositions[tid] = {
        x: Math.round(cur.x + dx),
        y: Math.round(cur.y + dy),
      };
    }
  }
  return { nextItems, nextTaskPositions, undo };
}
