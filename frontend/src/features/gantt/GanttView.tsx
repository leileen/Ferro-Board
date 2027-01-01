import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Link2, RotateCcw, ZoomIn } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  CascadeApplyItem,
  CascadePreview,
  GanttEdgeDto,
  Project,
  TaskItem,
  TaskSchedule,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

type ZoomMode = 'week' | 'month' | 'quarter';

const DAY_PX: Record<ZoomMode, number> = {
  week: 44,
  month: 26,
  quarter: 12,
};

const ROW_H = 44;

function parseIsoUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y || 2027, (m || 1) - 1, d || 1);
}

function fmtIsoUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(iso: string, delta: number): string {
  return fmtIsoUtc(parseIsoUtc(iso) + delta * 86_400_000);
}

function diffDays(startIso: string, endIso: string): number {
  return Math.round((parseIsoUtc(endIso) - parseIsoUtc(startIso)) / 86_400_000);
}

interface DragState {
  taskId: string;
  mode: 'move' | 'resize-left' | 'resize-right';
  startClientX: number;
  deltaPx: number;
  origStart: string;
  origDue: string;
}

export const GanttView = memo(function GanttView({
  project,
}: {
  project: Project;
}) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);

  const [zoom, setZoom] = useState<ZoomMode>('month');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [schedules, setSchedules] = useState<Record<string, TaskSchedule>>({});
  const [edges, setEdges] = useState<GanttEdgeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [pendingCascade, setPendingCascade] = useState<{
    rootTask: TaskItem;
    rootNewStart: string;
    rootNewDue: string;
    rootOrigStart: string | null;
    rootOrigDue: string | null;
    preview: CascadePreview;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const leftListRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getProjectGanttData(project.id);
      setTasks(data.tasks);
      const map: Record<string, TaskSchedule> = {};
      for (const s of data.schedules) {
        map[s.taskId] = s;
      }
      setSchedules(map);
      setEdges(data.blocksEdges);
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void loadData();
  }, [loadData, externalSyncCount]);

  const todayIso = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }, []);

  const taskRanges = useMemo(() => {
    const map = new Map<string, { start: string; due: string }>();
    for (const t of tasks) {
      const s = schedules[t.id];
      const due = t.due_date || s?.endDate || todayIso;
      const start = s?.startDate || addDays(due, -2);
      map.set(t.id, { start: start <= due ? start : due, due: due >= start ? due : start });
    }
    return map;
  }, [tasks, schedules, todayIso]);

  const timelineBounds = useMemo(() => {
    let minIso = addDays(todayIso, -7);
    let maxIso = addDays(todayIso, 35);
    for (const r of taskRanges.values()) {
      if (r.start < minIso) minIso = addDays(r.start, -5);
      if (r.due > maxIso) maxIso = addDays(r.due, 10);
    }
    const totalDays = Math.max(42, diffDays(minIso, maxIso) + 1);
    return { minIso, totalDays };
  }, [taskRanges, todayIso]);

  const dayPx = DAY_PX[zoom];
  const timelineW = timelineBounds.totalDays * dayPx;
  const todayOffsetPx = diffDays(timelineBounds.minIso, todayIso) * dayPx;

  const commitBarChange = useCallback(
    async (taskId: string, origStart: string, origDue: string, deltaDays: number, mode: DragState['mode']) => {
      if (deltaDays === 0) return;
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;

      let nextStart = origStart;
      let nextDue = origDue;
      if (mode === 'move') {
        nextStart = addDays(origStart, deltaDays);
        nextDue = addDays(origDue, deltaDays);
      } else if (mode === 'resize-left') {
        nextStart = addDays(origStart, deltaDays);
        if (nextStart > nextDue) nextStart = nextDue;
      } else {
        nextDue = addDays(origDue, deltaDays);
        if (nextDue < nextStart) nextDue = nextStart;
      }

      const prevSched = schedules[taskId];
      const preview = await api.previewGanttCascade(project.id, taskId, nextDue, skipWeekends);
      if (preview.cycleDetected || preview.shifts.length > 0) {
        setPendingCascade({
          rootTask: task,
          rootNewStart: nextStart,
          rootNewDue: nextDue,
          rootOrigStart: prevSched?.startDate ?? origStart,
          rootOrigDue: task.due_date ?? origDue,
          preview,
        });
        return;
      }

      const batch: CascadeApplyItem[] = [{ taskId, startDate: nextStart, dueDate: nextDue }];
      await api.applyGanttCascade(batch);
      useUndoStore.getState().push({
        label: isVi ? `Dời lịch ${project.key}-${task.number}` : `Reschedule ${project.key}-${task.number}`,
        operations: [
          {
            kind: 'gantt-cascade',
            shifts: [
              {
                taskId,
                beforeStart: prevSched?.startDate ?? origStart,
                beforeDue: task.due_date ?? origDue,
                afterStart: nextStart,
                afterDue: nextDue,
              },
            ],
          },
        ],
      });
      await Promise.all([loadData(), refreshActiveProject()]);
    },
    [tasks, schedules, project.id, project.key, skipWeekends, loadData, refreshActiveProject, isVi],
  );

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      setDrag((prev) => (prev ? { ...prev, deltaPx: e.clientX - prev.startClientX } : null));
    };
    const onUp = () => {
      const finished = drag;
      setDrag(null);
      const deltaDays = Math.round(finished.deltaPx / dayPx);
      if (deltaDays !== 0) {
        void commitBarChange(finished.taskId, finished.origStart, finished.origDue, deltaDays, finished.mode);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag, dayPx, commitBarChange]);

  const handleConfirmCascade = async (applyDownstream: boolean) => {
    if (!pendingCascade) return;
    const { rootTask, rootNewStart, rootNewDue, rootOrigStart, rootOrigDue, preview } = pendingCascade;
    const batch: CascadeApplyItem[] = [
      { taskId: rootTask.id, startDate: rootNewStart, dueDate: rootNewDue },
    ];
    const undoShifts = [
      {
        taskId: rootTask.id,
        beforeStart: rootOrigStart,
        beforeDue: rootOrigDue,
        afterStart: rootNewStart,
        afterDue: rootNewDue,
      },
    ];
    if (applyDownstream && !preview.cycleDetected) {
      for (const s of preview.shifts) {
        batch.push({ taskId: s.taskId, startDate: s.afterStart, dueDate: s.afterDue });
        undoShifts.push({
          taskId: s.taskId,
          beforeStart: s.beforeStart,
          beforeDue: s.beforeDue,
          afterStart: s.afterStart,
          afterDue: s.afterDue,
        });
      }
    }

    await api.applyGanttCascade(batch);
    const label = isVi
      ? `Auto-Cascade ${batch.length} thẻ (${project.key}-${rootTask.number})`
      : `Auto-Cascade ${batch.length} tasks (${project.key}-${rootTask.number})`;
    const entry = useUndoStore.getState().push({
      label,
      operations: [{ kind: 'gantt-cascade', shifts: undoShifts }],
    });
    setPendingCascade(null);
    await Promise.all([loadData(), refreshActiveProject()]);
    useToastStore.getState().pushToast({
      tone: 'success',
      message: label,
      durationMs: 7000,
      action: entry
        ? {
            label: isVi ? 'Hoàn tác' : 'Undo',
            onClick: async () => {
              await useUndoStore.getState().undoEntryById(entry.id);
              await Promise.all([loadData(), refreshActiveProject()]);
            },
          }
        : undefined,
    });
  };

  const handleToggleSkipWeekends = async (checked: boolean) => {
    setSkipWeekends(checked);
    if (!pendingCascade) return;
    const preview = await api.previewGanttCascade(
      project.id,
      pendingCascade.rootTask.id,
      pendingCascade.rootNewDue,
      checked,
    );
    setPendingCascade({ ...pendingCascade, preview });
  };

  const rowIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    tasks.forEach((t, i) => m.set(t.id, i));
    return m;
  }, [tasks]);

  const dateTicks = useMemo(() => {
    const step = zoom === 'week' ? 2 : zoom === 'month' ? 4 : 10;
    const list: { iso: string; x: number; label: string }[] = [];
    for (let d = 0; d < timelineBounds.totalDays; d += step) {
      const iso = addDays(timelineBounds.minIso, d);
      list.push({
        iso,
        x: d * dayPx,
        label: iso.slice(5),
      });
    }
    return list;
  }, [zoom, timelineBounds, dayPx]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 md:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock size={18} style={{ color: 'var(--fb-primary)' }} />
          <div>
            <h2 className="m-0 text-sm font-semibold">
              {isVi ? 'Lộ trình & Gantt Timeline' : 'Roadmap & Gantt Timeline'}
            </h2>
            <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi
                ? 'Kéo thân thanh để dời lịch, kéo 2 đầu để đổi thời lượng. Dùng chung liên kết Blocks từ Spatial Graph.'
                : 'Drag bar body to move or handles to resize. Shares Blocks dependencies with Spatial Graph.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="gap-1 text-[10px]">
            <Link2 size={11} />
            {edges.length} Blocks
          </Badge>

          <div
            data-tour-id="gantt.zoom"
            className="flex items-center gap-0.5 rounded-full p-0.5"
            style={{ background: 'var(--fb-surface-container)' }}
          >
            <ZoomIn size={12} className="mx-1.5" style={{ color: 'var(--fb-on-surface-variant)' }} />
            {(['week', 'month', 'quarter'] as ZoomMode[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className="cursor-pointer rounded-full border-0 px-2.5 py-1 text-[11px] font-medium"
                style={{
                  background: zoom === z ? 'var(--fb-primary)' : 'transparent',
                  color: zoom === z ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
                }}
              >
                {z === 'week'
                  ? isVi
                    ? 'Tuần'
                    : 'Week'
                  : z === 'month'
                    ? isVi
                      ? 'Tháng'
                      : 'Month'
                    : isVi
                      ? 'Quý'
                      : 'Quarter'}
              </button>
            ))}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (scrollRef.current) {
                scrollRef.current.scrollTo({
                  left: Math.max(0, todayOffsetPx - scrollRef.current.clientWidth / 3),
                  behavior: 'smooth',
                });
              }
            }}
          >
            {isVi ? 'Hôm nay' : 'Today'}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              const res = await useUndoStore.getState().undo();
              if (res.ok) await Promise.all([loadData(), refreshActiveProject()]);
            }}
          >
            <RotateCcw size={12} />
            {isVi ? 'Undo' : 'Undo'}
          </Button>
        </div>
      </header>

      <div
        data-tour-id="gantt.timeline"
        className="flex min-h-0 flex-1 overflow-hidden rounded-[var(--fb-radius-card)]"
        style={{
          background: 'var(--fb-surface-container-low)',
          border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
        }}
      >
        {/* Left task list */}
        <div
          className="flex w-36 shrink-0 flex-col overflow-hidden sm:w-48 lg:w-56"
          style={{ borderRight: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
        >
          <div
            className="flex h-9 items-center px-3 text-[11px] font-semibold"
            style={{
              background: 'var(--fb-surface-container)',
              borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            {isVi ? `Công việc (${tasks.length})` : `Tasks (${tasks.length})`}
          </div>
          <div ref={leftListRef} className="flex-1 overflow-hidden">
            {tasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openOverlay({ kind: 'task-sheet', taskId: t.id })}
                className="flex w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-left text-xs hover:opacity-80"
                style={{
                  height: ROW_H,
                  borderBottom: '1px solid var(--fb-divider-color, rgba(128,128,128,0.14))',
                  color: 'var(--fb-on-surface)',
                }}
              >
                <span
                  className="tabular-nums shrink-0 text-[10px] font-semibold"
                  style={{ color: 'var(--fb-primary)' }}
                >
                  {project.key}-{t.number}
                </span>
                <span className="truncate">{t.title}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right scrollable timeline */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            if (leftListRef.current) {
              leftListRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          className="relative flex-1 overflow-auto"
        >
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi ? 'Đang tải lộ trình…' : 'Loading timeline…'}
            </div>
          ) : (
            <div style={{ width: timelineW, minHeight: tasks.length * ROW_H + 36 }} className="relative">
              {/* Time header */}
              <div
                className="sticky top-0 z-20 flex h-9 items-center"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                }}
              >
                {dateTicks.map((tick) => (
                  <div
                    key={tick.iso}
                    className="tabular-nums absolute top-0 flex h-full items-center pl-1.5 text-[10px]"
                    style={{
                      left: tick.x,
                      color: 'var(--fb-on-surface-variant)',
                      borderLeft: '1px solid rgba(128,128,128,0.14)',
                    }}
                  >
                    {tick.label}
                  </div>
                ))}
              </div>

              {/* Today Line */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px]"
                style={{ left: todayOffsetPx, background: '#ef4444' }}
              />

              {/* Dependency SVG arrows */}
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute top-9 left-0"
                width={timelineW}
                height={Math.max(ROW_H, tasks.length * ROW_H)}
              >
                <defs>
                  <marker
                    id="fb-gantt-arrow"
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L6,3 L0,6 Z" fill="var(--fb-primary)" opacity="0.7" />
                  </marker>
                </defs>
                {edges.map((edge) => {
                  const si = rowIndexMap.get(edge.sourceId);
                  const ti = rowIndexMap.get(edge.targetId);
                  const sr = taskRanges.get(edge.sourceId);
                  const tr = taskRanges.get(edge.targetId);
                  if (si === undefined || ti === undefined || !sr || !tr) return null;
                  const x1 = (diffDays(timelineBounds.minIso, sr.due) + 1) * dayPx;
                  const y1 = si * ROW_H + ROW_H / 2;
                  const x2 = diffDays(timelineBounds.minIso, tr.start) * dayPx;
                  const y2 = ti * ROW_H + ROW_H / 2;
                  const midX = x1 + Math.max(18, (x2 - x1) / 2);
                  return (
                    <path
                      key={edge.id}
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${x2 - 22} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke="var(--fb-primary)"
                      strokeWidth="1.5"
                      strokeOpacity="0.6"
                      markerEnd="url(#fb-gantt-arrow)"
                    />
                  );
                })}
              </svg>

              {/* Task bars */}
              <div className="relative" style={{ height: tasks.length * ROW_H }}>
                {tasks.map((t) => {
                  const range = taskRanges.get(t.id) ?? { start: todayIso, due: todayIso };
                  const baseLeft = diffDays(timelineBounds.minIso, range.start) * dayPx;
                  const baseWidth = Math.max(dayPx, (diffDays(range.start, range.due) + 1) * dayPx);
                  const activeDrag = drag?.taskId === t.id ? drag : null;
                  const tx = activeDrag?.mode === 'move' ? activeDrag.deltaPx : activeDrag?.mode === 'resize-left' ? activeDrag.deltaPx : 0;
                  const wAdjust =
                    activeDrag?.mode === 'resize-right'
                      ? activeDrag.deltaPx
                      : activeDrag?.mode === 'resize-left'
                        ? -activeDrag.deltaPx
                        : 0;
                  const barColor =
                    t.status === 'done'
                      ? 'var(--fb-success, #16a34a)'
                      : t.status === 'doing'
                        ? 'var(--fb-primary)'
                        : 'var(--fb-secondary, #6366f1)';

                  return (
                    <div
                      key={t.id}
                      className="relative"
                      style={{
                        height: ROW_H,
                        borderBottom: '1px solid var(--fb-divider-color, rgba(128,128,128,0.12))',
                      }}
                    >
                      <div
                        className="group absolute top-2 bottom-2 flex cursor-grab select-none items-center rounded-md px-2 text-[10px] font-medium text-white shadow-sm active:cursor-grabbing"
                        style={{
                          left: baseLeft,
                          width: Math.max(dayPx, baseWidth + wAdjust),
                          transform: `translate3d(${tx}px, 0, 0)`,
                          background: barColor,
                          willChange: activeDrag ? 'transform' : undefined,
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({
                            taskId: t.id,
                            mode: 'move',
                            startClientX: e.clientX,
                            deltaPx: 0,
                            origStart: range.start,
                            origDue: range.due,
                          });
                        }}
                      >
                        <div
                          className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              taskId: t.id,
                              mode: 'resize-left',
                              startClientX: e.clientX,
                              deltaPx: 0,
                              origStart: range.start,
                              origDue: range.due,
                            });
                          }}
                        />
                        <span className="truncate">
                          {project.key}-{t.number} · {t.title}
                        </span>
                        <div
                          className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              taskId: t.id,
                              mode: 'resize-right',
                              startClientX: e.clientX,
                              deltaPx: 0,
                              origStart: range.start,
                              origDue: range.due,
                            });
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Auto-Cascade confirmation dialog */}
      <Dialog
        open={Boolean(pendingCascade)}
        onClose={() => setPendingCascade(null)}
        title={isVi ? 'Xác nhận đẩy lùi dây chuyền (Auto-Cascade)' : 'Confirm Dependency Auto-Cascade'}
        maxWidth="30rem"
      >
        {pendingCascade ? (
          <div className="flex flex-col gap-3 text-xs">
            {pendingCascade.preview.cycleDetected ? (
              <div
                className="flex items-start gap-2 rounded-lg p-3"
                style={{
                  background: 'var(--fb-error-container)',
                  color: 'var(--fb-on-error-container)',
                }}
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <span>
                  {isVi
                    ? 'Phát hiện phụ thuộc vòng (Cycle Guard)! Không thể tự động đẩy lùi dây chuyền. Bạn vẫn có thể cập nhật riêng thẻ này.'
                    : 'Circular dependency detected (Cycle Guard)! Auto-cascade was aborted to prevent an infinite loop. You can still move this task alone.'}
                </span>
              </div>
            ) : (
              <>
                <p className="m-0 leading-relaxed" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {isVi
                    ? `Đẩy lùi dây chuyền ${pendingCascade.preview.shifts.length} thẻ phụ thuộc thêm tối đa ${pendingCascade.preview.totalShiftDays} ngày? Toàn bộ thay đổi được gom thành 1 bước Undo nguyên tử.`
                    : `Shift ${pendingCascade.preview.shifts.length} dependent task(s) forward by up to ${pendingCascade.preview.totalShiftDays} day(s)? All changes are grouped into 1 atomic Undo step.`}
                </p>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={skipWeekends}
                    onChange={(e) => void handleToggleSkipWeekends(e.target.checked)}
                  />
                  <span>{isVi ? 'Bỏ qua cuối tuần (Thứ 7 / Chủ Nhật)' : 'Skip weekends (Sat / Sun)'}</span>
                </label>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setPendingCascade(null)}>
                {isVi ? 'Hủy' : 'Cancel'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleConfirmCascade(false)}>
                {isVi ? 'Chỉ dời thẻ này' : 'Move only this task'}
              </Button>
              {!pendingCascade.preview.cycleDetected ? (
                <Button variant="primary" size="sm" onClick={() => void handleConfirmCascade(true)}>
                  {isVi
                    ? `Đẩy lùi ${pendingCascade.preview.shifts.length} thẻ`
                    : `Cascade ${pendingCascade.preview.shifts.length} tasks`}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
});
