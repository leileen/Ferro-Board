import { Check, Pause, Play } from 'lucide-react';

import { paletteHex } from '@/design-system/spaceTheme';
import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Badge } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type {
  OriginRect,
  Priority,
  Project,
  TaskItem,
  TaskLabel,
} from '@/lib/types';

import { HomeTaskRow } from './HomeTaskRow';
import {
  PRIORITY_DOT_COLOR,
  type HomeMode,
  type WeekDayGroup,
} from './homeUtils';

interface BentoTaskGridCardProps {
  task: TaskItem;
  project: Project | undefined;
  labels: TaskLabel[];
  today: string;
  isFocusing: boolean;
  onComplete: (task: TaskItem) => void;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onFocus: (task: TaskItem) => void;
}

function BentoTaskGridCard({
  task,
  project,
  labels,
  today,
  isFocusing,
  onComplete,
  onOpen,
  onFocus,
}: BentoTaskGridCardProps) {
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
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3.5px]"
        style={{ background: stripeColor }}
      />

      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={() => onComplete(task)}
          aria-label={t('home.markDone', { title: task.title })}
          className="fb-btn mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full p-0"
          style={{
            background: 'transparent',
            border: '1.5px solid var(--fb-outline)',
            color: 'var(--fb-on-surface-variant)',
          }}
        >
          <Check size={11} className="opacity-0 transition-opacity hover:opacity-100" />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={(e) => {
              const card = e.currentTarget.closest('article');
              const r = card?.getBoundingClientRect();
              onOpen(
                task,
                r
                  ? {
                      left: r.left,
                      top: r.top,
                      width: r.width,
                      height: r.height,
                    }
                  : undefined,
              );
            }}
            className="line-clamp-2 cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold leading-snug"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {task.title}
          </button>

          {labels.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {labels.slice(0, 2).map((lbl) => (
                <span
                  key={lbl.id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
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
                  {lbl.name}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pl-7">
        <div className="flex items-center gap-2">
          {task.priority !== 'none' ? (
            <span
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
              className="tabular-nums text-[10.5px]"
              style={{
                color: isOverdue
                  ? 'var(--fb-error)'
                  : 'var(--fb-on-surface-variant)',
              }}
            >
              {task.due_date.slice(0, 10)}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onFocus(task)}
          className="fb-btn inline-flex h-6 cursor-pointer items-center gap-1 border-0 px-2 text-[10.5px] font-medium"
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

interface HomeTaskListProps {
  mode: HomeMode;
  todaySection: TaskItem[];
  upcomingSection: TaskItem[];
  focusQueue: TaskItem[];
  weekGroups: WeekDayGroup[];
  cardsTasks: TaskItem[];
  projectMap: Map<string, Project>;
  labelMap: Map<string, TaskLabel>;
  today: string;
  locale: string;
  activeFocusTaskId: string | null;
  activeFocusRunning: boolean;
  onComplete: (task: TaskItem) => void;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onFocus: (task: TaskItem) => void;
  onMoveTomorrow: (task: TaskItem) => void;
  onChangePriority: (task: TaskItem, priority: Priority) => void;
  onRename: (task: TaskItem, nextTitle: string) => void;
  onBeginRename: () => void;
  onEndRename: () => void;
}

export function HomeTaskList({
  mode,
  todaySection,
  upcomingSection,
  focusQueue,
  weekGroups,
  cardsTasks,
  projectMap,
  labelMap,
  today,
  locale,
  activeFocusTaskId,
  activeFocusRunning,
  onComplete,
  onOpen,
  onFocus,
  onMoveTomorrow,
  onChangePriority,
  onRename,
  onBeginRename,
  onEndRename,
}: HomeTaskListProps) {
  const t = useT();
  const specular = useSpecularHighlight<HTMLElement>();

  const renderRow = (task: TaskItem) => {
    const rowLabels = task.label_ids
      .map((id) => labelMap.get(id))
      .filter((lbl): lbl is TaskLabel => Boolean(lbl));
    return (
      <HomeTaskRow
        key={task.id}
        task={task}
        project={projectMap.get(task.project_id)}
        labels={rowLabels}
        today={today}
        isFocusing={activeFocusRunning && activeFocusTaskId === task.id}
        onComplete={onComplete}
        onOpen={onOpen}
        onFocus={onFocus}
        onMoveTomorrow={onMoveTomorrow}
        onChangePriority={onChangePriority}
        onRename={onRename}
        onBeginRename={onBeginRename}
        onEndRename={onEndRename}
      />
    );
  };

  if (mode === 'cards') {
    if (cardsTasks.length === 0) {
      return (
        <div className="bento-card p-8 text-center text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
          {t('home.nothing')}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {cardsTasks.map((task) => {
          const rowLabels = task.label_ids
            .map((id) => labelMap.get(id))
            .filter((lbl): lbl is TaskLabel => Boolean(lbl));
          return (
            <BentoTaskGridCard
              key={task.id}
              task={task}
              project={projectMap.get(task.project_id)}
              labels={rowLabels}
              today={today}
              isFocusing={activeFocusRunning && activeFocusTaskId === task.id}
              onComplete={onComplete}
              onOpen={onOpen}
              onFocus={onFocus}
            />
          );
        })}
      </div>
    );
  }

  const renderSubHeader = (title: string, count: number, first = false) => (
    <div
      className="flex items-center justify-between gap-2 px-3.5 py-2"
      style={{
        borderTop: first ? 'none' : '1px solid var(--fb-bento-hairline)',
        borderBottom: '1px solid var(--fb-bento-hairline)',
        background: 'color-mix(in oklab, var(--fb-state-hover) 55%, transparent)',
      }}
    >
      <span
        className="fb-section-heading text-[11px]"
        style={{ color: 'var(--fb-on-surface-variant)' }}
      >
        {title}
      </span>
      <Badge variant="default" className="tabular-nums px-1.5 py-0 text-[10px]">
        {count}
      </Badge>
    </div>
  );

  if (mode === 'focus') {
    return (
      <section
        onPointerMove={specular.onPointerMove}
        onPointerLeave={specular.onPointerLeave}
        className="bento-card bento-grouped-list"
      >
        {renderSubHeader(t('home.focusQueue'), focusQueue.length, true)}
        {focusQueue.length === 0 ? (
          <p
            className="m-0 px-4 py-6 text-center text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('home.nothing')}
          </p>
        ) : (
          focusQueue.map(renderRow)
        )}
      </section>
    );
  }

  if (mode === 'week') {
    return (
      <section
        onPointerMove={specular.onPointerMove}
        onPointerLeave={specular.onPointerLeave}
        className="bento-card bento-grouped-list"
      >
        {weekGroups.length === 0 ? (
          <p
            className="m-0 px-4 py-6 text-center text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('home.weekEmpty')}
          </p>
        ) : (
          weekGroups.map((group, idx) => {
            const label = group.isToday
              ? `${t('home.todaySection')} · ${group.date}`
              : `${new Date(`${group.date}T00:00:00`).toLocaleDateString(
                  locale === 'vi' ? 'vi-VN' : 'en-US',
                  { weekday: 'short', day: 'numeric', month: 'short' },
                )} · ${group.date}`;
            return (
              <div key={group.date}>
                {renderSubHeader(label, group.tasks.length, idx === 0)}
                {group.tasks.map(renderRow)}
              </div>
            );
          })
        )}
      </section>
    );
  }

  // Default: 'day' mode — ONE unified grouped island containing Today & Upcoming
  const nothingDay = todaySection.length === 0 && upcomingSection.length === 0;
  return (
    <section
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      className="bento-card bento-grouped-list"
    >
      {nothingDay ? (
        <p
          className="m-0 px-4 py-6 text-center text-xs"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {t('home.nothing')}
        </p>
      ) : (
        <>
          {todaySection.length > 0 ? (
            <div>
              {renderSubHeader(t('home.todaySection'), todaySection.length, true)}
              {todaySection.map(renderRow)}
            </div>
          ) : null}
          {upcomingSection.length > 0 ? (
            <div>
              {renderSubHeader(
                t('home.upcomingSection'),
                upcomingSection.length,
                todaySection.length === 0,
              )}
              {upcomingSection.map(renderRow)}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
