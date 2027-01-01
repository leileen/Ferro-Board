import { memo, useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  Flag,
  Play,
  Repeat,
  Square,
} from 'lucide-react';

import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Badge } from '@/design-system/primitives';
import type { BadgeVariant } from '@/design-system/primitives';
import { CustomFieldBadges } from '@/features/custom-fields/CustomFieldBadges';
import { AgentPulsePill } from '@/features/mcp-hub/AgentPulsePill';
import { useT } from '@/i18n';
import { addDaysIso, formatDuration, formatDurationShort, todayIso } from '@/lib/format';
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

const PRIORITY_CYCLE: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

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
  selected?: boolean;
  focused?: boolean;
  isInlineEditing?: boolean;
  onStartInlineEdit?: () => void;
  onCommitInlineEdit?: (nextTitle: string) => void;
  onCancelInlineEdit?: () => void;
  onQuickPriorityChange?: (priority: Priority) => void;
  onQuickDueDateChange?: (dueDate: string | null) => void;
  onOpen: (event: React.MouseEvent | React.KeyboardEvent, originEl?: HTMLElement | null) => void;
  onToggleSelect?: () => void;
  onToggleTimer: () => void;
  isOverlay?: boolean;
  isRecurring?: boolean;
}

export const TaskCard = memo(function TaskCard({
  task,
  projectKey,
  labels,
  module,
  blocked,
  timeEntries,
  prefs,
  dragId,
  staggerIndex = 0,
  selected = false,
  focused = false,
  isInlineEditing = false,
  onStartInlineEdit,
  onCommitInlineEdit,
  onCancelInlineEdit,
  onQuickPriorityChange,
  onQuickDueDateChange,
  onOpen,
  onToggleSelect,
  onToggleTimer,
  isOverlay = false,
  isRecurring = false,
}: TaskCardProps) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: dragId, disabled: isOverlay || isInlineEditing });

  const activeEntry = timeEntries.find((e) => e.ended_at === null);
  const completedSeconds = timeEntries
    .filter((e) => e.ended_at !== null)
    .reduce((sum, e) => sum + e.seconds, 0);

  const [now, setNow] = useState(() => Date.now());
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [dueMenuOpen, setDueMenuOpen] = useState(false);
  const composingRef = useRef(false);
  const cardInnerRef = useRef<HTMLDivElement>(null);
  const specular = useSpecularHighlight<HTMLDivElement>();

  useEffect(() => {
    if (isInlineEditing) {
      setDraftTitle(task.title);
    }
  }, [isInlineEditing, task.title]);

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
    cursor: isOverlay ? 'grabbing' : isInlineEditing ? 'text' : 'grab',
  };

  const innerStyle: React.CSSProperties = {
    ...(isOverlay ? {} : ({ '--stagger-i': staggerIndex } as React.CSSProperties)),
    ...(selected
      ? {
          borderColor: 'var(--fb-primary)',
          boxShadow: '0 0 0 2px var(--fb-primary), var(--fb-shadow-elevated)',
          background: 'color-mix(in oklab, var(--fb-primary-container) 38%, var(--fb-card-bg))',
        }
      : focused
        ? {
            borderColor: 'var(--fb-primary)',
            boxShadow: '0 0 0 2px var(--fb-focus-ring-soft), var(--fb-shadow-card)',
          }
        : {}),
  };

  const handleCyclePriority = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onQuickPriorityChange) return;
    const idx = PRIORITY_CYCLE.indexOf(task.priority);
    const next = PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length];
    onQuickPriorityChange(next);
  };

  const commitTitle = () => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== task.title) {
      onCommitInlineEdit?.(trimmed);
    } else {
      onCancelInlineEdit?.();
    }
  };

  return (
    <div
      ref={setNodeRef}
      data-task-id={isOverlay ? undefined : task.id}
      data-selected={selected ? 'true' : undefined}
      style={outerStyle}
      {...(isInlineEditing ? {} : attributes)}
      {...(isInlineEditing ? {} : listeners)}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if (isInlineEditing) return;
        onOpen(e, cardInnerRef.current);
      }}
      onKeyDown={(e) => {
        if (isInlineEditing) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(e, cardInnerRef.current);
        }
      }}
      onMouseLeave={() => {
        if (dueMenuOpen) setDueMenuOpen(false);
      }}
      className="select-none rounded-[var(--fb-radius-card)] focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <div
        ref={cardInnerRef}
        onPointerMove={isOverlay ? undefined : specular.onPointerMove}
        onPointerLeave={isOverlay ? undefined : specular.onPointerLeave}
        style={innerStyle}
        className={`fb-card fb-card-interactive group relative ${isOverlay ? '' : 'fb-stagger-item'} ${compact ? 'p-2.5' : 'p-3.5'}`}
      >
        {/* Absolute hover / focus-within quick actions bar (zero height shift) */}
        {!isOverlay && !isInlineEditing ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute top-1.5 right-1.5 z-20 flex items-center gap-0.5 px-1 py-0.5 transition-opacity ${
              dueMenuOpen || activeEntry
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
            style={{
              background: 'var(--fb-overlay-bg, var(--fb-card-bg))',
              border: '1px solid var(--fb-outline-variant)',
              borderRadius: 'var(--fb-radius-pill)',
              boxShadow: 'var(--fb-shadow-card)',
            }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleTimer();
              }}
              title={activeEntry ? t('task.stopTimer') : t('task.startTimer')}
              aria-label={activeEntry ? t('task.stopTimer') : t('task.startTimer')}
              className="fb-btn tabular-nums inline-flex h-5 cursor-pointer items-center gap-1 border-0 bg-transparent px-1.5 text-[10px] font-medium"
              style={{
                color: activeEntry ? 'var(--fb-primary)' : 'var(--fb-on-surface-variant)',
                borderRadius: 'var(--fb-radius-pill)',
              }}
            >
              {activeEntry ? <Square size={8} fill="currentColor" /> : <Play size={8} />}
              {activeEntry ? formatDuration(elapsedLive) : null}
            </button>

            {onQuickPriorityChange ? (
              <button
                type="button"
                onClick={handleCyclePriority}
                title={t('card.quickPriority')}
                aria-label={t('card.quickPriority')}
                className="fb-btn inline-flex h-5 w-5 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
                style={{
                  color:
                    task.priority === 'urgent'
                      ? 'var(--fb-error)'
                      : task.priority === 'high'
                        ? '#d97706'
                        : 'var(--fb-on-surface-variant)',
                  borderRadius: 'var(--fb-radius-pill)',
                }}
              >
                <Flag size={10} />
              </button>
            ) : null}

            {onQuickDueDateChange ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDueMenuOpen((prev) => !prev);
                  }}
                  title={t('card.quickDue')}
                  aria-label={t('card.quickDue')}
                  className="fb-btn inline-flex h-5 w-5 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
                  style={{
                    color: task.due_date ? 'var(--fb-primary)' : 'var(--fb-on-surface-variant)',
                    borderRadius: 'var(--fb-radius-pill)',
                  }}
                >
                  <Calendar size={10} />
                </button>
                {dueMenuOpen ? (
                  <div
                    className="absolute top-6 right-0 z-30 flex min-w-[104px] flex-col gap-0.5 p-1"
                    style={{
                      background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
                      border: '1px solid var(--fb-outline-variant)',
                      borderRadius: 'var(--fb-radius-input)',
                      boxShadow: 'var(--fb-shadow-elevated)',
                    }}
                  >
                    {[
                      { label: t('quickCapture.today'), value: todayIso() },
                      { label: t('quickCapture.tomorrow'), value: addDaysIso(1) },
                      { label: t('quickCapture.nextWeek'), value: addDaysIso(7) },
                      { label: t('quickCapture.clearDate'), value: null },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDueMenuOpen(false);
                          onQuickDueDateChange(opt.value);
                        }}
                        className="fb-btn w-full cursor-pointer border-0 bg-transparent px-2 py-1 text-left text-[10px] hover:bg-black/5"
                        style={{
                          color: 'var(--fb-on-surface)',
                          borderRadius: 'var(--fb-radius-badge)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Header row: Select checkbox + Task ID + Priority + passive timer badge */}
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {onToggleSelect && !isOverlay ? (
              <button
                type="button"
                aria-label={t('bulk.selectTask', { title: task.title })}
                aria-pressed={selected}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect();
                }}
                className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border p-0 transition-opacity ${
                  selected
                    ? 'opacity-100'
                    : 'opacity-35 group-hover:opacity-100 focus:opacity-100'
                }`}
                style={{
                  background: selected ? 'var(--fb-primary)' : 'transparent',
                  borderColor: selected ? 'var(--fb-primary)' : 'var(--fb-outline)',
                  color: 'var(--fb-on-primary)',
                }}
              >
                {selected ? <Check size={10} strokeWidth={3} className="fb-check-draw" /> : null}
              </button>
            ) : null}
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

          {completedSeconds > 0 && !activeEntry ? (
            <span
              className="tabular-nums shrink-0 text-[10px] opacity-75 transition-opacity group-hover:opacity-0"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {formatDurationShort(completedSeconds)}
            </span>
          ) : null}
        </div>

        {/* Title (supports Double-click / F2 inline rename with IME guard) */}
        {isInlineEditing ? (
          <input
            autoFocus
            value={draftTitle}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              setDraftTitle(e.currentTarget.value);
            }}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || composingRef.current) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTitle();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancelInlineEdit?.();
              }
            }}
            aria-label={t('task.title')}
            className="fb-input h-7 w-full px-2 text-xs font-semibold"
          />
        ) : (
          <p
            onDoubleClick={(e) => {
              if (!onStartInlineEdit || isOverlay) return;
              e.stopPropagation();
              onStartInlineEdit();
            }}
            title={onStartInlineEdit && !isOverlay ? t('card.inlineEditHint') : undefined}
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
        )}

        <CustomFieldBadges taskId={task.id} />
        <div className="mt-1 empty:hidden">
          <AgentPulsePill taskId={task.id} />
        </div>

        {/* Meta badges */}
        {(prefs.showLabels && taskLabels.length > 0) ||
        (prefs.showModule && module) ||
        (prefs.showDueDate && task.due_date) ||
        blocked ||
        isRecurring ||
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
                {isRecurring ? (
                  <Repeat size={10} aria-label="Recurring task" />
                ) : null}
              </span>
            ) : isRecurring ? (
              <span
                className="inline-flex items-center"
                style={{ color: 'var(--fb-on-surface-variant)' }}
                title="Recurring task"
              >
                <Repeat size={10} aria-label="Recurring task" />
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});
