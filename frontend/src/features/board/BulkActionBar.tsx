import { useState } from 'react';
import {
  CalendarRange,
  ChevronUp,
  Flag,
  MoveRight,
  Tag,
  Trash2,
  X,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { Cycle, Lane, Priority, TaskItem, TaskLabel } from '@/lib/types';
import { useBoardSelectionStore } from '@/stores/useBoardSelectionStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

type OpenMenu = 'lane' | 'priority' | 'cycle' | 'label' | 'delete' | null;

const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];

interface BulkActionBarProps {
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  cycles: Cycle[];
}

export function BulkActionBar({
  lanes,
  tasks,
  labels,
  cycles,
}: BulkActionBarProps) {
  const t = useT();
  const selectedIds = useBoardSelectionStore((s) => s.selectedIds);
  const clearSelection = useBoardSelectionStore((s) => s.clearSelection);

  const moveTask = useWorkspaceStore((s) => s.moveTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const setTaskLabels = useWorkspaceStore((s) => s.setTaskLabels);
  const deleteTask = useWorkspaceStore((s) => s.deleteTask);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [busy, setBusy] = useState(false);

  if (selectedIds.length === 0) return null;

  const selectedTasks = tasks.filter((item) => selectedIds.includes(item.id));
  if (selectedTasks.length === 0) return null;

  const runBatch = async (fn: () => Promise<void>) => {
    setBusy(true);
    setOpenMenu(null);
    beginMutation('bulk');
    try {
      await fn();
    } finally {
      endMutation('bulk');
      setBusy(false);
    }
  };

  const handleMoveLane = (laneId: string) =>
    void runBatch(async () => {
      for (const task of selectedTasks) {
        if (task.lane_id !== laneId) {
          await moveTask(task.id, laneId, 0);
        }
      }
    });

  const handleSetPriority = (priority: Priority) =>
    void runBatch(async () => {
      for (const task of selectedTasks) {
        if (task.priority !== priority) {
          await updateTask({ ...task, priority });
        }
      }
    });

  const handleSetCycle = (cycleId: string | null) =>
    void runBatch(async () => {
      for (const task of selectedTasks) {
        if (task.cycle_id !== cycleId) {
          await updateTask({ ...task, cycle_id: cycleId });
        }
      }
    });

  const handleToggleLabel = (labelId: string) =>
    void runBatch(async () => {
      const allHave = selectedTasks.every((item) =>
        item.label_ids.includes(labelId),
      );
      for (const task of selectedTasks) {
        const nextIds = allHave
          ? task.label_ids.filter((id) => id !== labelId)
          : task.label_ids.includes(labelId)
            ? task.label_ids
            : [...task.label_ids, labelId];
        await setTaskLabels(task.id, nextIds);
      }
    });

  const handleConfirmDelete = () =>
    void runBatch(async () => {
      for (const task of selectedTasks) {
        await deleteTask(task.id);
      }
      clearSelection();
    });

  const toggleMenu = (menu: OpenMenu) =>
    setOpenMenu((prev) => (prev === menu ? null : menu));

  return (
    <div
      className="fb-bulk-bar-enter pointer-events-none fixed inset-x-0 bottom-5 flex justify-center px-4"
      style={{ zIndex: 'var(--fb-z-sheet)' }}
    >
      <div
        role="toolbar"
        aria-label={t('bulk.selectedCount', { count: selectedTasks.length })}
        className="fb-bulk-bar-surface pointer-events-auto relative flex flex-wrap items-center gap-1.5 px-3 py-2"
      >
        <Badge variant="accent" dot className="tabular-nums px-2.5 py-1 text-xs">
          {t('bulk.selectedCount', { count: selectedTasks.length })}
        </Badge>

        <div
          aria-hidden="true"
          className="mx-1 h-5 w-px"
          style={{ background: 'var(--fb-outline-variant)' }}
        />

        {/* Move Lane */}
        <div className="relative">
          <Button
            variant={openMenu === 'lane' ? 'tonal' : 'ghost'}
            size="sm"
            disabled={busy}
            onClick={() => toggleMenu('lane')}
          >
            <MoveRight size={13} />
            {t('bulk.moveLane')}
            <ChevronUp size={12} />
          </Button>
          {openMenu === 'lane' ? (
            <div className="fb-bulk-popover">
              {lanes.map((lane) => (
                <button
                  key={lane.id}
                  type="button"
                  onClick={() => handleMoveLane(lane.id)}
                  className="fb-bulk-popover-item"
                >
                  {lane.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Priority */}
        <div className="relative">
          <Button
            variant={openMenu === 'priority' ? 'tonal' : 'ghost'}
            size="sm"
            disabled={busy}
            onClick={() => toggleMenu('priority')}
          >
            <Flag size={13} />
            {t('bulk.priority')}
            <ChevronUp size={12} />
          </Button>
          {openMenu === 'priority' ? (
            <div className="fb-bulk-popover">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSetPriority(p)}
                  className="fb-bulk-popover-item"
                >
                  {t(`priority.${p}`)}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Cycle */}
        {cycles.length > 0 ? (
          <div className="relative">
            <Button
              variant={openMenu === 'cycle' ? 'tonal' : 'ghost'}
              size="sm"
              disabled={busy}
              onClick={() => toggleMenu('cycle')}
            >
              <CalendarRange size={13} />
              {t('bulk.cycle')}
              <ChevronUp size={12} />
            </Button>
            {openMenu === 'cycle' ? (
              <div className="fb-bulk-popover">
                <button
                  type="button"
                  onClick={() => handleSetCycle(null)}
                  className="fb-bulk-popover-item"
                >
                  {t('common.none')}
                </button>
                {cycles.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSetCycle(c.id)}
                    className="fb-bulk-popover-item"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Label */}
        {labels.length > 0 ? (
          <div className="relative">
            <Button
              variant={openMenu === 'label' ? 'tonal' : 'ghost'}
              size="sm"
              disabled={busy}
              onClick={() => toggleMenu('label')}
            >
              <Tag size={13} />
              {t('bulk.label')}
              <ChevronUp size={12} />
            </Button>
            {openMenu === 'label' ? (
              <div className="fb-bulk-popover">
                {labels.map((label) => (
                  <button
                    key={label.id}
                    type="button"
                    onClick={() => handleToggleLabel(label.id)}
                    className="fb-bulk-popover-item"
                  >
                    {label.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Delete with confirmation */}
        <div className="relative">
          <Button
            variant={openMenu === 'delete' ? 'destructive' : 'ghost'}
            size="sm"
            disabled={busy}
            onClick={() => toggleMenu('delete')}
            style={{ color: openMenu === 'delete' ? undefined : 'var(--fb-error)' }}
          >
            <Trash2 size={13} />
            {t('bulk.delete')}
          </Button>
          {openMenu === 'delete' ? (
            <div className="fb-bulk-popover right-0 left-auto w-64 p-3">
              <p
                className="m-0 text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {t('bulk.deleteConfirmTitle', { count: selectedTasks.length })}
              </p>
              <p
                className="m-0 mt-1 text-[11px] leading-snug"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('bulk.deleteConfirmDesc')}
              </p>
              <div className="mt-3 flex justify-end gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setOpenMenu(null)}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmDelete}
                >
                  {t('bulk.deleteConfirmBtn')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => {
            setOpenMenu(null);
            clearSelection();
          }}
          aria-label={t('bulk.clear')}
        >
          <X size={14} />
        </Button>
      </div>
    </div>
  );
}
