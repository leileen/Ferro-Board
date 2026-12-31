import { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Sunrise,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type {
  OriginRect,
  Priority,
  Project,
  TaskItem,
  TaskLabel,
} from '@/lib/types';

import { HomeTaskRow } from './HomeTaskRow';

interface HomeOverdueBannerProps {
  overdueTasks: TaskItem[];
  affectedProjects: number;
  projectMap: Map<string, Project>;
  labelMap: Map<string, TaskLabel>;
  today: string;
  activeFocusTaskId: string | null;
  activeFocusRunning: boolean;
  onTriageDailyReview: () => void;
  onMoveAllToToday: () => Promise<void>;
  onComplete: (task: TaskItem) => void;
  onOpen: (task: TaskItem, originRect?: OriginRect) => void;
  onFocus: (task: TaskItem) => void;
  onMoveTomorrow: (task: TaskItem) => void;
  onChangePriority: (task: TaskItem, priority: Priority) => void;
  onRename: (task: TaskItem, nextTitle: string) => void;
  onBeginRename: () => void;
  onEndRename: () => void;
}

export function HomeOverdueBanner({
  overdueTasks,
  affectedProjects,
  projectMap,
  labelMap,
  today,
  activeFocusTaskId,
  activeFocusRunning,
  onTriageDailyReview,
  onMoveAllToToday,
  onComplete,
  onOpen,
  onFocus,
  onMoveTomorrow,
  onChangePriority,
  onRename,
  onBeginRename,
  onEndRename,
}: HomeOverdueBannerProps) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [movingAll, setMovingAll] = useState(false);

  if (overdueTasks.length === 0) return null;

  const handleMoveAll = async () => {
    if (movingAll) return;
    setMovingAll(true);
    try {
      await onMoveAllToToday();
    } finally {
      setMovingAll(false);
    }
  };

  return (
    <section
      aria-label={t('home.overdue')}
      className="bento-overdue-banner"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            style={{
              background: 'var(--fb-error-container)',
              color: 'var(--fb-error)',
            }}
          >
            <AlertTriangle size={14} />
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span
              className="text-xs font-semibold"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {t('home.overdue')}
            </span>
            <Badge variant="danger" className="tabular-nums text-[10px]">
              {overdueTasks.length}
            </Badge>
            <span
              className="text-[11px]"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('home.overdueSummary', { projects: affectedProjects })}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="tonal"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            onClick={onTriageDailyReview}
          >
            <Sunrise size={12} />
            <span>{t('home.overdueTriage')}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="h-7 px-2.5 text-[11px]"
            aria-expanded={expanded}
            aria-label={expanded ? t('home.overdueCollapse') : t('home.overdueExpand')}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span>
              {expanded ? t('home.overdueCollapse') : t('home.overdueExpand')}
            </span>
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </Button>
        </div>
      </div>

      {expanded ? (
        <div
          style={{
            borderTop: '1px solid var(--fb-bento-hairline)',
            background: 'color-mix(in oklab, var(--fb-bento-card-bg) 78%, transparent)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 px-4 py-2"
            style={{
              borderBottom: '1px solid var(--fb-bento-hairline)',
            }}
          >
            <span
              className="tabular-nums text-[11px] font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {overdueTasks.length} {t('home.overdue').toLowerCase()}
            </span>
            <Button
              variant="primary"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              disabled={movingAll}
              onClick={() => void handleMoveAll()}
            >
              <CalendarCheck2 size={12} />
              <span>{t('home.moveAllToToday')}</span>
            </Button>
          </div>

          <div className="bento-grouped-list">
            {overdueTasks.map((task) => {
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
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
