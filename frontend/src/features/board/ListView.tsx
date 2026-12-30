import { Play, Square } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import type { BadgeVariant } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatDurationShort } from '@/lib/format';
import type {
  Lane,
  Module,
  Priority,
  TaskItem,
  TaskLabel,
  TimeEntry,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const PRIORITY_VARIANT: Record<Priority, BadgeVariant> = {
  urgent: 'danger',
  high: 'warning',
  medium: 'accent',
  low: 'default',
  none: 'outline',
};

interface ListViewProps {
  projectKey: string;
  lanes: Lane[];
  tasks: TaskItem[];
  labels: TaskLabel[];
  modules: Module[];
  timeEntries: TimeEntry[];
}

export function ListView({
  projectKey,
  lanes,
  tasks,
  labels,
  modules,
  timeEntries,
}: ListViewProps) {
  const t = useT();
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const startTimer = useWorkspaceStore((s) => s.startTimer);
  const stopTimer = useWorkspaceStore((s) => s.stopTimer);

  if (tasks.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center p-8 text-sm"
        style={{ color: 'var(--fb-on-surface-variant)' }}
      >
        {t('board.noMatches')}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-5 pb-6 pt-1">
      <div className="flex flex-col gap-5">
        {lanes.map((lane, laneIdx) => {
          const laneTasks = tasks.filter((item) => item.lane_id === lane.id);
          if (laneTasks.length === 0) return null;
          return (
            <section
              key={lane.id}
              className="fb-stagger-item flex flex-col gap-2"
              style={{ '--stagger-i': laneIdx } as React.CSSProperties}
            >
              <div className="flex items-center gap-2 px-1">
                <h2
                  className="fb-section-heading m-0 text-[13px]"
                  style={{ color: 'var(--fb-on-surface)' }}
                >
                  {lane.name}
                </h2>
                <Badge variant="default" className="tabular-nums">
                  {laneTasks.length}
                </Badge>
              </div>
              <div className="fb-card overflow-hidden">
                {laneTasks.map((task, idx) => {
                  const mod = modules.find((m) => m.id === task.module_id);
                  const taskLabels = labels.filter((l) =>
                    task.label_ids.includes(l.id),
                  );
                  const entries = timeEntries.filter((e) => e.task_id === task.id);
                  const running = entries.some((e) => e.ended_at === null);
                  const totalSecs = entries
                    .filter((e) => e.ended_at !== null)
                    .reduce((sum, e) => sum + e.seconds, 0);

                  return (
                    <div
                      key={task.id}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        openOverlay({ kind: 'task-sheet', taskId: task.id })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openOverlay({ kind: 'task-sheet', taskId: task.id });
                        }
                      }}
                      className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:opacity-95"
                      style={{
                        borderTop:
                          idx > 0
                            ? '1px solid var(--fb-divider-color, var(--fb-outline-variant))'
                            : 'none',
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span
                          className="tabular-nums w-14 shrink-0 text-xs font-medium"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {projectKey}-{task.number}
                        </span>
                        <span
                          className="truncate font-medium"
                          style={{
                            color: 'var(--fb-on-surface)',
                            textDecoration:
                              task.status === 'done' ? 'line-through' : 'none',
                          }}
                        >
                          {task.title}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {mod ? (
                          <Badge variant="outline" className="hidden sm:inline-flex">
                            {mod.name}
                          </Badge>
                        ) : null}
                        {taskLabels.slice(0, 2).map((l) => (
                          <Badge key={l.id} variant="default" className="hidden md:inline-flex">
                            {l.name}
                          </Badge>
                        ))}
                        {task.priority !== 'none' ? (
                          <Badge variant={PRIORITY_VARIANT[task.priority]}>
                            {t(`priority.${task.priority}`)}
                          </Badge>
                        ) : null}
                        {task.due_date ? (
                          <span
                            className="tabular-nums hidden w-20 text-right text-xs lg:inline-block"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {task.due_date}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (running) void stopTimer(task.id);
                            else void startTimer(task.id);
                          }}
                          className="fb-btn tabular-nums inline-flex h-6 cursor-pointer items-center gap-1 px-2 text-[11px]"
                          style={{
                            background: running
                              ? 'var(--fb-primary-container)'
                              : 'var(--fb-surface-container-high)',
                            color: running
                              ? 'var(--fb-on-primary-container)'
                              : 'var(--fb-on-surface-variant)',
                            border: '1px solid transparent',
                            borderRadius: 'var(--fb-radius-pill)',
                          }}
                          aria-label={
                            running ? t('task.stopTimer') : t('task.startTimer')
                          }
                        >
                          {running ? (
                            <Square size={9} fill="currentColor" />
                          ) : (
                            <Play size={9} />
                          )}
                          {totalSecs > 0 ? formatDurationShort(totalSecs) : null}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
