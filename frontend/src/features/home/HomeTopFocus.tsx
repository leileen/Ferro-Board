import { Pause, Pin, Play, Sparkles } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { useT, type TranslationKey } from '@/i18n';
import { formatDurationShort } from '@/lib/format';
import type { OriginRect, Project, TaskItem } from '@/lib/types';
import { useFocusStore } from '@/stores/useFocusStore';

import { PRIORITY_DOT_COLOR } from './homeUtils';

interface TopFocusCardProps {
  task: TaskItem;
  project: Project | undefined;
  today: string;
  pinned: boolean;
  isFocusing: boolean;
  loggedSeconds: number;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onFocusToggle: (task: TaskItem) => void;
  onTogglePin: (taskId: string) => void;
}

function TopFocusCard({
  task,
  project,
  today,
  pinned,
  isFocusing,
  loggedSeconds,
  onOpen,
  onFocusToggle,
  onTogglePin,
}: TopFocusCardProps) {
  const t = useT();
  const specular = useSpecularHighlight<HTMLElement>();
  const stripeColor = project
    ? (project.theme_colors[0] ?? paletteHex(project.color))
    : 'var(--fb-primary)';
  const isOverdue = Boolean(
    task.due_date && task.due_date.slice(0, 10) < today,
  );

  return (
    <article
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      className="bento-card flex min-w-0 flex-col justify-between gap-3 overflow-hidden p-3.5 pl-4"
      style={{
        boxShadow: isFocusing
          ? '0 0 0 1.5px var(--fb-primary), var(--fb-bento-shadow)'
          : undefined,
      }}
    >
      {/* Left vertical project color stripe */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3.5px]"
        style={{ background: stripeColor }}
      />

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {project ? (
              <span
                className="tabular-nums text-[10.5px] font-semibold"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {project.key}-{task.number}
              </span>
            ) : null}
            {task.priority !== 'none' ? (
              <span
                aria-label={t(`priority.${task.priority}`)}
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: PRIORITY_DOT_COLOR[task.priority] }}
              />
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(task.id)}
            aria-label={pinned ? t('home.unpinFocus') : t('home.pinFocus')}
            title={pinned ? t('home.unpinFocus') : t('home.pinFocus')}
            aria-pressed={pinned}
            className="fb-btn flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0"
            style={{
              color: pinned
                ? 'var(--fb-primary)'
                : 'var(--fb-on-surface-variant)',
              opacity: pinned ? 1 : 0.65,
            }}
          >
            <Pin size={11} fill={pinned ? 'currentColor' : 'none'} />
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            const card = e.currentTarget.closest('article');
            const r = card?.getBoundingClientRect();
            onOpen(
              task,
              r
                ? { left: r.left, top: r.top, width: r.width, height: r.height }
                : undefined,
            );
          }}
          className="line-clamp-2 cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold leading-snug"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {task.title}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span
          className="tabular-nums truncate text-[10.5px]"
          style={{
            color: isOverdue
              ? 'var(--fb-error)'
              : 'var(--fb-on-surface-variant)',
          }}
        >
          {loggedSeconds > 0
            ? formatDurationShort(loggedSeconds)
            : task.due_date
              ? task.due_date.slice(0, 10)
              : t(`status.${task.status}` as TranslationKey)}
        </span>

        <button
          type="button"
          onClick={() => onFocusToggle(task)}
          className="fb-btn inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 border-0 px-2.5 text-[10.5px] font-semibold whitespace-nowrap"
          style={{
            borderRadius: 'var(--fb-radius-pill)',
            background: isFocusing
              ? 'var(--fb-primary)'
              : 'var(--fb-primary-container)',
            color: isFocusing
              ? 'var(--fb-on-primary)'
              : 'var(--fb-on-primary-container)',
          }}
        >
          {isFocusing ? (
            <Pause size={10} />
          ) : (
            <Play size={10} fill="currentColor" />
          )}
          <span>{isFocusing ? t('home.focusingBtn') : t('home.focusBtn')}</span>
        </button>
      </div>
    </article>
  );
}

interface HomeTopFocusProps {
  tasks: TaskItem[];
  projectMap: Map<string, Project>;
  today: string;
  pinnedIds: ReadonlySet<string>;
  taskSecondsMap: Map<string, number>;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onTogglePin: (taskId: string) => void;
}

export function HomeTopFocus({
  tasks,
  projectMap,
  today,
  pinnedIds,
  taskSecondsMap,
  onOpen,
  onTogglePin,
}: HomeTopFocusProps) {
  const t = useT();
  // Subscribe strictly to taskId & status (NEVER remainingSeconds) to stay immune to 1s timer ticks.
  const activeTaskId = useFocusStore((s) => s.taskId);
  const activeStatus = useFocusStore((s) => s.status);

  if (tasks.length === 0) return null;

  const handleFocusToggle = (task: TaskItem) => {
    const store = useFocusStore.getState();
    if (store.taskId === task.id && store.status === 'running') {
      store.pause();
    } else if (store.taskId === task.id && store.status === 'paused') {
      store.resume();
    } else {
      store.start(task.id);
    }
  };

  return (
    <section aria-label={t('home.topFocus')} className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 px-1">
        <Sparkles size={13} style={{ color: 'var(--fb-primary)' }} />
        <h2
          className="fb-section-heading m-0 text-xs"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {t('home.topFocus')}
        </h2>
      </div>

      <div className="fb-top-focus-grid">
        {tasks.map((task) => (
          <TopFocusCard
            key={task.id}
            task={task}
            project={projectMap.get(task.project_id)}
            today={today}
            pinned={pinnedIds.has(task.id)}
            isFocusing={activeStatus === 'running' && activeTaskId === task.id}
            loggedSeconds={taskSecondsMap.get(task.id) ?? 0}
            onOpen={onOpen}
            onFocusToggle={handleFocusToggle}
            onTogglePin={onTogglePin}
          />
        ))}
      </div>
    </section>
  );
}
