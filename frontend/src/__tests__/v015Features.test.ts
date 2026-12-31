import { describe, expect, it } from 'vitest';

import {
  computeAutoLayout,
  ensureNodePositions,
  GRAPH_NODE_HEIGHT,
  GRAPH_NODE_WIDTH,
  wouldCreateBlocksCycle,
} from '@/features/graph/graphLayout';
import {
  computeOverlapColumns,
  snapMinute,
} from '@/features/calendar/timeBlockLayout';
import type { GraphEdge, GraphNode, TimeBlock } from '@/lib/types';

function makeNode(id: string, key: string, x: number | null = null, y: number | null = null): GraphNode {
  return {
    id,
    key,
    title: `Task ${key}`,
    status: 'todo',
    priority: 'medium',
    laneId: 'lane-1',
    dueDate: null,
    x,
    y,
    isBlocked: false,
  };
}

function overlaps(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return !(
    a.x + GRAPH_NODE_WIDTH <= b.x ||
    b.x + GRAPH_NODE_WIDTH <= a.x ||
    a.y + GRAPH_NODE_HEIGHT <= b.y ||
    b.y + GRAPH_NODE_HEIGHT <= a.y
  );
}

describe('v0.1.5 Stage 1: Spatial Graph layout & cycle detection', () => {
  it('computes non-overlapping topological layers for connected nodes', () => {
    const nodes = [
      makeNode('a', 'FB-1'),
      makeNode('b', 'FB-2'),
      makeNode('c', 'FB-3'),
      makeNode('d', 'FB-4'),
    ];
    const edges: GraphEdge[] = [
      { id: 'e1', sourceId: 'a', targetId: 'b', kind: 'blocks' },
      { id: 'e2', sourceId: 'a', targetId: 'c', kind: 'blocks' },
      { id: 'e3', sourceId: 'b', targetId: 'd', kind: 'blocks' },
    ];
    const pos = computeAutoLayout(nodes, edges);
    expect(pos.a.x).toBeLessThan(pos.b.x);
    expect(pos.b.x).toBeLessThan(pos.d.x);
    const list = Object.values(pos);
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        expect(overlaps(list[i], list[j])).toBe(false);
      }
    }
  });

  it('places unpositioned nodes without overlapping saved positions', () => {
    const nodes = [
      makeNode('a', 'FB-1', 48, 48),
      makeNode('b', 'FB-2', null, null),
      makeNode('c', 'FB-3', null, null),
    ];
    const pos = ensureNodePositions(nodes, []);
    expect(pos.a).toEqual({ x: 48, y: 48 });
    expect(overlaps(pos.a, pos.b)).toBe(false);
    expect(overlaps(pos.a, pos.c)).toBe(false);
    expect(overlaps(pos.b, pos.c)).toBe(false);
  });

  it('detects direct and indirect blocks cycles with DFS', () => {
    const edges: GraphEdge[] = [
      { id: 'e1', sourceId: 'a', targetId: 'b', kind: 'blocks' },
      { id: 'e2', sourceId: 'b', targetId: 'c', kind: 'blocks' },
    ];
    expect(wouldCreateBlocksCycle(edges, 'a', 'a')).toBe(true);
    expect(wouldCreateBlocksCycle(edges, 'c', 'a')).toBe(true);
    expect(wouldCreateBlocksCycle(edges, 'a', 'c')).toBe(false);
    expect(wouldCreateBlocksCycle(edges, 'c', 'd')).toBe(false);
  });
});

describe('v0.1.5 Stage 3: Time-Blocking overlap & snapping', () => {
  it('snaps minutes cleanly to 15-minute increments', () => {
    expect(snapMinute(547)).toBe(540);
    expect(snapMinute(555)).toBe(555);
    expect(snapMinute(-20)).toBe(0);
    expect(snapMinute(2000)).toBe(1425);
  });

  it('splits overlapping blocks into side-by-side columns cleanly', () => {
    const blocks: TimeBlock[] = [
      { id: 'b1', taskId: 't1', date: '2026-12-31', startMinute: 540, durationMinutes: 90 },
      { id: 'b2', taskId: 't2', date: '2026-12-31', startMinute: 570, durationMinutes: 60 },
      { id: 'b3', taskId: 't3', date: '2026-12-31', startMinute: 720, durationMinutes: 60 },
    ];
    const layout = computeOverlapColumns(blocks);
    expect(layout.get('b1')?.totalColumns).toBe(2);
    expect(layout.get('b2')?.totalColumns).toBe(2);
    expect(layout.get('b1')?.column).not.toBe(layout.get('b2')?.column);
    expect(layout.get('b3')).toEqual({ column: 0, totalColumns: 1 });
  });
});
