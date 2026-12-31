import type { GraphEdge, GraphNode, NodePosition } from '@/lib/types';

export const GRAPH_NODE_WIDTH = 228;
export const GRAPH_NODE_HEIGHT = 96;
export const GRAPH_GAP_X = 112;
export const GRAPH_GAP_Y = 48;
export const GRAPH_PADDING = 48;

/**
 * Pure topological layer layout for a directed dependency graph.
 * Guarantees zero overlap between any two returned nodes even when edges are absent.
 */
export function computeAutoLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Record<string, NodePosition> {
  const result: Record<string, NodePosition> = {};
  if (nodes.length === 0) return result;

  const nodeIds = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  const indegree = new Map<string, number>();

  for (const node of nodes) {
    adj.set(node.id, []);
    indegree.set(node.id, 0);
  }

  for (const edge of edges) {
    if (edge.kind !== 'blocks' || edge.sourceId === edge.targetId) continue;
    if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId)) continue;
    adj.get(edge.sourceId)!.push(edge.targetId);
    indegree.set(edge.targetId, (indegree.get(edge.targetId) ?? 0) + 1);
  }

  // Kahn's algorithm to compute longest topological depth (column index).
  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const node of nodes) {
    if ((indegree.get(node.id) ?? 0) === 0) {
      queue.push(node.id);
      depth.set(node.id, 0);
    }
  }
  queue.sort();

  const visited = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift()!;
    visited.add(u);
    const du = depth.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const prev = depth.get(v) ?? 0;
      if (du + 1 > prev) {
        depth.set(v, du + 1);
      }
      const nextDeg = (indegree.get(v) ?? 1) - 1;
      indegree.set(v, nextDeg);
      if (nextDeg === 0) {
        queue.push(v);
      }
    }
  }

  // Defensively place any unvisited nodes (e.g., from legacy data) in column 0.
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      depth.set(node.id, 0);
    }
  }

  // Group nodes by column and keep connected nodes before disconnected ones.
  const columns = new Map<number, GraphNode[]>();
  const connectedIds = new Set<string>();
  for (const edge of edges) {
    if (edge.kind === 'blocks' && nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId)) {
      connectedIds.add(edge.sourceId);
      connectedIds.add(edge.targetId);
    }
  }

  for (const node of nodes) {
    const col = depth.get(node.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }

  const colKeys = Array.from(columns.keys()).sort((a, b) => a - b);
  for (const col of colKeys) {
    const group = columns.get(col)!;
    group.sort((a, b) => {
      const ac = connectedIds.has(a.id) ? 0 : 1;
      const bc = connectedIds.has(b.id) ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return a.key.localeCompare(b.key);
    });

    // If there are no edges at all and many nodes, wrap into a neat grid.
    if (connectedIds.size === 0 && group.length > 4) {
      const colsCount = Math.min(4, Math.ceil(Math.sqrt(group.length)));
      group.forEach((node, idx) => {
        const c = idx % colsCount;
        const r = Math.floor(idx / colsCount);
        result[node.id] = {
          x: GRAPH_PADDING + c * (GRAPH_NODE_WIDTH + GRAPH_GAP_X),
          y: GRAPH_PADDING + r * (GRAPH_NODE_HEIGHT + GRAPH_GAP_Y),
        };
      });
    } else {
      group.forEach((node, row) => {
        result[node.id] = {
          x: GRAPH_PADDING + col * (GRAPH_NODE_WIDTH + GRAPH_GAP_X),
          y: GRAPH_PADDING + row * (GRAPH_NODE_HEIGHT + GRAPH_GAP_Y),
        };
      });
    }
  }

  return result;
}

function rectsOverlap(a: NodePosition, b: NodePosition): boolean {
  const pad = 16;
  return !(
    a.x + GRAPH_NODE_WIDTH + pad <= b.x ||
    b.x + GRAPH_NODE_WIDTH + pad <= a.x ||
    a.y + GRAPH_NODE_HEIGHT + pad <= b.y ||
    b.y + GRAPH_NODE_HEIGHT + pad <= a.y
  );
}

/**
 * Preserves existing saved coordinates while placing unpositioned nodes cleanly
 * without overlapping any already-placed node.
 */
export function ensureNodePositions(
  nodes: GraphNode[],
  edges: GraphEdge[],
): Record<string, NodePosition> {
  const auto = computeAutoLayout(nodes, edges);
  const result: Record<string, NodePosition> = {};
  const placed: NodePosition[] = [];
  const missing: GraphNode[] = [];

  for (const node of nodes) {
    if (
      typeof node.x === 'number' &&
      Number.isFinite(node.x) &&
      typeof node.y === 'number' &&
      Number.isFinite(node.y)
    ) {
      const pos = { x: node.x, y: node.y };
      result[node.id] = pos;
      placed.push(pos);
    } else {
      missing.push(node);
    }
  }

  if (missing.length === 0) return result;

  if (placed.length === 0) {
    return auto;
  }

  let maxRight = Math.max(...placed.map((p) => p.x + GRAPH_NODE_WIDTH));
  let minY = Math.min(...placed.map((p) => p.y));
  const fallbackStartX = maxRight + GRAPH_GAP_X;

  missing.forEach((node, idx) => {
    let candidate = auto[node.id] ?? {
      x: fallbackStartX,
      y: minY + idx * (GRAPH_NODE_HEIGHT + GRAPH_GAP_Y),
    };

    if (placed.some((p) => rectsOverlap(p, candidate))) {
      const col = Math.floor(idx / 5);
      const row = idx % 5;
      candidate = {
        x: fallbackStartX + col * (GRAPH_NODE_WIDTH + GRAPH_GAP_X),
        y: Math.max(GRAPH_PADDING, minY) + row * (GRAPH_NODE_HEIGHT + GRAPH_GAP_Y),
      };
      while (placed.some((p) => rectsOverlap(p, candidate))) {
        candidate = {
          x: candidate.x,
          y: candidate.y + GRAPH_NODE_HEIGHT + GRAPH_GAP_Y,
        };
      }
    }

    result[node.id] = candidate;
    placed.push(candidate);
    if (candidate.x + GRAPH_NODE_WIDTH > maxRight) {
      maxRight = candidate.x + GRAPH_NODE_WIDTH;
    }
  });

  return result;
}

/**
 * Client-side DFS check matching the Rust backend cycle guard.
 * Returns true if adding `sourceId -> targetId` ("blocks") would form a cycle.
 */
export function wouldCreateBlocksCycle(
  edges: GraphEdge[],
  sourceId: string,
  targetId: string,
): boolean {
  if (sourceId === targetId) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== 'blocks') continue;
    const list = adj.get(e.sourceId) ?? [];
    list.push(e.targetId);
    adj.set(e.sourceId, list);
  }

  const visited = new Set<string>();
  const stack: string[] = [targetId];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node === sourceId) return true;
    if (visited.has(node)) continue;
    visited.add(node);
    for (const next of adj.get(node) ?? []) {
      if (!visited.has(next)) {
        stack.push(next);
      }
    }
  }
  return false;
}
