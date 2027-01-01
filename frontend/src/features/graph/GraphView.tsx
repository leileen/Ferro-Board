import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Frame,
  Grid,
  Hand,
  Image as ImageIcon,
  LayoutTemplate,
  Link2,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  StickyNote,
  Trash2,
  Undo2,
  Unlink,
} from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  CanvasEdge,
  CanvasItem,
  CriticalPathResult,
  GraphEdge,
  GraphNode,
  NodePosition,
  Priority,
  Project,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  computeAutoLayout,
  ensureNodePositions,
  GRAPH_NODE_HEIGHT,
  GRAPH_NODE_WIDTH,
  wouldCreateBlocksCycle,
} from './graphLayout';
import { WhiteboardItemCard } from './WhiteboardItemCard';
import {
  applyFrameDragCommit,
  findItemsInsideFrame,
  FRAME_PALETTE,
  isRectInViewport,
  snapToGrid,
  type WhiteboardUndoSnapshot,
} from './whiteboardUtils';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.0;

const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

const STATUS_DOT: Record<string, string> = {
  backlog: '#8d92ac',
  todo: '#6366f1',
  doing: '#0ea5e9',
  done: '#10b981',
};

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(60, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

interface GraphNodeCardProps {
  node: GraphNode;
  pos: NodePosition;
  isCritical: boolean;
  dimmed: boolean;
  isGlass: boolean;
  criticalStroke: string;
  snapState: 'none' | 'valid' | 'cycle';
  registerNodeRef: (nodeId: string, el: HTMLDivElement | null) => void;
  onPointerDown: (event: React.PointerEvent, nodeId: string) => void;
  onOpen: (nodeId: string) => void;
  onStartConnect: (event: React.PointerEvent, nodeId: string) => void;
}

const GraphNodeCard = memo(function GraphNodeCard({
  node,
  pos,
  isCritical,
  dimmed,
  isGlass,
  criticalStroke,
  snapState,
  registerNodeRef,
  onPointerDown,
  onOpen,
  onStartConnect,
}: GraphNodeCardProps) {
  const t = useT();
  const portColor =
    snapState === 'cycle'
      ? '#e5484d'
      : snapState === 'valid'
        ? 'var(--fb-primary)'
        : isCritical
          ? criticalStroke
          : 'var(--fb-outline)';
  return (
    <div
      ref={(el) => registerNodeRef(node.id, el)}
      data-graph-node="true"
      data-graph-node-id={node.id}
      role="button"
      tabIndex={0}
      aria-label={`${node.key}: ${node.title}`}
      onPointerDown={(e) => onPointerDown(e, node.id)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen(node.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(node.id);
        }
      }}
      className="fb-card fb-graph-node group absolute flex flex-col justify-between p-3 text-left transition-opacity"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        width: `${GRAPH_NODE_WIDTH}px`,
        height: `${GRAPH_NODE_HEIGHT}px`,
        cursor: 'move',
        opacity: dimmed ? 0.52 : 1,
        borderColor:
          snapState === 'cycle'
            ? '#e5484d'
            : snapState === 'valid'
              ? 'var(--fb-primary)'
              : isCritical
                ? criticalStroke
                : node.isBlocked
                  ? '#f59e0b'
                  : 'var(--fb-card-border)',
        borderWidth: isCritical || snapState !== 'none' ? '2px' : '1px',
        boxShadow: isCritical
          ? isGlass
            ? `0 0 0 2px ${criticalStroke}55, 0 8px 24px ${criticalStroke}28`
            : `0 0 0 3px ${criticalStroke}30, var(--fb-shadow-elevated)`
          : 'var(--fb-shadow-card)',
      }}
    >
      {/* Input port (left) */}
      <span
        aria-hidden="true"
        className="absolute -left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 transition-transform"
        style={{
          background:
            snapState === 'cycle'
              ? '#e5484d'
              : snapState === 'valid'
                ? 'var(--fb-primary)'
                : 'var(--fb-surface-container-lowest)',
          borderColor: portColor,
          transform: snapState !== 'none' ? 'translateY(-50%) scale(1.35)' : 'translateY(-50%)',
        }}
      />

      {/* Top metadata row */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ background: PRIORITY_COLOR[node.priority] }}
          />
          <span
            className="tabular-nums text-[10px] font-semibold"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {node.key}
          </span>
        </span>
        <div className="flex items-center gap-1">
          {isCritical ? (
            <Badge
              variant="danger"
              className="px-1.5 py-0 text-[9px] font-semibold"
            >
              <Flame size={9} />
              CP
            </Badge>
          ) : node.isBlocked ? (
            <Badge variant="warning" className="px-1.5 py-0 text-[9px]">
              {t('board.blocked')}
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Title */}
      <div
        className="line-clamp-2 text-xs font-semibold leading-snug"
        style={{
          color: 'var(--fb-on-surface)',
          textDecoration: node.status === 'done' ? 'line-through' : 'none',
        }}
      >
        {node.title}
      </div>

      {/* Footer status row */}
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span
          className="flex items-center gap-1 font-medium"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: STATUS_DOT[node.status] ?? '#8d92ac' }}
          />
          {t(`status.${node.status}` as const)}
        </span>
        {node.dueDate ? (
          <span
            className="tabular-nums"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {node.dueDate.slice(0, 10)}
          </span>
        ) : null}
      </div>

      {/* Output port (right) — drag to connect "Blocks" */}
      <button
        type="button"
        data-graph-port="true"
        onPointerDown={(e) => onStartConnect(e, node.id)}
        aria-label={t('graph.dragToBlock', { key: node.key })}
        title={t('graph.dragToBlock', { key: node.key })}
        className="absolute -right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border-2 transition-transform hover:scale-125"
        style={{
          background: isCritical ? criticalStroke : 'var(--fb-primary)',
          borderColor: 'var(--fb-surface-container-lowest)',
        }}
      />
    </div>
  );
});

interface GraphViewProps {
  project: Project;
}

