import { memo, useEffect, useRef, useState } from 'react';
import { CalendarPlus, Check, Flag, Pause, Play } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import { AgentPulsePill } from '@/features/mcp-hub/AgentPulsePill';
import { useT } from '@/i18n';
import type {
  OriginRect,
  Priority,
  Project,
  TaskItem,
  TaskLabel,
} from '@/lib/types';

import { PRIORITY_CYCLE, PRIORITY_DOT_COLOR } from './homeUtils';

interface HomeTaskRowProps {
  task: TaskItem;
  project: Project | undefined;
  labels: TaskLabel[];
  today: string;
  isFocusing: boolean;
  onComplete: (task: TaskItem) => void;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onFocus: (task: TaskItem) => void;
  onMoveTomorrow: (task: TaskItem) => void;
  onChangePriority: (task: TaskItem, priority: Priority) => void;
  onRename: (task: TaskItem, nextTitle: string) => void;
  onBeginRename?: () => void;
  onEndRename?: () => void;
}

export const HomeTaskRow = memo(function HomeTaskRow({
  task,
  project,
  labels,
  today,
  isFocusing,
  onComplete,
  onOpen,
  onFocus,
  onMoveTomorrow,
  onChangePriority,
  onRename,
  onBeginRename,
  onEndRename,
}: HomeTaskRowProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [completing, setCompleting] = useState(false);
  const composingRef = useRef(false);
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing) {
      setDraftTitle(task.title);
    }
  }, [editing, task.title]);

  const startEdit = () => {
    setDraftTitle(task.title);
    setEditing(true);
    onBeginRename?.();
  };

  const stopEdit = () => {
    setEditing(false);
    onEndRename?.();
  };

  const commitEdit = () => {
    const trimmed = draftTitle.trim();
    stopEdit();
    if (trimmed && trimmed !== task.title) {
      onRename(task, trimmed);
    }
  };

  const projectColor = project
    ? (project.theme_colors[0] ?? paletteHex(project.color))
    : 'var(--fb-primary)';
  const isOverdue = Boolean(
    task.due_date && task.due_date.slice(0, 10) < today,
  );
  const visibleLabels = labels.slice(0, 2);

  const handleOpen = () => {
    const r = rowRef.current?.getBoundingClientRect();
    onOpen(
      task,
      r
        ? { left: r.left, top: r.top, width: r.width, height: r.height }
        : undefined,
    );
  };

  const handleCyclePriority = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = PRIORITY_CYCLE.indexOf(task.priority);
    const next = PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length];
    onChangePriority(task, next);
  };

  const handleCompleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCompleting(true);
    window.setTimeout(() => {
      onComplete(task);
    }, 150);
  };

  return (
    <div
      ref={rowRef}
      className="bento-task-row flex min-h-[44px] items-center gap-2.5 px-3.5 py-2 text-xs"
    >
      {/* Circular checkbox with SVG stroke-dashoffset check draw */}
      <button
        type="button"
        onClick={handleCompleteClick}
        aria-label={t('home.markDone', { title: task.title })}
        className="fb-btn flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full p-0"
        style={{
          background: completing ? 'var(--fb-primary)' : 'transparent',
          border: completing
            ? '1px solid var(--fb-primary)'
            : '1.5px solid var(--fb-outline)',
          color: completing
            ? 'var(--fb-on-primary)'
            : 'var(--fb-on-surface-variant)',
        }}
      >
        <Check
          size={11}
          strokeWidth={2.5}
          className={completing ? 'fb-check-draw opacity-100' : 'opacity-0 transition-opacity hover:opacity-100'}
        />
      </button>

      {/* Project color dot right next to title */}
      <span
        aria-hidden="true"
        title={project?.name}
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: projectColor }}
      />

      {/* Title / inline rename input */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {editing ? (
          <input
            autoFocus
            value={draftTitle}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              setDraftTitle(e.currentTarget.value);
            }}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || composingRef.current) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                stopEdit();
              }
            }}
            aria-label={t('task.title')}
            className="fb-input h-7 w-full px-2 text-xs font-medium"
          />
        ) : (
          <button
            type="button"
            onClick={handleOpen}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startEdit();
            }}
            onKeyDown={(e) => {
              if (e.key === 'F2') {
                e.preventDefault();
                e.stopPropagation();
                startEdit();
              }
            }}
            title={t('card.inlineEditHint')}
            className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[12.5px] font-medium"
            style={{
              color: 'var(--fb-on-surface)',
              textDecoration: completing ? 'line-through' : 'none',
              opacity: completing ? 0.65 : 1,
            }}
          >
            {task.title}
          </button>
        )}
        <AgentPulsePill taskId={task.id} />

        {/* Label pills (compact, desktop) */}
        {!editing && visibleLabels.length > 0 ? (
          <div className="hidden shrink-0 items-center gap-1 md:flex">
            {visibleLabels.map((lbl) => (
              <span
                key={lbl.id}
                className="inline-flex max-w-[96px] items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  background: `color-mix(in oklab, ${lbl.color || '#64748b'} 16%, transparent)`,
                  color: 'var(--fb-on-surface-variant)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: lbl.color || '#64748b' }}
                />
                <span className="truncate">{lbl.name}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* Right metadata (fades cleanly under hover overlay with zero layout shift) */}
      <div className="bento-row-meta flex shrink-0 items-center gap-2">
        {task.priority !== 'none' ? (
          <span
            aria-label={t(`priority.${task.priority}`)}
            title={t(`priority.${task.priority}`)}
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: PRIORITY_DOT_COLOR[task.priority] }}
          />
        ) : null}
        {project ? (
          <span
            className="tabular-nums text-[10.5px] font-medium"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {project.key}-{task.number}
          </span>
        ) : null}
        {task.due_date ? (
          <span
            className="tabular-nums w-[72px] text-right text-[10.5px]"
            style={{
              color: isOverdue
                ? 'var(--fb-error)'
                : 'var(--fb-on-surface-variant)',
              fontWeight: isOverdue ? 600 : 400,
            }}
          >
            {task.due_date.slice(0, 10)}
          </span>
        ) : null}
      </div>

      {/* Hover / Focus-Within inline action overlay (Zero Layout Shift) */}
      {!editing ? (
        <div
          className="bento-row-actions flex items-center gap-1 rounded-full px-1.5 py-0.5"
          style={{
            background: 'var(--fb-overlay-bg, var(--fb-card-bg))',
            border: '1px solid var(--fb-outline-variant)',
            boxShadow: 'var(--fb-shadow-card)',
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocus(task);
            }}
            title={isFocusing ? t('focus.pause') : t('home.focusBtn')}
            aria-label={isFocusing ? t('focus.pause') : t('home.focusBtn')}
            className="fb-btn inline-flex h-6 cursor-pointer items-center gap-1 border-0 bg-transparent px-2 text-[10.5px] font-medium whitespace-nowrap"
            style={{
              color: isFocusing ? 'var(--fb-primary)' : 'var(--fb-on-surface)',
              borderRadius: 'var(--fb-radius-pill)',
            }}
          >
            {isFocusing ? <Pause size={10} /> : <Play size={10} fill="currentColor" />}
            <span>{isFocusing ? t('home.focusingBtn') : t('home.focusBtn')}</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMoveTomorrow(task);
            }}
            title={t('home.tomorrow')}
            aria-label={t('home.tomorrow')}
            className="fb-btn inline-flex h-6 cursor-pointer items-center gap-1 border-0 bg-transparent px-2 text-[10.5px] font-medium whitespace-nowrap"
            style={{
              color: 'var(--fb-on-surface-variant)',
              borderRadius: 'var(--fb-radius-pill)',
            }}
          >
            <CalendarPlus size={10} />
            <span className="hidden sm:inline">{t('home.tomorrow')}</span>
          </button>

          <button
            type="button"
            onClick={handleCyclePriority}
            title={t('card.quickPriority')}
            aria-label={t('card.quickPriority')}
            className="fb-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
            style={{
              color:
                task.priority !== 'none'
                  ? PRIORITY_DOT_COLOR[task.priority]
                  : 'var(--fb-on-surface-variant)',
              borderRadius: 'var(--fb-radius-pill)',
            }}
          >
            <Flag size={10} />
          </button>
        </div>
      ) : null}
    </div>
  );
});
