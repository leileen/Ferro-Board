import { describe, expect, it } from 'vitest';

import {
  applyFrameDragCommit,
  findItemsInsideFrame,
  isRectInViewport,
  snapToGrid,
} from '@/features/graph/whiteboardUtils';
import type { CanvasItem, NodePosition } from '@/lib/types';

describe('v1.2.0 Stage 4 — Spatial Whiteboard Utilities', () => {
  it('snaps coordinates to grid when enabled', () => {
    expect(snapToGrid(31, true, 20)).toBe(40);
    expect(snapToGrid(29, true, 20)).toBe(20);
    expect(snapToGrid(31, false, 20)).toBe(31);
  });

  it('culls off-screen items via viewport culling with margin', () => {
    const vp = { x: 0, y: 0, zoom: 1 };
    expect(isRectInViewport({ x: 100, y: 100, width: 200, height: 100 }, vp, 1280, 720)).toBe(true);
    expect(isRectInViewport({ x: 3000, y: 3000, width: 200, height: 100 }, vp, 1280, 720)).toBe(false);
  });

  it('finds children inside a Group Frame and commits drag as 1 atomic Undo step', () => {
    const frame: CanvasItem = {
      id: 'frm-1',
      projectId: 'p1',
      kind: 'frame',
      x: 100,
      y: 100,
      width: 500,
      height: 400,
      zIndex: 0,
      title: 'Frame A',
      content: '',
      color: '#6366f1',
      storageKey: null,
      parentFrameId: null,
      updatedAt: 1,
    };
    const stickyIn: CanvasItem = {
      ...frame,
      id: 'stk-in',
      kind: 'sticky',
      x: 150,
      y: 150,
      width: 160,
      height: 120,
      content: 'Inside',
    };
    const stickyOut: CanvasItem = {
      ...frame,
      id: 'stk-out',
      kind: 'sticky',
      x: 900,
      y: 900,
      width: 160,
      height: 120,
      content: 'Outside',
    };
    const taskPositions: Record<string, NodePosition> = {
      't-in': { x: 200, y: 200 },
      't-out': { x: 1100, y: 800 },
    };

    const contained = findItemsInsideFrame(frame, [frame, stickyIn, stickyOut], taskPositions);
    expect(contained.childItemIds).toEqual(['stk-in']);
    expect(contained.childTaskIds).toEqual(['t-in']);

    const committed = applyFrameDragCommit(
      frame.id,
      contained.childItemIds,
      contained.childTaskIds,
      100,
      60,
      [frame, stickyIn, stickyOut],
      taskPositions,
    );

    expect(committed.nextItems.find((i) => i.id === 'frm-1')!.x).toBe(200);
    expect(committed.nextItems.find((i) => i.id === 'stk-in')!.y).toBe(210);
    expect(committed.nextItems.find((i) => i.id === 'stk-out')!.x).toBe(900);
    expect(committed.nextTaskPositions['t-in']).toEqual({ x: 300, y: 260 });
    expect(committed.nextTaskPositions['t-out']).toEqual({ x: 1100, y: 800 });
    // Undo snapshot preserves pre-drag coordinates untouched
    expect(committed.undo.items.find((i) => i.id === 'frm-1')!.x).toBe(100);
    expect(committed.undo.taskPositions['t-in']).toEqual({ x: 200, y: 200 });
  });
});