export function GraphView({ project }: GraphViewProps) {
  const t = useT();
  const { designSystem, resolvedTheme } = useTheme();
  const isGlass = designSystem === 'liquid-glass';
  const isDark = resolvedTheme === 'dark';

  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const pushToast = useToastStore((s) => s.pushToast);
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const tasksVersion = useWorkspaceStore((s) => s.tasks);
  const cycles = useWorkspaceStore((s) => s.cycles);

  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [positions, setPositions] = useState<Record<string, NodePosition>>({});
  const [wbItems, setWbItems] = useState<CanvasItem[]>([]);
  const [wbEdges, setWbEdges] = useState<CanvasEdge[]>([]);
  const [toolMode, setToolMode] = useState<'select' | 'pan' | 'connect'>('select');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [miniMapOpen, setMiniMapOpen] = useState(true);
  const [selectedWbItemId, setSelectedWbItemId] = useState<string | null>(null);
  const [wbUndoStack, setWbUndoStack] = useState<WhiteboardUndoSnapshot[]>([]);
  const [wbRedoStack, setWbRedoStack] = useState<WhiteboardUndoSnapshot[]>([]);
  const [freeConnect, setFreeConnect] = useState<{ sourceId: string; cursorX: number; cursorY: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 1200, height: 700 });
  const [scopeCycleId, setScopeCycleId] = useState<string>('auto');
  const [showAllNodes, setShowAllNodes] = useState(false);
  const [loading, setLoading] = useState(true);
  const [highlightCritical, setHighlightCritical] = useState(false);
  const [criticalPath, setCriticalPath] = useState<CriticalPathResult>({
    nodeIds: [],
    edgeIds: [],
    length: 0,
  });

  const [viewport, setViewport] = useState({ x: 32, y: 32, zoom: 1 });
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [docHidden, setDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  );
  const [connecting, setConnecting] = useState<{
    sourceId: string;
    cursorX: number;
    cursorY: number;
    snapTargetId: string | null;
    wouldCycle: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const nodeElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const wbElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const edgePathRefs = useRef<Map<string, SVGPathElement[]>>(new Map());
  const livePositionsRef = useRef<Record<string, NodePosition>>({});
  const liveWbItemsRef = useRef<CanvasItem[]>([]);
  const wbDragRef = useRef<{
    pointerId: number;
    itemId: string;
    isFrame: boolean;
    startX: number;
    startY: number;
    origItems: Map<string, { x: number; y: number }>;
    origTasks: Map<string, { x: number; y: number }>;
    childItemIds: string[];
    childTaskIds: string[];
    lastDx: number;
    lastDy: number;
  } | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const nodeDragRef = useRef<{
    pointerId: number;
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const pendingViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const pendingNodePosRef = useRef<{ nodeId: string; x: number; y: number } | null>(null);
  const pendingConnectRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    livePositionsRef.current = positions;
  }, [positions]);

  useEffect(() => {
    liveWbItemsRef.current = wbItems;
  }, [wbItems]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setCanvasSize({ width: el.clientWidth || 1200, height: el.clientHeight || 700 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const registerWbElRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) wbElRefs.current.set(id, el);
    else wbElRefs.current.delete(id);
  }, []);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const registerNodeRef = useCallback((nodeId: string, el: HTMLDivElement | null) => {
    if (el) nodeElRefs.current.set(nodeId, el);
    else nodeElRefs.current.delete(nodeId);
  }, []);

  const registerEdgePathRef = useCallback(
    (edgeId: string, slot: number, el: SVGPathElement | null) => {
      const list = edgePathRefs.current.get(edgeId) ?? [];
      if (el) list[slot] = el;
      edgePathRefs.current.set(edgeId, list);
    },
    [],
  );

  const MAGNET_RADIUS = 28;

  const scheduleSaveLayout = useCallback(
    (nextPositions: Record<string, NodePosition>) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void api.saveGraphLayout(project.id, nextPositions).catch(() => {
          // non-fatal
        });
      }, 400);
    },
    [project.id],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (moveRafRef.current !== null) {
        window.cancelAnimationFrame(moveRafRef.current);
      }
    };
  }, []);

  const loadGraph = useCallback(async () => {
    try {
      const [data, wbData] = await Promise.all([
        api.getProjectGraph(project.id),
        api.getWhiteboardData(project.id),
      ]);
      setNodes(data.nodes);
      setEdges(data.edges);
      setWbItems(wbData.items);
      setWbEdges(wbData.edges);
      const ensured = ensureNodePositions(data.nodes, data.edges);
      setPositions(ensured);
      const cp = await api.computeCriticalPath(project.id);
      setCriticalPath(cp);
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [project.id, pushToast]);

  useEffect(() => {
    setLoading(true);
    void loadGraph();
  }, [loadGraph, externalSyncCount, tasksVersion.length]);

  const visibleNodes = useMemo(() => {
    let filtered = nodes;
    if (scopeCycleId !== 'all' && scopeCycleId !== 'auto') {
      const idsInCycle = new Set(
        tasksVersion.filter((item) => item.cycle_id === scopeCycleId).map((item) => item.id),
      );
      filtered = nodes.filter((n) => idsInCycle.has(n.id));
    }
    if (!showAllNodes && scopeCycleId !== 'all' && filtered.length > 100) {
      return filtered.slice(0, 80);
    }
    return filtered;
  }, [nodes, scopeCycleId, tasksVersion, showAllNodes]);

  const visibleNodeIdSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes],
  );

  const visibleEdges = useMemo(
    () =>
      edges.filter(
        (e) => visibleNodeIdSet.has(e.sourceId) && visibleNodeIdSet.has(e.targetId),
      ),
    [edges, visibleNodeIdSet],
  );

  const isGraphCapped = visibleNodes.length < nodes.length && scopeCycleId === 'auto' && !showAllNodes;

  const criticalNodeSet = useMemo(
    () => new Set(highlightCritical ? criticalPath.nodeIds : []),
    [highlightCritical, criticalPath.nodeIds],
  );
  const criticalEdgeSet = useMemo(
    () => new Set(highlightCritical ? criticalPath.edgeIds : []),
    [highlightCritical, criticalPath.edgeIds],
  );

  const fitToView = useCallback(
    (targetPositions = positions) => {
      const container = containerRef.current;
      const list = Object.values(targetPositions);
      if (!container || list.length === 0) {
        setViewport({ x: 32, y: 32, zoom: 1 });
        return;
      }
      const rect = container.getBoundingClientRect();
      const minX = Math.min(...list.map((p) => p.x));
      const minY = Math.min(...list.map((p) => p.y));
      const maxX = Math.max(...list.map((p) => p.x + GRAPH_NODE_WIDTH));
      const maxY = Math.max(...list.map((p) => p.y + GRAPH_NODE_HEIGHT));
      const contentW = Math.max(1, maxX - minX);
      const contentH = Math.max(1, maxY - minY);
      const pad = 64;
      const zoom = clampZoom(
        Math.min(
          (rect.width - pad * 2) / contentW,
          (rect.height - pad * 2) / contentH,
          1.15,
        ),
      );
      const x = (rect.width - contentW * zoom) / 2 - minX * zoom;
      const y = (rect.height - contentH * zoom) / 2 - minY * zoom;
      setViewport({ x, y, zoom });
    },
    [positions],
  );

  const handleAutoLayout = useCallback(() => {
    const next = computeAutoLayout(nodes, edges);
    setPositions(next);
    scheduleSaveLayout(next);
    requestAnimationFrame(() => fitToView(next));
  }, [nodes, edges, scheduleSaveLayout, fitToView]);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      };
    },
    [viewport],
  );

  const handleWheel = (event: React.WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = clampZoom(viewport.zoom * factor);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) {
      setViewport((prev) => ({ ...prev, zoom: nextZoom }));
      return;
    }
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const ratio = nextZoom / viewport.zoom;
    setViewport({
      zoom: nextZoom,
      x: mx - (mx - viewport.x) * ratio,
      y: my - (my - viewport.y) * ratio,
    });
  };

  const handleWbItemPointerDown = useCallback(
    (event: React.PointerEvent, item: CanvasItem) => {
      if (event.button !== 0 || toolMode === 'pan') return;
      if ((event.target as HTMLElement).closest('button, input, textarea')) return;
      event.stopPropagation();
      setSelectedWbItemId(item.id);
      setSelectedEdgeId(null);

      const isFrame = item.kind === 'frame';
      const origItems = new Map<string, { x: number; y: number }>();
      const origTasks = new Map<string, { x: number; y: number }>();
      let childItemIds: string[] = [];
      let childTaskIds: string[] = [];

      origItems.set(item.id, { x: item.x, y: item.y });
      if (isFrame) {
        const inside = findItemsInsideFrame(item, liveWbItemsRef.current, livePositionsRef.current);
        childItemIds = inside.childItemIds;
        childTaskIds = inside.childTaskIds;
        for (const cid of childItemIds) {
          const ci = liveWbItemsRef.current.find((x) => x.id === cid);
          if (ci) origItems.set(cid, { x: ci.x, y: ci.y });
        }
        for (const tid of childTaskIds) {
          const tp = livePositionsRef.current[tid];
          if (tp) origTasks.set(tid, { x: tp.x, y: tp.y });
        }
      }

      wbDragRef.current = {
        pointerId: event.pointerId,
        itemId: item.id,
        isFrame,
        startX: event.clientX,
        startY: event.clientY,
        origItems,
        origTasks,
        childItemIds,
        childTaskIds,
        lastDx: 0,
        lastDy: 0,
      };
      containerRef.current?.setPointerCapture(event.pointerId);
    },
    [toolMode],
  );

  const handleStartFreeConnect = useCallback(
    (event: React.PointerEvent, sourceId: string) => {
      event.stopPropagation();
      event.preventDefault();
      const item = liveWbItemsRef.current.find((x) => x.id === sourceId);
      const pos = item
        ? { x: item.x + item.width, y: item.y + item.height / 2 }
        : { x: 0, y: 0 };
      setFreeConnect({ sourceId, cursorX: pos.x, cursorY: pos.y });
      containerRef.current?.setPointerCapture(event.pointerId);
    },
    [],
  );

  const handleCreateWbItem = useCallback(
    async (kind: 'frame' | 'sticky') => {
      const rect = containerRef.current?.getBoundingClientRect();
      const cx = rect ? (-viewport.x + rect.width / 2) / viewport.zoom : 200;
      const cy = rect ? (-viewport.y + rect.height / 2) / viewport.zoom : 160;
      const id = `wb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const item: CanvasItem =
        kind === 'frame'
          ? {
              id,
              projectId: project.id,
              kind: 'frame',
              x: snapToGrid(cx - 220, snapEnabled),
              y: snapToGrid(cy - 160, snapEnabled),
              width: 440,
              height: 320,
              zIndex: 1,
              title: 'Group Frame',
              content: '',
              color: FRAME_PALETTE[wbItems.length % FRAME_PALETTE.length],
              storageKey: null,
              parentFrameId: null,
              updatedAt: Date.now(),
            }
          : {
              id,
              projectId: project.id,
              kind: 'sticky',
              x: snapToGrid(cx - 95, snapEnabled),
              y: snapToGrid(cy - 70, snapEnabled),
              width: 190,
              height: 140,
              zIndex: 4,
              title: '',
              content: '',
              color: 'yellow',
              storageKey: null,
              parentFrameId: null,
              updatedAt: Date.now(),
            };
      try {
        const saved = await api.upsertCanvasItem(item);
        setWbItems((prev) => [...prev, saved]);
        setSelectedWbItemId(saved.id);
      } catch (err) {
        pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    },
    [viewport, project.id, snapEnabled, wbItems.length, pushToast],
  );

  const handleUpdateWbItem = useCallback(
    (next: CanvasItem) => {
      setWbItems((prev) => prev.map((i) => (i.id === next.id ? next : i)));
      void api.upsertCanvasItem(next).catch(() => {});
    },
    [],
  );

  const handleDeleteWbItem = useCallback(
    (id: string) => {
      setWbItems((prev) => prev.filter((i) => i.id !== id));
      setWbEdges((prev) => prev.filter((e) => e.sourceId !== id && e.targetId !== id));
      setSelectedWbItemId((prev) => (prev === id ? null : prev));
      void api.deleteCanvasItems(project.id, [id]).catch(() => {});
    },
    [project.id],
  );

  const handlePasteImageFile = useCallback(
    async (file: File) => {
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const res = await api.pasteWhiteboardImage(Array.from(buf), file.name || 'diagram.png');
        const rect = containerRef.current?.getBoundingClientRect();
        const cx = rect ? (-viewport.x + rect.width / 2) / viewport.zoom : 240;
        const cy = rect ? (-viewport.y + rect.height / 2) / viewport.zoom : 180;
        const w = Math.min(420, Math.max(220, res.width || 280));
        const h = Math.min(340, Math.max(160, Math.round((w * (res.height || 180)) / Math.max(1, res.width || 280))));
        const item: CanvasItem = {
          id: `wb-img-${Date.now().toString(36)}`,
          projectId: project.id,
          kind: 'image',
          x: snapToGrid(cx - w / 2, snapEnabled),
          y: snapToGrid(cy - h / 2, snapEnabled),
          width: w,
          height: h,
          zIndex: 3,
          title: res.filename,
          content: '',
          color: '',
          storageKey: res.storageKey,
          parentFrameId: null,
          updatedAt: Date.now(),
        };
        const saved = await api.upsertCanvasItem(item);
        setWbItems((prev) => [...prev, saved]);
        setSelectedWbItemId(saved.id);
      } catch (err) {
        pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    },
    [viewport, project.id, snapEnabled, pushToast],
  );

  // Clipboard Ctrl+V image paste on Whiteboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handlePasteImageFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handlePasteImageFile]);

  const handleWbUndo = useCallback(async () => {
    const prev = wbUndoStack[wbUndoStack.length - 1];
    if (!prev) return;
    setWbUndoStack((s) => s.slice(0, -1));
    setWbRedoStack((s) => [
      ...s,
      { items: liveWbItemsRef.current.map((i) => ({ ...i })), taskPositions: { ...livePositionsRef.current } },
    ]);
    setWbItems(prev.items);
    setPositions(prev.taskPositions);
    await api.commitWhiteboardMove(project.id, prev.items, prev.taskPositions).catch(() => {});
  }, [wbUndoStack, project.id]);

  const handleWbRedo = useCallback(async () => {
    const next = wbRedoStack[wbRedoStack.length - 1];
    if (!next) return;
    setWbRedoStack((s) => s.slice(0, -1));
    setWbUndoStack((s) => [
      ...s,
      { items: liveWbItemsRef.current.map((i) => ({ ...i })), taskPositions: { ...livePositionsRef.current } },
    ]);
    setWbItems(next.items);
    setPositions(next.taskPositions);
    await api.commitWhiteboardMove(project.id, next.items, next.taskPositions).catch(() => {});
  }, [wbRedoStack, project.id]);

  const handleCanvasPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-graph-node="true"], [data-wb-item], [data-graph-edge="true"], button')) {
      return;
    }
    setSelectedEdgeId(null);
    setSelectedWbItemId(null);
    panDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: viewport.x,
      origY: viewport.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const flushPendingMoves = useCallback(() => {
    moveRafRef.current = null;
    if (pendingConnectRef.current) {
      const c = pendingConnectRef.current;
      pendingConnectRef.current = null;
      setConnecting((prev) => {
        if (!prev) return null;
        let snapTargetId: string | null = null;
        let bestDist = MAGNET_RADIUS;
        let endX = c.x;
        let endY = c.y;
        const posMap = livePositionsRef.current;
        for (const n of nodes) {
          if (n.id === prev.sourceId) continue;
          const np = posMap[n.id];
          if (!np) continue;
          const portX = np.x;
          const portY = np.y + GRAPH_NODE_HEIGHT / 2;
          const dist = Math.hypot(c.x - portX, c.y - portY);
          if (dist <= bestDist) {
            bestDist = dist;
            snapTargetId = n.id;
            endX = portX;
            endY = portY;
          }
        }
        const wouldCycle = snapTargetId
          ? wouldCreateBlocksCycle(edges, prev.sourceId, snapTargetId)
          : false;
        return {
          ...prev,
          cursorX: endX,
          cursorY: endY,
          snapTargetId,
          wouldCycle,
        };
      });
    }
    if (pendingNodePosRef.current) {
      // Zero React setState during drag: mutate node transform & incident SVG paths via refs
      const n = pendingNodePosRef.current;
      pendingNodePosRef.current = null;
      livePositionsRef.current = {
        ...livePositionsRef.current,
        [n.nodeId]: { x: n.x, y: n.y },
      };
      const nodeEl = nodeElRefs.current.get(n.nodeId);
      if (nodeEl) {
        nodeEl.style.transform = `translate3d(${n.x}px, ${n.y}px, 0)`;
      }
      for (const edge of edges) {
        if (edge.sourceId !== n.nodeId && edge.targetId !== n.nodeId) continue;
        const src = livePositionsRef.current[edge.sourceId];
        const dst = livePositionsRef.current[edge.targetId];
        if (!src || !dst) continue;
        const d = bezierPath(
          src.x + GRAPH_NODE_WIDTH,
          src.y + GRAPH_NODE_HEIGHT / 2,
          dst.x,
          dst.y + GRAPH_NODE_HEIGHT / 2,
        );
        const paths = edgePathRefs.current.get(edge.id);
        if (paths) {
          for (const p of paths) {
            if (p) p.setAttribute('d', d);
          }
        }
      }
    }
    if (pendingViewportRef.current) {
      const v = pendingViewportRef.current;
      pendingViewportRef.current = null;
      setViewport(v);
    }
  }, [edges, nodes]);

  const handleCanvasPointerMove = (event: React.PointerEvent) => {
    if (freeConnect) {
      const pt = toCanvasCoords(event.clientX, event.clientY);
      setFreeConnect((prev) => (prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null));
      return;
    }
    if (wbDragRef.current && wbDragRef.current.pointerId === event.pointerId) {
      // ZERO Zustand/React/SQLite writes during Group Frame / Sticky drag — pure GPU translate3d!
      const drag = wbDragRef.current;
      const rawDx = (event.clientX - drag.startX) / viewport.zoom;
      const rawDy = (event.clientY - drag.startY) / viewport.zoom;
      const dx = snapEnabled ? snapToGrid(rawDx, true) : Math.round(rawDx);
      const dy = snapEnabled ? snapToGrid(rawDy, true) : Math.round(rawDy);
      drag.lastDx = dx;
      drag.lastDy = dy;

      for (const [id, orig] of drag.origItems) {
        const el = wbElRefs.current.get(id);
        if (el) el.style.transform = `translate3d(${orig.x + dx}px, ${orig.y + dy}px, 0)`;
      }
      if (drag.isFrame) {
        for (const [tid, orig] of drag.origTasks) {
          const el = nodeElRefs.current.get(tid);
          if (el) el.style.transform = `translate3d(${orig.x + dx}px, ${orig.y + dy}px, 0)`;
        }
      }
      return;
    }
    if (connecting) {
      pendingConnectRef.current = toCanvasCoords(event.clientX, event.clientY);
      if (moveRafRef.current === null) {
        moveRafRef.current = window.requestAnimationFrame(flushPendingMoves);
      }
      return;
    }
    if (nodeDragRef.current && nodeDragRef.current.pointerId === event.pointerId) {
      const drag = nodeDragRef.current;
      const dx = (event.clientX - drag.startX) / viewport.zoom;
      const dy = (event.clientY - drag.startY) / viewport.zoom;
      pendingNodePosRef.current = {
        nodeId: drag.nodeId,
        x: Math.round(drag.origX + dx),
        y: Math.round(drag.origY + dy),
      };
      if (moveRafRef.current === null) {
        moveRafRef.current = window.requestAnimationFrame(flushPendingMoves);
      }
      return;
    }
    if (panDragRef.current && panDragRef.current.pointerId === event.pointerId) {
      const pan = panDragRef.current;
      pendingViewportRef.current = {
        zoom: viewport.zoom,
        x: pan.origX + (event.clientX - pan.startX),
        y: pan.origY + (event.clientY - pan.startY),
      };
      if (moveRafRef.current === null) {
        moveRafRef.current = window.requestAnimationFrame(flushPendingMoves);
      }
    }
  };

  const handleCanvasPointerUp = (event: React.PointerEvent) => {
    if (freeConnect) {
      const el = document.elementFromPoint(event.clientX, event.clientY);
      const targetNode = el?.closest('[data-graph-node-id]') as HTMLElement | null;
      const targetWb = el?.closest('[data-wb-item-id]') as HTMLElement | null;
      const targetId =
        targetNode?.getAttribute('data-graph-node-id') ??
        targetWb?.getAttribute('data-wb-item-id');
      const sourceId = freeConnect.sourceId;
      setFreeConnect(null);
      if (targetId && targetId !== sourceId) {
        const edge: CanvasEdge = {
          id: `ce-${Date.now().toString(36)}`,
          projectId: project.id,
          sourceId,
          targetId,
          label: '',
          color: '#6366f1',
          updatedAt: Date.now(),
        };
        setWbEdges((prev) => [...prev, edge]);
        void api.upsertCanvasEdge(edge).catch(() => {});
      }
      return;
    }
    if (wbDragRef.current && wbDragRef.current.pointerId === event.pointerId) {
      const drag = wbDragRef.current;
      wbDragRef.current = null;
      if (drag.lastDx !== 0 || drag.lastDy !== 0) {
        const committed = applyFrameDragCommit(
          drag.itemId,
          drag.childItemIds,
          drag.childTaskIds,
          drag.lastDx,
          drag.lastDy,
          liveWbItemsRef.current,
          livePositionsRef.current,
        );
        // 1 single atomic Undo step + 1 single SQLite transaction commit on pointerup!
        setWbUndoStack((s) => [...s.slice(-24), committed.undo]);
        setWbRedoStack([]);
        setWbItems(committed.nextItems);
        setPositions(committed.nextTaskPositions);
        liveWbItemsRef.current = committed.nextItems;
        livePositionsRef.current = committed.nextTaskPositions;
        const movedIds = new Set([drag.itemId, ...drag.childItemIds]);
        const movedItems = committed.nextItems.filter((i) => movedIds.has(i.id));
        void api
          .commitWhiteboardMove(
            project.id,
            movedItems,
            drag.isFrame && drag.childTaskIds.length > 0 ? committed.nextTaskPositions : {},
          )
          .catch(() => {});
      }
      return;
    }
    if (connecting) {
      const snappedId = connecting.snapTargetId;
      const el = document.elementFromPoint(event.clientX, event.clientY);
      const targetNodeEl = el?.closest('[data-graph-node-id]') as HTMLElement | null;
      const targetId = snappedId ?? targetNodeEl?.getAttribute('data-graph-node-id');
      const sourceId = connecting.sourceId;
      setConnecting(null);
      if (targetId && targetId !== sourceId) {
        if (wouldCreateBlocksCycle(edges, sourceId, targetId)) {
          pushToast({
            tone: 'error',
            message: t('graph.cycleError'),
          });
          return;
        }
        void api
          .addTaskLink(sourceId, targetId, 'blocks')
          .then(async () => {
            pushToast({ tone: 'success', message: t('graph.linkCreated') });
            await loadGraph();
          })
          .catch((err) => {
            pushToast({
              tone: 'error',
              message: err instanceof Error ? err.message : t('graph.cycleError'),
            });
          });
      }
      return;
    }
    if (nodeDragRef.current && nodeDragRef.current.pointerId === event.pointerId) {
      nodeDragRef.current = null;
      const committed = { ...livePositionsRef.current };
      setPositions(committed);
      scheduleSaveLayout(committed);
    }
    if (panDragRef.current && panDragRef.current.pointerId === event.pointerId) {
      panDragRef.current = null;
    }
  };

  const handleNodePointerDown = useCallback((event: React.PointerEvent, nodeId: string) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-graph-port="true"]')) return;
    event.stopPropagation();
    setSelectedEdgeId(null);
    const pos = positions[nodeId] ?? { x: 48, y: 48 };
    nodeDragRef.current = {
      pointerId: event.pointerId,
      nodeId,
      startX: event.clientX,
      startY: event.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    containerRef.current?.setPointerCapture(event.pointerId);
  }, [positions]);

  const handleOpenNode = useCallback((nodeId: string) => {
    openOverlay({ kind: 'task-sheet', taskId: nodeId });
  }, [openOverlay]);

  const handleStartConnect = useCallback((event: React.PointerEvent, sourceId: string) => {
    event.stopPropagation();
    event.preventDefault();
    const pos = positions[sourceId] ?? { x: 0, y: 0 };
    setConnecting({
      sourceId,
      cursorX: pos.x + GRAPH_NODE_WIDTH,
      cursorY: pos.y + GRAPH_NODE_HEIGHT / 2,
      snapTargetId: null,
      wouldCycle: false,
    });
    containerRef.current?.setPointerCapture(event.pointerId);
  }, [positions]);

  const handleDeleteSelectedEdge = async () => {
    if (!selectedEdgeId) return;
    try {
      await api.removeTaskLink(selectedEdgeId);
      setSelectedEdgeId(null);
      pushToast({ tone: 'success', message: t('graph.linkRemoved') });
      await loadGraph();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleToggleCritical = () => {
    setHighlightCritical((prev) => {
      const next = !prev;
      if (next) {
        void api.computeCriticalPath(project.id).then(setCriticalPath);
      }
      return next;
    });
  };

  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  const canvasBounds = useMemo(() => {
    const list = Object.values(positions);
    const maxX = list.length ? Math.max(...list.map((p) => p.x)) + GRAPH_NODE_WIDTH + 400 : 1600;
    const maxY = list.length ? Math.max(...list.map((p) => p.y)) + GRAPH_NODE_HEIGHT + 400 : 1000;
    return { width: Math.max(1800, maxX), height: Math.max(1200, maxY) };
  }, [positions]);

  const criticalStroke = isGlass ? '#fb7185' : '#e11d48';
  const defaultEdgeStroke = isDark ? 'rgba(203, 213, 225, 0.45)' : 'rgba(71, 85, 105, 0.42)';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <h1
            className="fb-page-title m-0"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('graph.title')}
          </h1>
          <p
            className="m-0 mt-0.5 text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('graph.subtitle', {
              nodes: nodes.length,
              edges: edges.length,
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Zoom capsule */}
          <div className="fb-toolbar-group inline-flex items-center gap-0.5 p-0.5">
            <Tooltip content={t('graph.zoomOut')}>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={t('graph.zoomOut')}
                onClick={() =>
                  setViewport((prev) => ({
                    ...prev,
                    zoom: clampZoom(prev.zoom * 0.85),
                  }))
                }
              >
                <Minus size={14} />
              </Button>
            </Tooltip>
            <span
              className="tabular-nums min-w-[3.25rem] text-center text-[11px] font-semibold"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {Math.round(viewport.zoom * 100)}%
            </span>
            <Tooltip content={t('graph.zoomIn')}>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={t('graph.zoomIn')}
                onClick={() =>
                  setViewport((prev) => ({
                    ...prev,
                    zoom: clampZoom(prev.zoom * 1.15),
                  }))
                }
              >
                <Plus size={14} />
              </Button>
            </Tooltip>
          </div>

          {cycles.length > 0 ? (
            <select
              value={scopeCycleId}
              onChange={(e) => {
                setScopeCycleId(e.target.value);
                setShowAllNodes(false);
              }}
              aria-label="Graph cycle scope"
              className="fb-input h-8 px-2.5 text-xs"
            >
              <option value="auto">{t('graph.scopeAuto')}</option>
              <option value="all">{t('graph.scopeAll')}</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            className="h-8"
            onClick={() => fitToView()}
          >
            <Maximize2 size={14} />
            {t('graph.fitView')}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            className="h-8"
            onClick={handleAutoLayout}
          >
            <LayoutTemplate size={14} />
            {t('graph.autoLayout')}
          </Button>

          <Button
            variant={highlightCritical ? 'primary' : 'tonal'}
            size="sm"
            className="h-8"
            aria-pressed={highlightCritical}
            onClick={handleToggleCritical}
          >
            <Flame size={14} />
            {t('graph.criticalPath')}
            {highlightCritical && criticalPath.length > 0 ? (
              <Badge variant="default" className="tabular-nums ml-1 px-1.5 py-0 text-[10px]">
                {criticalPath.length}
              </Badge>
            ) : null}
          </Button>
        </div>
      </div>

      {/* Large-project SVG guard banner */}
      {isGraphCapped ? (
        <div
          className="mx-5 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[var(--fb-radius-input)] px-3 py-2 text-xs"
          style={{
            background: 'var(--fb-warning-container)',
            color: 'var(--fb-on-warning-container)',
          }}
        >
          <span>
            {t('graph.cappedNotice', {
              shown: visibleNodes.length,
              total: nodes.length,
            })}
          </span>
          <Button variant="secondary" size="sm" onClick={() => setShowAllNodes(true)}>
            {t('graph.showAllBtn')}
          </Button>
        </div>
      ) : null}

      {/* Canvas Container */}
      <div
        className="relative mx-5 mb-5 flex min-h-0 flex-1 overflow-hidden"
        data-doc-hidden={docHidden ? 'true' : undefined}
      >
        <div
          ref={containerRef}
          onWheel={handleWheel}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          className="fb-lane relative h-full w-full cursor-grab overflow-hidden select-none active:cursor-grabbing"
          style={{
            backgroundImage: isDark
              ? 'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)'
              : 'radial-gradient(rgba(15,23,42,0.09) 1px, transparent 1px)',
            backgroundSize: `${Math.max(14, 24 * viewport.zoom)}px ${Math.max(14, 24 * viewport.zoom)}px`,
            backgroundPosition: `${viewport.x}px ${viewport.y}px`,
            touchAction: 'none',
          }}
        >
          {loading ? (
            <div
              className="flex h-full items-center justify-center text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('common.loading')}
            </div>
          ) : nodes.length === 0 ? (
            <div
              className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              <Link2 size={28} style={{ opacity: 0.45 }} />
              <p className="m-0 text-sm font-medium">{t('graph.emptyTitle')}</p>
              <p className="m-0 text-xs">{t('graph.emptyHint')}</p>
            </div>
          ) : (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${canvasBounds.width}px`,
                height: `${canvasBounds.height}px`,
                transformOrigin: '0 0',
                transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
                willChange: 'transform',
              }}
            >
              {/* SVG Edges Layer */}
              <svg
                width={canvasBounds.width}
                height={canvasBounds.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                <defs>
                  <marker
                    id="fb-arrow-default"
                    markerWidth="10"
                    markerHeight="8"
                    refX="9"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M 0 0 L 10 4 L 0 8 z" fill={defaultEdgeStroke} />
                  </marker>
                  <marker
                    id="fb-arrow-critical"
                    markerWidth="10"
                    markerHeight="8"
                    refX="9"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M 0 0 L 10 4 L 0 8 z" fill={criticalStroke} />
                  </marker>
                </defs>

                {visibleEdges.map((edge) => {
                  const src = positions[edge.sourceId];
                  const dst = positions[edge.targetId];
                  if (!src || !dst) return null;
                  const x1 = src.x + GRAPH_NODE_WIDTH;
                  const y1 = src.y + GRAPH_NODE_HEIGHT / 2;
                  const x2 = dst.x;
                  const y2 = dst.y + GRAPH_NODE_HEIGHT / 2;
                  const d = bezierPath(x1, y1, x2, y2);
                  const isCritical = criticalEdgeSet.has(edge.id);
                  const isSelected = selectedEdgeId === edge.id;
                  const isHovered = hoveredEdgeId === edge.id;
                  const isRelates = edge.kind === 'relates';
                  const dimmed = highlightCritical && !isCritical && !isSelected;
                  const shouldFlow = isCritical || isSelected || isHovered;

                  return (
                    <g
                      key={edge.id}
                      data-graph-edge="true"
                      className="pointer-events-auto cursor-pointer"
                      onMouseEnter={() => setHoveredEdgeId(edge.id)}
                      onMouseLeave={() =>
                        setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                      }}
                    >
                      {/* Invisible wider hit area */}
                      <path
                        ref={(el) => registerEdgePathRef(edge.id, 0, el)}
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={16}
                      />
                      {/* GPU-cheap soft halo underlay instead of expensive feGaussianBlur */}
                      {isCritical ? (
                        <path
                          ref={(el) => registerEdgePathRef(edge.id, 2, el)}
                          d={d}
                          fill="none"
                          stroke={criticalStroke}
                          strokeOpacity={isGlass ? 0.28 : 0.2}
                          strokeWidth={8}
                          strokeLinecap="round"
                        />
                      ) : null}
                      <path
                        ref={(el) => registerEdgePathRef(edge.id, 1, el)}
                        d={d}
                        fill="none"
                        className={shouldFlow ? 'fb-edge-flow' : undefined}
                        data-edge-flow={shouldFlow ? 'true' : undefined}
                        stroke={
                          isCritical
                            ? criticalStroke
                            : isSelected || isHovered
                              ? 'var(--fb-primary)'
                              : defaultEdgeStroke
                        }
                        strokeWidth={isCritical ? 3 : isSelected || isHovered ? 3 : 2}
                        strokeDasharray={isRelates ? '6 5' : undefined}
                        opacity={dimmed ? 0.25 : 1}
                        markerEnd={
                          isRelates
                            ? undefined
                            : isCritical
                              ? 'url(#fb-arrow-critical)'
                              : 'url(#fb-arrow-default)'
                        }
                      />
                    </g>
                  );
                })}

                {/* Live connection preview wire */}
                {connecting && positions[connecting.sourceId] ? (
                  <path
                    d={bezierPath(
                      positions[connecting.sourceId].x + GRAPH_NODE_WIDTH,
                      positions[connecting.sourceId].y + GRAPH_NODE_HEIGHT / 2,
                      connecting.cursorX,
                      connecting.cursorY,
                    )}
                    fill="none"
                    stroke={connecting.wouldCycle ? '#e5484d' : 'var(--fb-primary)'}
                    strokeWidth={connecting.wouldCycle ? 3 : 2.5}
                    strokeDasharray="6 4"
                  />
                ) : null}
              </svg>

              {/* Free Edges Layer */}
              <svg
                width={canvasBounds.width}
                height={canvasBounds.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                {wbEdges.map((edge) => {
                  const getCenter = (id: string) => {
                    const wi = wbItems.find((i) => i.id === id);
                    if (wi) return { x: wi.x + wi.width / 2, y: wi.y + wi.height / 2 };
                    const np = positions[id];
                    if (np) return { x: np.x + GRAPH_NODE_WIDTH / 2, y: np.y + GRAPH_NODE_HEIGHT / 2 };
                    return null;
                  };
                  const s = getCenter(edge.sourceId);
                  const d = getCenter(edge.targetId);
                  if (!s || !d) return null;
                  const midX = (s.x + d.x) / 2;
                  const midY = (s.y + d.y) / 2;
                  return (
                    <g
                      key={edge.id}
                      className="pointer-events-auto cursor-pointer"
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        const nextLabel = window.prompt('Edge label:', edge.label);
                        if (nextLabel === null) return;
                        const updated = { ...edge, label: nextLabel.trim() };
                        setWbEdges((prev) => prev.map((x) => (x.id === edge.id ? updated : x)));
                        void api.upsertCanvasEdge(updated).catch(() => {});
                      }}
                    >
                      <path
                        d={bezierPath(s.x, s.y, d.x, d.y)}
                        fill="none"
                        stroke={edge.color || '#6366f1'}
                        strokeWidth={2}
                        strokeDasharray="5 4"
                      />
                      {edge.label ? (
                        <text
                          x={midX}
                          y={midY - 6}
                          textAnchor="middle"
                          fontSize={11}
                          fill={isDark ? '#e2e8f0' : '#1e293b'}
                        >
                          {edge.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
                {freeConnect ? (() => {
                  const src = wbItems.find((i) => i.id === freeConnect.sourceId);
                  if (!src) return null;
                  return (
                    <path
                      d={bezierPath(src.x + src.width, src.y + src.height / 2, freeConnect.cursorX, freeConnect.cursorY)}
                      fill="none"
                      stroke="var(--fb-primary)"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                    />
                  );
                })() : null}
              </svg>

              {/* Whiteboard Items (Frames behind, Stickies & Images in front) */}
              {wbItems
                .filter((item) =>
                  isRectInViewport(
                    { x: item.x, y: item.y, width: item.width, height: item.height },
                    viewport,
                    canvasSize.width,
                    canvasSize.height,
                  ),
                )
                .map((item) => (
                  <WhiteboardItemCard
                    key={item.id}
                    item={item}
                    isDark={isDark}
                    selected={selectedWbItemId === item.id}
                    connectMode={toolMode === 'connect'}
                    registerRef={registerWbElRef}
                    onPointerDown={handleWbItemPointerDown}
                    onSelect={(id) => setSelectedWbItemId(id)}
                    onUpdate={handleUpdateWbItem}
                    onDelete={handleDeleteWbItem}
                    onStartFreeConnect={handleStartFreeConnect}
                  />
                ))}

              {/* Node Cards Layer (Viewport Culled) */}
              {visibleNodes
                .filter((node) => {
                  const pos = positions[node.id] ?? { x: 48, y: 48 };
                  return isRectInViewport(
                    { x: pos.x, y: pos.y, width: GRAPH_NODE_WIDTH, height: GRAPH_NODE_HEIGHT },
                    viewport,
                    canvasSize.width,
                    canvasSize.height,
                  );
                })
                .map((node) => {
                  const pos = positions[node.id] ?? { x: 48, y: 48 };
                  const isCritical = criticalNodeSet.has(node.id);
                  const dimmed = highlightCritical && !isCritical && criticalPath.length > 0;
                  const snapState =
                    connecting?.snapTargetId === node.id
                      ? connecting.wouldCycle
                        ? 'cycle'
                        : 'valid'
                      : 'none';
                  return (
                    <GraphNodeCard
                      key={node.id}
                      node={node}
                      pos={pos}
                      isCritical={isCritical}
                      dimmed={dimmed}
                      isGlass={isGlass}
                      criticalStroke={criticalStroke}
                      snapState={snapState}
                      registerNodeRef={registerNodeRef}
                      onPointerDown={handleNodePointerDown}
                      onOpen={handleOpenNode}
                      onStartConnect={handleStartConnect}
                    />
                  );
                })}
            </div>
          )}

          {/* Selected edge floating bar */}
          {selectedEdge ? (
            <div
              className="fb-card-elevated bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 px-3 py-1.5 text-xs"
              style={{
                position: 'absolute',
                borderRadius: 'var(--fb-radius-pill)',
              }}
            >
              <Unlink size={13} style={{ color: 'var(--fb-on-surface-variant)' }} />
              <span style={{ color: 'var(--fb-on-surface)' }}>
                {selectedEdge.kind === 'blocks'
                  ? t('graph.edgeBlocks')
                  : t('graph.edgeRelates')}
              </span>
              <Button
                variant="destructive"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => void handleDeleteSelectedEdge()}
              >
                <Trash2 size={12} />
                {t('common.delete')}
              </Button>
            </div>
          ) : null}

          {/* Floating Bottom Whiteboard Dock Toolbar */}
          <div
            data-tour-id="whiteboard.dock"
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-2xl px-2 py-1.5 shadow-2xl"
            style={{
              zIndex: 30,
              background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
              border: '1px solid var(--fb-card-border)',
              backdropFilter: 'blur(24px) saturate(160%)',
            }}
          >
            <Tooltip content={t('whiteboard.select')}>
              <Button variant={toolMode === 'select' ? 'primary' : 'ghost'} size="icon" className="h-8 w-8" onClick={() => setToolMode('select')}>
                <MousePointer2 size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('whiteboard.pan')}>
              <Button variant={toolMode === 'pan' ? 'primary' : 'ghost'} size="icon" className="h-8 w-8" onClick={() => setToolMode('pan')}>
                <Hand size={14} />
              </Button>
            </Tooltip>
            <div className="mx-1 h-5 w-px" style={{ background: 'var(--fb-divider-color)' }} />
            <Tooltip content={t('whiteboard.frame')}>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void handleCreateWbItem('frame')}>
                <Frame size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('whiteboard.sticky')}>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void handleCreateWbItem('sticky')}>
                <StickyNote size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('whiteboard.image')}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => pushToast({ tone: 'info', message: 'Press Ctrl+V to paste any image onto the Whiteboard' })}
              >
                <ImageIcon size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('whiteboard.connect')}>
              <Button variant={toolMode === 'connect' ? 'primary' : 'ghost'} size="icon" className="h-8 w-8" onClick={() => setToolMode((m) => (m === 'connect' ? 'select' : 'connect'))}>
                <Link2 size={14} />
              </Button>
            </Tooltip>
            <div className="mx-1 h-5 w-px" style={{ background: 'var(--fb-divider-color)' }} />
            <Tooltip content={t('whiteboard.snap')}>
              <Button variant={snapEnabled ? 'tonal' : 'ghost'} size="icon" className="h-8 w-8" onClick={() => setSnapEnabled((v) => !v)}>
                <Grid size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('common.undo')}>
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={wbUndoStack.length === 0} onClick={() => void handleWbUndo()}>
                <Undo2 size={14} />
              </Button>
            </Tooltip>
            <Tooltip content="Redo">
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={wbRedoStack.length === 0} onClick={() => void handleWbRedo()}>
                <Redo2 size={14} />
              </Button>
            </Tooltip>
            <Tooltip content={t('whiteboard.minimap')}>
              <Button variant={miniMapOpen ? 'tonal' : 'ghost'} size="icon" className="h-8 w-8" onClick={() => setMiniMapOpen((v) => !v)}>
                <MapIcon size={14} />
              </Button>
            </Tooltip>
          </div>

          {/* Collapsible Mini-map */}
          {miniMapOpen ? (
            <div
              className="absolute bottom-3 right-3 h-28 w-44 overflow-hidden rounded-xl border shadow-lg"
              style={{
                zIndex: 25,
                background: isDark ? 'rgba(15,23,42,0.72)' : 'rgba(255,255,255,0.78)',
                borderColor: 'var(--fb-card-border)',
                backdropFilter: 'blur(16px)',
              }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = (e.clientX - rect.left) / rect.width;
                const ny = (e.clientY - rect.top) / rect.height;
                const wx = nx * canvasBounds.width;
                const wy = ny * canvasBounds.height;
                setViewport((prev) => ({
                  ...prev,
                  x: canvasSize.width / 2 - wx * prev.zoom,
                  y: canvasSize.height / 2 - wy * prev.zoom,
                }));
              }}
            >
              <svg width="100%" height="100%" viewBox={`0 0 ${canvasBounds.width} ${canvasBounds.height}`} preserveAspectRatio="xMidYMid meet">
                {wbItems.map((i) => (
                  <rect
                    key={i.id}
                    x={i.x}
                    y={i.y}
                    width={i.width}
                    height={i.height}
                    rx={8}
                    fill={i.kind === 'frame' ? `${i.color || '#6366f1'}30` : i.kind === 'sticky' ? '#facc1580' : '#38bdf880'}
                    stroke={i.kind === 'frame' ? i.color || '#6366f1' : 'none'}
                    strokeWidth={6}
                  />
                ))}
                {visibleNodes.map((n) => {
                  const p = positions[n.id];
                  if (!p) return null;
                  return (
                    <rect key={n.id} x={p.x} y={p.y} width={GRAPH_NODE_WIDTH} height={GRAPH_NODE_HEIGHT} rx={6} fill="#6366f1" opacity={0.85} />
                  );
                })}
                <rect
                  x={-viewport.x / viewport.zoom}
                  y={-viewport.y / viewport.zoom}
                  width={canvasSize.width / viewport.zoom}
                  height={canvasSize.height / viewport.zoom}
                  fill="none"
                  stroke="var(--fb-primary)"
                  strokeWidth={14}
                />
              </svg>
            </div>
          ) : null}

          {/* Subtle hint pill moved above dock so it never collides with bottom toolbar or Companion */}
          {nodes.length > 0 && !selectedEdge ? (
            <div
              className="fb-toolbar-group pointer-events-none absolute top-3 left-3 px-2.5 py-1 text-[10px] opacity-80"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('graph.hint')}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
