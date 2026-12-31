import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, Trash2 } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Button } from '@/design-system/primitives';
import { formatMinuteOfDay } from '@/features/calendar/timeBlockLayout';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { Project, TaskItem, TimeBlock } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  buildHomeUndoExecutor,
  computeTimelineWindow,
  PRIORITY_DOT_COLOR,
} from './homeUtils';

interface HomeMiniTimelineProps {
  today: string;
  allTasks: TaskItem[];
  todayCandidates: TaskItem[];
  projectMap: Map<string, Project>;
  onOpenTask: (task: TaskItem) => void;
}

export function HomeMiniTimeline({
  today,
  allTasks,
  todayCandidates,
  projectMap,
  onOpenTask,
}: HomeMiniTimelineProps) {
  const t = useT();
  const specular = useSpecularHighlight<HTMLElement>();
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const [blocks, setBlocks] = useState<TimeBlock[]>([]);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const currentHour = Math.floor(nowMinutes / 60);
  const windowInfo = useMemo(
    () => computeTimelineWindow(currentHour),
    [currentHour],
  );

  // Update Now line every 60s, pausing when document.hidden === true
  useEffect(() => {
    let interval: number | null = null;
    const syncNow = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    const startTimer = () => {
      if (interval !== null) return;
      interval = window.setInterval(syncNow, 60_000);
    };
    const stopTimer = () => {
      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stopTimer();
      } else {
        syncNow();
        startTimer();
      }
    };

    if (!document.hidden) startTimer();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const loadBlocks = useCallback(async () => {
    try {
      const list = await api.listTimeBlocks(today, today);
      setBlocks(list);
    } catch {
      setBlocks([]);
    }
  }, [today]);

  useEffect(() => {
    void loadBlocks();
  }, [loadBlocks, externalSyncCount]);

  useEffect(() => {
    const onChanged = () => void loadBlocks();
    window.addEventListener('ferro:timeblocks-changed', onChanged);
    return () => window.removeEventListener('ferro:timeblocks-changed', onChanged);
  }, [loadBlocks]);

  const taskMap = useMemo(
    () => new Map(allTasks.map((item) => [item.id, item])),
    [allTasks],
  );

  const scheduledTaskIds = useMemo(
    () => new Set(blocks.map((b) => b.taskId)),
    [blocks],
  );

  const handleQuickScheduleHour = async (hour: number) => {
    const candidate =
      todayCandidates.find((item) => !scheduledTaskIds.has(item.id)) ??
      todayCandidates[0];
    if (!candidate) {
      useToastStore.getState().pushToast({
        tone: 'info',
        message: t('home.agendaNoCandidate'),
      });
      return;
    }

    const startMinute = hour * 60;
    try {
      const saved = await api.upsertTimeBlock({
        id: '',
        taskId: candidate.id,
        date: today,
        startMinute,
        durationMinutes: 60,
      });

      const undoEntry = useUndoStore.getState().push({
        label: t('home.agendaScheduledToast', {
          title: candidate.title,
          time: formatMinuteOfDay(startMinute),
        }),
        operations: [
          { kind: 'timeblock-upsert', before: null, after: saved },
        ],
      });

      window.dispatchEvent(new Event('ferro:timeblocks-changed'));
      await loadBlocks();

      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('home.agendaScheduledToast', {
          title: candidate.title,
          time: formatMinuteOfDay(startMinute),
        }),
        durationMs: 7000,
        action: undoEntry
          ? {
              label: t('common.undo'),
              onClick: async () => {
                await useUndoStore
                  .getState()
                  .undoEntryById(
                    undoEntry.id,
                    buildHomeUndoExecutor(async () => {
                      await refreshActiveProject();
                      window.dispatchEvent(new Event('ferro:timeblocks-changed'));
                    }),
                  );
              },
            }
          : undefined,
      });
    } catch (err) {
      useToastStore.getState().pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDeleteBlock = async (block: TimeBlock) => {
    try {
      await api.deleteTimeBlock(block.id);
      const undoEntry = useUndoStore.getState().push({
        label: t('home.agendaDeletedToast'),
        operations: [{ kind: 'timeblock-delete', block }],
      });
      window.dispatchEvent(new Event('ferro:timeblocks-changed'));
      await loadBlocks();

      useToastStore.getState().pushToast({
        tone: 'info',
        message: t('home.agendaDeletedToast'),
        durationMs: 6000,
        action: undoEntry
          ? {
              label: t('common.undo'),
              onClick: async () => {
                await useUndoStore
                  .getState()
                  .undoEntryById(
                    undoEntry.id,
                    buildHomeUndoExecutor(async () => {
                      await refreshActiveProject();
                      window.dispatchEvent(new Event('ferro:timeblocks-changed'));
                    }),
                  );
              },
            }
          : undefined,
      });
    } catch (err) {
      useToastStore.getState().pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const windowStartMin = windowInfo.startHour * 60;
  const windowEndMin = windowInfo.endHour * 60;
  const showNowLine = nowMinutes >= windowStartMin && nowMinutes <= windowEndMin;
  const nowLinePct = showNowLine
    ? ((nowMinutes - windowStartMin) / (windowEndMin - windowStartMin)) * 100
    : 0;

  return (
    <section
      aria-label={t('home.agendaTitle')}
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      className="bento-card flex flex-col gap-2 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CalendarDays size={14} style={{ color: 'var(--fb-primary)' }} />
          <h2
            className="fb-section-heading m-0 text-xs"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('home.agendaTitle')}
          </h2>
          <span
            className="tabular-nums text-[10px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {String(windowInfo.startHour).padStart(2, '0')}:00–
            {String(windowInfo.endHour).padStart(2, '0')}:00
          </span>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[10.5px]"
          onClick={() => setActiveView('calendar')}
        >
          {t('home.agendaOpenCalendar')}
        </Button>
      </div>

      <div className="relative flex flex-col">
        {/* Live Now Line */}
        {showNowLine ? (
          <div
            aria-label="Current time"
            className="pointer-events-none absolute right-0 left-12 z-20 flex items-center"
            style={{ top: `${nowLinePct}%` }}
          >
            <span
              className="h-2 w-2 -translate-x-1 rounded-full"
              style={{ background: '#e5484d' }}
            />
            <div className="h-[1.5px] flex-1" style={{ background: '#e5484d' }} />
          </div>
        ) : null}

        {windowInfo.hours.map((hour, idx) => {
          const hourStart = hour * 60;
          const hourEnd = (hour + 1) * 60;
          const slotBlocks = blocks.filter(
            (b) =>
              b.startMinute < hourEnd &&
              b.startMinute + b.durationMinutes > hourStart &&
              taskMap.has(b.taskId),
          );

          return (
            <div
              key={hour}
              className="flex min-h-[34px] items-stretch gap-2.5 py-0.5"
              style={{
                borderTop:
                  idx === 0 ? 'none' : '1px solid var(--fb-bento-hairline)',
              }}
            >
              <span
                className="tabular-nums w-10 shrink-0 pt-0.5 text-right text-[10.5px] font-medium"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {String(hour).padStart(2, '0')}:00
              </span>

              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {slotBlocks.length > 0 ? (
                  slotBlocks.map((block) => {
                    const task = taskMap.get(block.taskId)!;
                    const proj = projectMap.get(task.project_id);
                    const accent =
                      task.priority !== 'none'
                        ? PRIORITY_DOT_COLOR[task.priority]
                        : proj
                          ? (proj.theme_colors[0] ?? paletteHex(proj.color))
                          : 'var(--fb-primary)';
                    return (
                      <div
                        key={block.id}
                        className="group flex items-center justify-between gap-2 rounded-lg px-2.5 py-1"
                        style={{
                          background: 'var(--fb-primary-container)',
                          color: 'var(--fb-on-primary-container)',
                          borderLeft: `3px solid ${accent}`,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTask(task)}
                          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[11px] font-semibold"
                          style={{ color: 'inherit' }}
                        >
                          {task.title}
                        </button>
                        <span className="tabular-nums shrink-0 text-[9.5px] opacity-80">
                          {formatMinuteOfDay(block.startMinute)}
                        </span>
                        <button
                          type="button"
                          aria-label={t('common.delete')}
                          onClick={() => void handleDeleteBlock(block)}
                          className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 opacity-0 transition-opacity group-hover:opacity-80"
                          style={{ color: 'inherit' }}
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleQuickScheduleHour(hour)}
                    className="group flex h-6 w-full cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-2 text-left text-[10.5px] transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    <Plus size={10} className="opacity-0 transition-opacity group-hover:opacity-75" />
                    <span className="truncate opacity-0 transition-opacity group-hover:opacity-80">
                      {t('home.agendaEmptySlotHint')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
