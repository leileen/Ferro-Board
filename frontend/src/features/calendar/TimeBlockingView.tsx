import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Plus, Trash2 } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useLocaleStore, useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  PlannedVsActualSummary,
  Priority,
  Project,
  TaskItem,
  TimeBlock,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  computeOverlapColumns,
  END_HOUR,
  END_MINUTE,
  formatMinuteOfDay,
  formatMinutesLabel,
  getDateSpan,
  PIXELS_PER_HOUR,
  PIXELS_PER_MINUTE,
  snapMinute,
  START_HOUR,
  START_MINUTE,
  toIsoLocal,
} from './timeBlockLayout';

const HOURS = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i);
const TIMELINE_HEIGHT = (END_HOUR - START_HOUR + 1) * PIXELS_PER_HOUR;

const PRIORITY_DOT: Record<Priority, string> = {
  urgent: '#e5484d',
  high: '#f76b15',
  medium: '#f5a524',
  low: '#3b82f6',
  none: '#8d92ac',
};

interface TimeBlockingViewProps {
  project: Project;
  anchorDate: Date;
}

export function TimeBlockingView({ project, anchorDate }: TimeBlockingViewProps) {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const pushToast = useToastStore((s) => s.pushToast);

  const [spanDays, setSpanDays] = useState<1 | 3 | 5 | 7>(3);
  const [blocks, setBlocks] = useState<TimeBlock[]>([]);
  const [summary, setSummary] = useState<PlannedVsActualSummary | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [resizing, setResizing] = useState<{
    blockId: string;
    durationMinutes: number;
  } | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  const dates = useMemo(() => getDateSpan(anchorDate, spanDays), [anchorDate, spanDays]);
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const todayIso = useMemo(() => toIsoLocal(new Date()), []);
  const projectColor = project.theme_colors[0] ?? paletteHex(project.color);

  const resizeRef = useRef<{
    block: TimeBlock;
    startY: number;
  } | null>(null);
  const resizeRafRef = useRef<number | null>(null);
  const pendingResizeRef = useRef<{ blockId: string; durationMinutes: number } | null>(null);

  useEffect(() => {
    return () => {
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [nextBlocks, nextSummary] = await Promise.all([
        api.listTimeBlocks(startDate, endDate),
        api.getPlannedVsActual(startDate, endDate, project.id),
      ]);
      setBlocks(nextBlocks);
      setSummary(nextSummary);
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, [startDate, endDate, project.id, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, externalSyncCount]);

  const activeTasks = useMemo(
    () => tasks.filter((item) => !item.archived_at),
    [tasks],
  );

  const taskMap = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const item of activeTasks) map.set(item.id, item);
    return map;
  }, [activeTasks]);

  const scheduledTaskIds = useMemo(
    () => new Set(blocks.map((b) => b.taskId)),
    [blocks],
  );

  const backlogTasks = useMemo(
    () =>
      activeTasks
        .filter((item) => item.status !== 'done')
        .sort((a, b) => {
          const sa = scheduledTaskIds.has(a.id) ? 1 : 0;
          const sb = scheduledTaskIds.has(b.id) ? 1 : 0;
          if (sa !== sb) return sa - sb;
          return a.number - b.number;
        }),
    [activeTasks, scheduledTaskIds],
  );

  const blocksByDate = useMemo(() => {
    const map = new Map<string, TimeBlock[]>();
    for (const d of dates) map.set(d, []);
    for (const b of blocks) {
      if (!taskMap.has(b.taskId)) continue;
      const list = map.get(b.date);
      if (list) list.push(b);
    }
    return map;
  }, [blocks, dates, taskMap]);

  const handleScheduleTaskAt = async (
    taskId: string,
    date: string,
    startMinute: number,
    durationMinutes = 60,
    existingId = '',
  ) => {
    try {
      await api.upsertTimeBlock({
        id: existingId,
        taskId,
        date,
        startMinute: snapMinute(Math.max(START_MINUTE, Math.min(END_MINUTE - 15, startMinute))),
        durationMinutes,
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleQuickSchedule = async (task: TaskItem) => {
    const dayBlocks = blocksByDate.get(startDate) ?? [];
    let slot = 9 * 60; // 09:00 default
    for (const b of [...dayBlocks].sort((a, b) => a.startMinute - b.startMinute)) {
      if (slot + 60 <= b.startMinute) break;
      slot = Math.max(slot, b.startMinute + b.durationMinutes);
    }
    if (slot > END_MINUTE - 30) slot = 9 * 60;
    await handleScheduleTaskAt(task.id, startDate, slot, 60);
    pushToast({
      tone: 'success',
      message: t('timeBlock.scheduledToast', {
        title: task.title,
        time: formatMinuteOfDay(slot),
      }),
    });
  };

  const handleDeleteBlock = async (id: string) => {
    try {
      await api.deleteTimeBlock(id);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleColumnDrop = async (
    event: React.DragEvent<HTMLDivElement>,
    date: string,
  ) => {
    event.preventDefault();
    setDragOverDate(null);
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetY = Math.max(0, event.clientY - rect.top);
    const rawMinute = START_MINUTE + offsetY / PIXELS_PER_MINUTE;
    const snapped = snapMinute(Math.min(END_MINUTE - 15, rawMinute));

    const payloadRaw = event.dataTransfer.getData('application/x-ferro-timeblock');
    if (payloadRaw) {
      try {
        const parsed = JSON.parse(payloadRaw) as {
          kind: 'task' | 'block';
          taskId: string;
          blockId?: string;
          durationMinutes?: number;
        };
        if (parsed.kind === 'block' && parsed.blockId) {
          await handleScheduleTaskAt(
            parsed.taskId,
            date,
            snapped,
            parsed.durationMinutes ?? 60,
            parsed.blockId,
          );
          return;
        }
        await handleScheduleTaskAt(parsed.taskId, date, snapped, 60);
      } catch {
        // ignore invalid payload
      }
    }
  };

  const handleResizeStart = (event: React.PointerEvent, block: TimeBlock) => {
    event.stopPropagation();
    event.preventDefault();
    resizeRef.current = { block, startY: event.clientY };
    setResizing({ blockId: block.id, durationMinutes: block.durationMinutes });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleResizeMove = (event: React.PointerEvent) => {
    if (!resizeRef.current) return;
    const { block, startY } = resizeRef.current;
    const deltaMinutes = (event.clientY - startY) / PIXELS_PER_MINUTE;
    const nextDuration = Math.max(
      15,
      Math.min(720, Math.round((block.durationMinutes + deltaMinutes) / 15) * 15),
    );
    pendingResizeRef.current = { blockId: block.id, durationMinutes: nextDuration };
    if (resizeRafRef.current !== null) return;
    resizeRafRef.current = window.requestAnimationFrame(() => {
      resizeRafRef.current = null;
      const pending = pendingResizeRef.current;
      if (pending) setResizing(pending);
    });
  };

  const handleResizeEnd = async () => {
    const active = resizeRef.current;
    const next = resizing;
    resizeRef.current = null;
    setResizing(null);
    if (!active || !next || next.durationMinutes === active.block.durationMinutes) {
      return;
    }
    await handleScheduleTaskAt(
      active.block.taskId,
      active.block.date,
      active.block.startMinute,
      next.durationMinutes,
      active.block.id,
    );
  };

  const plannedMins = summary?.plannedMinutes ?? 0;
  const actualMins = summary?.actualMinutes ?? 0;
  const ratio = plannedMins > 0 ? Math.min(100, Math.round((actualMins / plannedMins) * 100)) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-5 pb-5">
      {/* Planned vs Actual Summary Bar */}
      <div className="fb-card flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Clock size={14} style={{ color: 'var(--fb-primary)' }} />
            <span style={{ color: 'var(--fb-on-surface)' }}>
              {t('timeBlock.plannedVsActual', {
                planned: formatMinutesLabel(plannedMins, locale),
                actual: formatMinutesLabel(actualMins, locale),
              })}
            </span>
          </div>
          <div
            className="h-2 w-40 overflow-hidden rounded-full"
            style={{ background: 'var(--fb-surface-container-highest)' }}
            aria-label={t('timeBlock.progressLabel')}
          >
            <div
              className="h-full origin-left rounded-full transition-transform duration-200"
              style={{
                transform: `scaleX(${ratio / 100})`,
                background: actualMins > plannedMins && plannedMins > 0
                  ? 'var(--fb-warning)'
                  : 'var(--fb-primary)',
              }}
            />
          </div>
          <Badge variant="outline" className="tabular-nums text-[10px]">
            {plannedMins > 0 ? `${ratio}%` : '—'}
          </Badge>
        </div>

        {/* Day Span Switcher */}
        <div className="fb-toolbar-group inline-flex items-center p-0.5">
          {([1, 3, 5, 7] as const).map((d) => (
            <button
              key={d}
              type="button"
              data-active={spanDays === d ? 'true' : undefined}
              onClick={() => setSpanDays(d)}
              className="fb-segment-select tabular-nums h-6 px-2.5 text-[11px]"
            >
              {d}D
            </button>
          ))}
        </div>
      </div>

      {/* 2-column body: Left Backlog + Right Timeline */}
      <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden">
        {/* Left column: Backlog / Today's tasks */}
        <aside
          className="fb-lane flex w-56 shrink-0 flex-col overflow-hidden p-3 xl:w-64"
          aria-label={t('timeBlock.backlogTitle')}
        >
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span
              className="fb-section-heading text-xs"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {t('timeBlock.backlogTitle')}
            </span>
            <Badge variant="default" className="tabular-nums">
              {backlogTasks.length}
            </Badge>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {backlogTasks.length === 0 ? (
              <p
                className="p-2 text-center text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('timeBlock.noTasks')}
              </p>
            ) : (
              backlogTasks.map((task) => {
                const isScheduled = scheduledTaskIds.has(task.id);
                return (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/x-ferro-timeblock',
                        JSON.stringify({ kind: 'task', taskId: task.id }),
                      );
                    }}
                    className="fb-card group flex cursor-grab items-center justify-between gap-2 p-2 active:cursor-grabbing"
                    style={{
                      opacity: isScheduled ? 0.65 : 1,
                      borderRadius: 'var(--fb-radius-input)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openOverlay({ kind: 'task-sheet', taskId: task.id })}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[11px] font-medium"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: PRIORITY_DOT[task.priority] }}
                      />
                      <span className="truncate">{task.title}</span>
                    </button>
                    <Tooltip content={t('timeBlock.quickSchedule')}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        aria-label={t('timeBlock.quickSchedule')}
                        onClick={() => void handleQuickSchedule(task)}
                      >
                        <Plus size={12} />
                      </Button>
                    </Tooltip>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right column: Scrollable Hourly Grid */}
        <div className="fb-lane flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Day Headers */}
          <div
            className="flex shrink-0"
            style={{
              background: 'var(--fb-surface-container-low)',
              borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
            }}
          >
            <div className="w-14 shrink-0" />
            <div
              className="grid flex-1"
              style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
            >
              {dates.map((iso) => {
                const isToday = iso === todayIso;
                const d = new Date(`${iso}T00:00:00`);
                const label = d.toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                });
                return (
                  <div
                    key={iso}
                    className="flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold"
                    style={{
                      color: isToday ? 'var(--fb-primary)' : 'var(--fb-on-surface)',
                      borderLeft: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                    }}
                  >
                    <span>{label}</span>
                    {isToday ? (
                      <Badge variant="accent" className="px-1.5 py-0 text-[9px]">
                        {t('calendar.today')}
                      </Badge>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Hourly Canvas */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="relative flex" style={{ height: `${TIMELINE_HEIGHT}px` }}>
              {/* Hour axis */}
              <div className="relative w-14 shrink-0 select-none">
                {HOURS.map((hour, idx) => (
                  <div
                    key={hour}
                    className="tabular-nums absolute right-2 text-[10px] font-medium"
                    style={{
                      top: `${Math.max(2, idx * PIXELS_PER_HOUR - 6)}px`,
                      color: 'var(--fb-on-surface-variant)',
                    }}
                  >
                    {String(hour).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              <div
                className="relative grid flex-1"
                style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
              >
                {dates.map((iso) => {
                  const dayBlocks = blocksByDate.get(iso) ?? [];
                  const layout = computeOverlapColumns(dayBlocks);
                  const isToday = iso === todayIso;
                  const showNowLine =
                    isToday && nowMinutes >= START_MINUTE && nowMinutes <= END_MINUTE + 60;
                  const nowTop = (nowMinutes - START_MINUTE) * PIXELS_PER_MINUTE;

                  return (
                    <div
                      key={iso}
                      data-timeblock-date={iso}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverDate(iso);
                      }}
                      onDragLeave={() => {
                        setDragOverDate((prev) => (prev === iso ? null : prev));
                      }}
                      onDrop={(e) => void handleColumnDrop(e, iso)}
                      className="relative transition-colors"
                      style={{
                        borderLeft: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                        background:
                          dragOverDate === iso ? 'var(--fb-primary-container)' : 'transparent',
                      }}
                    >
                      {/* Hour gridlines */}
                      {HOURS.map((hour, idx) => (
                        <div
                          key={hour}
                          className="pointer-events-none absolute inset-x-0"
                          style={{
                            top: `${idx * PIXELS_PER_HOUR}px`,
                            borderTop:
                              '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                            opacity: 0.55,
                          }}
                        />
                      ))}

                      {/* Current Time Indicator */}
                      {showNowLine ? (
                        <div
                          aria-label="Current time"
                          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                          style={{ top: `${nowTop}px` }}
                        >
                          <span
                            className="h-2.5 w-2.5 -translate-x-1 rounded-full"
                            style={{ background: '#e5484d' }}
                          />
                          <div
                            className="h-[2px] flex-1"
                            style={{ background: '#e5484d' }}
                          />
                        </div>
                      ) : null}

                      {/* Scheduled Time Blocks */}
                      {dayBlocks.map((block) => {
                        const task = taskMap.get(block.taskId);
                        if (!task) return null;
                        const duration =
                          resizing?.blockId === block.id
                            ? resizing.durationMinutes
                            : block.durationMinutes;
                        const top = Math.max(0, (block.startMinute - START_MINUTE) * PIXELS_PER_MINUTE);
                        const height = Math.max(24, duration * PIXELS_PER_MINUTE);
                        const placement = layout.get(block.id) ?? { column: 0, totalColumns: 1 };
                        const widthPct = 100 / placement.totalColumns;
                        const leftPct = placement.column * widthPct;
                        const accent =
                          task.priority !== 'none' ? PRIORITY_DOT[task.priority] : projectColor;

                        return (
                          <div
                            key={block.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(
                                'application/x-ferro-timeblock',
                                JSON.stringify({
                                  kind: 'block',
                                  taskId: block.taskId,
                                  blockId: block.id,
                                  durationMinutes: block.durationMinutes,
                                }),
                              );
                            }}
                            className="fb-card group absolute z-10 flex cursor-grab flex-col overflow-hidden px-2 py-1 active:cursor-grabbing"
                            style={{
                              position: 'absolute',
                              top: `${top}px`,
                              height: `${height}px`,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - 4px)`,
                              borderLeft: `3px solid ${accent}`,
                              borderRadius: '10px',
                              background: 'var(--fb-primary-container)',
                              color: 'var(--fb-on-primary-container)',
                            }}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => openOverlay({ kind: 'task-sheet', taskId: task.id })}
                                className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[11px] font-semibold"
                                style={{ color: 'inherit' }}
                              >
                                {task.title}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteBlock(block.id);
                                }}
                                aria-label={t('common.delete')}
                                className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 transition-opacity group-hover:opacity-80"
                                style={{ color: 'inherit' }}
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                            {height >= 36 ? (
                              <span className="tabular-nums text-[10px] opacity-80">
                                {formatMinuteOfDay(block.startMinute)}–
                                {formatMinuteOfDay(block.startMinute + duration)}
                              </span>
                            ) : null}

                            {/* Bottom Resize Handle */}
                            <div
                              role="separator"
                              aria-label={t('timeBlock.resizeHint')}
                              onPointerDown={(e) => handleResizeStart(e, block)}
                              onPointerMove={handleResizeMove}
                              onPointerUp={() => void handleResizeEnd()}
                              onPointerCancel={() => void handleResizeEnd()}
                              className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
                            />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
