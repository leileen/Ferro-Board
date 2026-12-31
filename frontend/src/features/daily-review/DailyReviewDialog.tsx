import { useEffect, useMemo, useState } from 'react';
import { CalendarArrowUp, Check, CheckCircle2, Clock, Inbox } from 'lucide-react';

import { Badge, Button, Dialog, RollingNumber } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatDurationShort } from '@/lib/format';
import { formatLocalIsoDate } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type { TaskItem, TimeBlock } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore, type UndoOperation } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  computeLocalDayFocusSeconds,
  selectDailyReviewTasks,
} from './dailyReviewUtils';

type TimeBlockSyncMode = 'clear' | 'shift';

export function DailyReviewDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const timeEntries = useWorkspaceStore((s) => s.timeEntries);
  const recurrenceRules = useWorkspaceStore((s) => s.recurrenceRules);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const isOpen = activeOverlay?.kind === 'daily-review';

  const now = useMemo(() => new Date(), [isOpen]);
  const todayLocal = useMemo(() => formatLocalIsoDate(now), [now]);
  const tomorrowLocal = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() + 1);
    return formatLocalIsoDate(d);
  }, [now]);

  const { tasks: reviewTasks, skippedRecurringCount, completedTodayCount } = useMemo(
    () => selectDailyReviewTasks(allTasks, projects, recurrenceRules, now),
    [allTasks, projects, recurrenceRules, now],
  );

  const focusSeconds = useMemo(
    () => computeLocalDayFocusSeconds(timeEntries, now),
    [timeEntries, now],
  );

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [todayBlocks, setTodayBlocks] = useState<TimeBlock[]>([]);
  const [tbSyncMode, setTbSyncMode] = useState<TimeBlockSyncMode>('clear');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(reviewTasks.map((task) => task.id));
    setTbSyncMode('clear');
    void api
      .listTimeBlocks(todayLocal, todayLocal)
      .then(setTodayBlocks)
      .catch(() => setTodayBlocks([]));
  }, [isOpen, todayLocal, reviewTasks.length]);

  const affectedBlocks = useMemo(() => {
    const selectedSet = new Set(selectedIds);
    return todayBlocks.filter((b) => selectedSet.has(b.taskId));
  }, [todayBlocks, selectedIds]);

  const toggleTask = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const buildUndoExecutor = () => ({
    getTask: (id: string) => api.getTask(id),
    updateTask: (task: TaskItem, isUndoRedo: boolean) =>
      api.updateTask(task, isUndoRedo),
    moveTask: (id: string, laneId: string, idx: number, isUndoRedo: boolean) =>
      api.moveTask(id, laneId, idx, isUndoRedo),
    setTaskLabels: (id: string, labelIds: string[], isUndoRedo: boolean) =>
      api.setTaskLabels(id, labelIds, isUndoRedo),
    archiveTask: (id: string, isUndoRedo: boolean) =>
      api.archiveTask(id, isUndoRedo),
    restoreTask: (id: string, isUndoRedo: boolean) =>
      api.restoreTask(id, isUndoRedo),
    cancelScheduledTaskDelete: (id: string) =>
      api.cancelScheduledTaskDelete(id),
    scheduleTaskDelete: (id: string) => api.scheduleTaskDelete(id),
    createTask: (
      laneId: string,
      title: string,
      atTop: boolean,
      isUndoRedo: boolean,
    ) => api.createTask(laneId, title, atTop, isUndoRedo),
    deleteTask: (id: string, isUndoRedo: boolean) =>
      api.deleteTask(id, isUndoRedo),
    upsertTimeBlock: (block: TimeBlock) => api.upsertTimeBlock(block),
    deleteTimeBlock: (id: string) => api.deleteTimeBlock(id),
    refreshAll: () => refreshActiveProject(),
  });

  const handleRolloverTomorrow = async () => {
    const targets = reviewTasks.filter((task) => selectedIds.includes(task.id));
    if (targets.length === 0 || busy) return;
    setBusy(true);
    try {
      const ops: UndoOperation[] = [];
      for (const task of targets) {
        ops.push({
          kind: 'task-fields',
          taskId: task.id,
          before: { due_date: task.due_date },
          after: { due_date: tomorrowLocal },
        });
        await api.updateTask({ ...task, due_date: tomorrowLocal });
      }

      for (const block of affectedBlocks) {
        if (tbSyncMode === 'clear') {
          ops.push({ kind: 'timeblock-delete', block });
          await api.deleteTimeBlock(block.id);
        } else {
          const shifted: TimeBlock = { ...block, date: tomorrowLocal };
          ops.push({
            kind: 'timeblock-upsert',
            before: block,
            after: shifted,
          });
          await api.upsertTimeBlock(shifted);
        }
      }

      const entry = useUndoStore.getState().push({
        label: t('dailyReview.rolloverToast', { count: targets.length }),
        operations: ops,
      });

      await refreshActiveProject();
      closeOverlay();
      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('dailyReview.rolloverToast', { count: targets.length }),
        durationMs: 10000,
        action: entry
          ? {
              label: t('common.undo'),
              onClick: async () => {
                await useUndoStore
                  .getState()
                  .undoEntryById(entry.id, buildUndoExecutor());
              },
            }
          : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePushBacklog = async () => {
    const targets = reviewTasks.filter((task) => selectedIds.includes(task.id));
    if (targets.length === 0 || busy) return;
    setBusy(true);
    try {
      const ops: UndoOperation[] = [];
      const laneCache = new Map<string, string>();
      for (const task of targets) {
        let backlogLaneId = laneCache.get(task.project_id);
        if (!backlogLaneId) {
          const lanes = await api.listLanes(task.project_id);
          const backlog = lanes.find((l) => l.status === 'backlog') ?? lanes[0];
          if (backlog) {
            backlogLaneId = backlog.id;
            laneCache.set(task.project_id, backlog.id);
          }
        }
        if (backlogLaneId && backlogLaneId !== task.lane_id) {
          ops.push({
            kind: 'task-move',
            taskId: task.id,
            beforeLaneId: task.lane_id,
            afterLaneId: backlogLaneId,
            beforeStatus: task.status,
            afterStatus: 'backlog',
          });
          await api.moveTask(task.id, backlogLaneId, 0);
        }
        ops.push({
          kind: 'task-fields',
          taskId: task.id,
          before: { due_date: task.due_date },
          after: { due_date: null },
        });
        await api.updateTask({ ...task, due_date: null });
      }

      for (const block of affectedBlocks) {
        ops.push({ kind: 'timeblock-delete', block });
        await api.deleteTimeBlock(block.id);
      }

      const entry = useUndoStore.getState().push({
        label: t('dailyReview.backlogToast', { count: targets.length }),
        operations: ops,
      });

      await refreshActiveProject();
      closeOverlay();
      useToastStore.getState().pushToast({
        tone: 'info',
        message: t('dailyReview.backlogToast', { count: targets.length }),
        durationMs: 10000,
        action: entry
          ? {
              label: t('common.undo'),
              onClick: async () => {
                await useUndoStore
                  .getState()
                  .undoEntryById(entry.id, buildUndoExecutor());
              },
            }
          : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('dailyReview.title')}
      description={t('dailyReview.subtitle')}
      maxWidth="38rem"
    >
      <div className="flex flex-col gap-4">
        {/* Daily summary KPIs */}
        <div className="grid grid-cols-2 gap-3">
          <div
            className="flex items-center gap-3 p-3.5"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-card)',
            }}
          >
            <CheckCircle2 size={20} style={{ color: 'var(--fb-success)' }} />
            <div>
              <p
                className="tabular-nums m-0 text-xl font-bold leading-none"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                <RollingNumber value={completedTodayCount} />
              </p>
              <p
                className="m-0 mt-1 text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('dailyReview.completedToday')}
              </p>
            </div>
          </div>

          <div
            className="flex items-center gap-3 p-3.5"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-card)',
            }}
          >
            <Clock size={20} style={{ color: 'var(--fb-primary)' }} />
            <div>
              <p
                className="tabular-nums m-0 text-xl font-bold leading-none"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {formatDurationShort(focusSeconds)}
              </p>
              <p
                className="m-0 mt-1 text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('dailyReview.focusTimeToday')}
              </p>
            </div>
          </div>
        </div>

        {/* Unfinished task list */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-xs font-semibold">
              {t('dailyReview.unfinishedTitle', { count: reviewTasks.length })}
            </h3>
            {skippedRecurringCount > 0 ? (
              <Badge variant="outline" className="text-[10px]">
                {t('dailyReview.skippedRecurring', { count: skippedRecurringCount })}
              </Badge>
            ) : null}
          </div>

          {reviewTasks.length === 0 ? (
            <p
              className="m-0 rounded-xl p-5 text-center text-xs"
              style={{
                background: 'var(--fb-surface-container)',
                color: 'var(--fb-on-surface-variant)',
              }}
            >
              {t('dailyReview.allClear')}
            </p>
          ) : (
            <ul className="m-0 flex max-h-60 list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
              {reviewTasks.map((task) => {
                const checked = selectedIds.includes(task.id);
                const proj = projectMap.get(task.project_id);
                const isOverdue = Boolean(task.due_date && task.due_date < todayLocal);
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => toggleTask(task.id)}
                      className="fb-btn flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs"
                      style={{
                        background: checked
                          ? 'var(--fb-primary-container)'
                          : 'var(--fb-surface-container)',
                        color: checked
                          ? 'var(--fb-on-primary-container)'
                          : 'var(--fb-on-surface)',
                        border: '1px solid transparent',
                        borderRadius: 'var(--fb-radius-input)',
                      }}
                    >
                      <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded border"
                        style={{
                          borderColor: checked
                            ? 'var(--fb-primary)'
                            : 'var(--fb-outline)',
                          background: checked ? 'var(--fb-primary)' : 'transparent',
                          color: 'var(--fb-on-primary)',
                        }}
                      >
                        {checked ? <Check size={10} strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {task.title}
                      </span>
                      {proj ? (
                        <Badge variant="outline" className="tabular-nums text-[10px]">
                          {proj.key}-{task.number}
                        </Badge>
                      ) : null}
                      {task.due_date ? (
                        <span
                          className="tabular-nums shrink-0 text-[10px]"
                          style={{
                            color: isOverdue
                              ? 'var(--fb-error)'
                              : 'var(--fb-on-surface-variant)',
                          }}
                        >
                          {task.due_date}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Time-Block sync choice */}
        {affectedBlocks.length > 0 ? (
          <section
            className="flex flex-col gap-2 p-3"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-card)',
            }}
          >
            <span className="text-[11px] font-semibold">
              {t('dailyReview.timeBlockSyncTitle', { count: affectedBlocks.length })}
            </span>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="tb-sync-mode"
                checked={tbSyncMode === 'clear'}
                onChange={() => setTbSyncMode('clear')}
              />
              <span>{t('dailyReview.timeBlockClear')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="tb-sync-mode"
                checked={tbSyncMode === 'shift'}
                onChange={() => setTbSyncMode('shift')}
              />
              <span>{t('dailyReview.timeBlockShift')}</span>
            </label>
          </section>
        ) : null}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={closeOverlay}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="secondary"
            disabled={selectedIds.length === 0 || busy}
            onClick={() => void handlePushBacklog()}
          >
            <Inbox size={14} />
            {t('dailyReview.pushBacklog', { count: selectedIds.length })}
          </Button>
          <Button
            variant="primary"
            disabled={selectedIds.length === 0 || busy}
            onClick={() => void handleRolloverTomorrow()}
          >
            <CalendarArrowUp size={14} />
            {t('dailyReview.rolloverTomorrow', { count: selectedIds.length })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
