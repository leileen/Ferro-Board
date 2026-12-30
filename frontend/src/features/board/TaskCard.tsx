import { useEffect, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertTriangle, Bot, Calendar, Play, Square } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import type { BadgeVariant } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatDuration, formatDurationShort } from '@/lib/format';
import type {
  BoardPrefs,
  Module,
  Priority,
  TaskItem,
  TaskLabel,
  TimeEntry,
} from '@/lib/types';

const PRIORITY_VARIANT: Record<Priority, BadgeVariant> = {
  urgent: 'danger',
  high: 'warning',
  medium: 'accent',
  low: 'default',
  none: 'outline',
};

interface TaskCardProps {
  task: TaskItem;
  projectKey: string;
  labels: TaskLabel[];
  module: Module | undefined;
  blocked: boolean;
  timeEntries: TimeEntry[];
  prefs: BoardPrefs;
  dragId: string;
  staggerIndex?: number;
  onOpen: () => void;
  onToggleTimer: () => void;
  isOverlay?: boolean;
}

export function TaskCard({
  task,
  projectKey,
  labels,
  module,
  blocked,
  timeEntries,
  prefs,
  dragId,
  staggerIndex = 0,
  onOpen,
  onToggleTimer,
  isOverlay = false,
}: TaskCardProps) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: dragId, disabled: isOverlay });

  const activeEntry = timeEntries.find((e) => e.ended_at === null);
  const completedSeconds = timeEntries
    .filter((e) => e.ended_at !== null)
    .reduce((sum, e) => sum + e.seconds, 0);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!activeEntry) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeEntry]);

  const elapsedLive = activeEntry
    ? Math.max(0, Math.floor((now - activeEntry.started_at) / 1000))
    : 0;

  const taskLabels = labels.filter((l) => task.label_ids.includes(l.id));
  const compact = prefs.density === 'compact';

  const outerStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
    cursor: isOverlay ? 'grabbing' : 'grab',
  };

  const innerStyle: React.CSSProperties | undefined = isOverlay
    ? undefined
    : ({ '--stagger-i': staggerIndex } as React.CSSProperties);

  return (
    <div
      ref={setNodeRef}
      style={outerStyle}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="select-none rounded-[var(--fb-radius-card)] focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <div
        style={innerStyle}
        className={`fb-card fb-card-interactive group ${isOverlay ? '' : 'fb-stagger-item'} ${compact ? 'p-2.5' : 'p-3.5'}`}
      >
        {/* Header row: Task ID + Priority + Live Timer */}
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {prefs.showTaskId ? (
              <span
                className="tabular-nums shrink-0 text-[11px]"
                style={{
                  color: 'var(--fb-on-surface-variant)',
                  fontWeight: 'var(--fb-weight-label, 600)',
                }}
              >
                {projectKey}-{task.number}
              </span>
            ) : null}
            {prefs.showPriority && task.priority !== 'none' ? (
              <Badge
                variant={PRIORITY_VARIANT[task.priority]}
                className="px-2 py-0 text-[10px]"
              >
                {t(`priority.${task.priority}`)}
              </Badge>
            ) : null}
          </div>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleTimer();
            }}
            title={activeEntry ? t('task.stopTimer') : t('task.startTimer')}
            aria-label={activeEntry ? t('task.stopTimer') : t('task.startTimer')}
            className={`fb-btn tabular-nums inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 px-1.5 text-[10px] font-medium ${
              activeEntry
                ? 'opacity-100'
                : 'opacity-65 group-hover:opacity-100 focus:opacity-100'
            }`}
            style={{
              background: activeEntry
                ? 'var(--fb-primary-container)'
                : 'var(--fb-surface-container-highest)',
              color: activeEntry
                ? 'var(--fb-on-primary-container)'
                : 'var(--fb-on-surface-variant)',
              border: '1px solid transparent',
              borderRadius: 'var(--fb-radius-pill)',
            }}
          >
            {activeEntry ? <Square size={8} fill="currentColor" /> : <Play size={8} />}
            {activeEntry
              ? formatDuration(elapsedLive)
              : completedSeconds > 0
                ? formatDurationShort(completedSeconds)
                : null}
          </button>
        </div>

        {/* Title */}
        <p
          className={`m-0 leading-snug ${compact ? 'text-xs' : 'text-[13.5px]'}`}
          style={{
            color: 'var(--fb-on-surface)',
            fontWeight: 'var(--fb-weight-label, 600)',
            textDecoration: task.status === 'done' ? 'line-through' : 'none',
            opacity: task.status === 'done' ? 0.68 : 1,
          }}
        >
          {task.title}
        </p>

        {/* Meta badges */}
        {(prefs.showLabels && taskLabels.length > 0) ||
        (prefs.showModule && module) ||
        (prefs.showDueDate && task.due_date) ||
        blocked ||
        task.agent ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {blocked ? (
              <Badge variant="danger" className="gap-1 px-2 py-0 text-[10px]">
                <AlertTriangle size={10} />
                {t('board.blocked')}
              </Badge>
            ) : null}

            {task.agent ? (
              <Badge
                variant={task.agent_session === 'blocked' ? 'danger' : 'accent'}
                className="gap-1 px-2 py-0 text-[10px]"
              >
                <Bot size={10} />
                {task.agent}
              </Badge>
            ) : null}

            {prefs.showModule && module ? (
              <Badge variant="outline" className="px-2 py-0 text-[10px]">
                {module.name}
              </Badge>
            ) : null}

            {prefs.showLabels
              ? taskLabels.map((label) => (
                  <Badge key={label.id} variant="default" className="px-2 py-0 text-[10px]">
                    {label.name}
                  </Badge>
                ))
              : null}

            {prefs.showDueDate && task.due_date ? (
              <span
                className="tabular-nums inline-flex items-center gap-1 text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                <Calendar size={10} />
                {task.due_date}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
