import { useMemo, useState } from 'react';
import { Check, Plus, RotateCcw, Sunrise } from 'lucide-react';

import { SmartTaskInput } from '@/components/SmartTaskInput';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  RollingNumber,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { useT, type TranslationKey } from '@/i18n';
import { addDaysIso, todayIso } from '@/lib/format';
import type { SmartTaskParseResult } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type { TaskItem } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

type HomeMode = 'day' | 'week' | 'focus' | 'cards';

export function HomeView() {
  const t = useT();
  const projects = useWorkspaceStore((s) => s.projects);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const createTask = useWorkspaceStore((s) => s.createTask);
  const setTaskStatus = useWorkspaceStore((s) => s.setTaskStatus);
  const lastUndo = useWorkspaceStore((s) => s.lastUndo);
  const runUndo = useWorkspaceStore((s) => s.runUndo);
  const clearUndo = useWorkspaceStore((s) => s.clearUndo);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const profile = useSettingsStore((s) => s.profile);

  const [mode, setMode] = useState<HomeMode>('day');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickParsed, setQuickParsed] = useState<SmartTaskParseResult | null>(null);
  const [quickResetKey, setQuickResetKey] = useState(0);
  const [quickProjectId, setQuickProjectId] = useState(
    activeProjectId ?? projects[0]?.id ?? '',
  );
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const labels = useWorkspaceStore((s) => s.labels);

  const today = todayIso();
  const weekEnd = addDaysIso(7);
  const hour = new Date().getHours();
  const greetingKey: TranslationKey =
    hour >= 5 && hour < 12
      ? 'home.greeting.morning'
      : hour >= 12 && hour < 18
        ? 'home.greeting.afternoon'
        : 'home.greeting.evening';
  const displayName = profile.displayName.trim();
  const greeting = displayName
    ? `${t(greetingKey)}, ${displayName}`
    : t(greetingKey);
  const fieldLabelKey = `workField.${profile.workField}` as TranslationKey;
  const fieldHintKey = `workField.${profile.workField}.hint` as TranslationKey;

  const openTasks = useMemo(
    () => allTasks.filter((item) => item.status !== 'done' && !item.archived_at),
    [allTasks],
  );

  const overdue = useMemo(
    () => openTasks.filter((item) => item.due_date && item.due_date < today),
    [openTasks, today],
  );
  const dueToday = useMemo(
    () => openTasks.filter((item) => item.due_date === today),
    [openTasks, today],
  );
  const dueWeek = useMemo(
    () =>
      openTasks.filter(
        (item) => item.due_date && item.due_date >= today && item.due_date <= weekEnd,
      ),
    [openTasks, today, weekEnd],
  );
  const inProgress = useMemo(
    () => openTasks.filter((item) => item.status === 'doing'),
    [openTasks],
  );
  const focusList = useMemo(
    () =>
      [...openTasks]
        .filter(
          (item) =>
            item.priority === 'urgent' ||
            item.priority === 'high' ||
            item.status === 'doing' ||
            (item.due_date && item.due_date <= today),
        )
        .slice(0, 8),
    [openTasks, today],
  );

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject =
      quickParsed?.projectId || quickProjectId || projects[0]?.id;
    if (!targetProject || !quickTitle.trim()) return;
    const lanes = await api.listLanes(targetProject);
    const todoLane = lanes.find((l) => l.status === 'todo') ?? lanes[0];
    if (!todoLane) return;
    const cleanTitle = quickParsed?.cleanTitle || quickTitle.trim();
    const created = await createTask(todoLane.id, cleanTitle, true, true);
    if (created) {
      if (quickParsed?.priority || quickParsed?.dueDate) {
        await updateTask({
          ...created,
          priority: quickParsed.priority ?? created.priority,
          due_date: quickParsed.dueDate ?? created.due_date,
        });
      }
      if (quickParsed && quickParsed.labelIds.length > 0) {
        await api.setTaskLabels(created.id, quickParsed.labelIds);
      }
      setQuickTitle('');
      setQuickParsed(null);
      setQuickResetKey((k) => k + 1);
    }
  };

  const openTaskSheet = (task: TaskItem) => {
    void selectProject(task.project_id).then(() => {
      openOverlay({ kind: 'task-sheet', taskId: task.id });
    });
  };

  const renderTaskRow = (task: TaskItem) => {
    const proj = projectMap.get(task.project_id);
    return (
      <div
        key={task.id}
        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
        style={{
          background: 'var(--fb-card-bg)',
          border: '1px solid var(--fb-card-border)',
          borderRadius: 'var(--fb-radius-input)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={() => void setTaskStatus(task.id, 'done', true)}
            aria-label={`Mark ${task.title} done`}
            className="fb-btn flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full"
            style={{
              background: 'transparent',
              border: '1px solid var(--fb-outline)',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            <Check size={11} className="fb-check-draw" />
          </button>
          <button
            type="button"
            onClick={() => openTaskSheet(task)}
            className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-xs font-medium"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {task.title}
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {proj ? (
            <Badge variant="outline" className="tabular-nums text-[10px]">
              {proj.key}-{task.number}
            </Badge>
          ) : null}
          {task.due_date ? (
            <span
              className="tabular-nums text-[10px]"
              style={{
                color:
                  task.due_date < today
                    ? 'var(--fb-error)'
                    : 'var(--fb-on-surface-variant)',
              }}
            >
              {task.due_date}
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1
              className="fb-page-title m-0"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {greeting}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <p
                className="tabular-nums m-0 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {today} · {openTasks.length} {t('overview.open')}
              </p>
              <Badge variant="accent" dot className="text-[10px]">
                {t(fieldLabelKey)}
              </Badge>
              <span
                className="hidden text-[11px] sm:inline"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t(fieldHintKey)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="tonal"
              size="sm"
              onClick={() => openOverlay({ kind: 'daily-review' })}
            >
              <Sunrise size={14} />
              {t('dailyReview.openBtn')}
            </Button>
            <Tabs value={mode} onValueChange={(v) => setMode(v as HomeMode)}>
              <TabsList>
                <TabsTrigger value="day">{t('home.mode.day')}</TabsTrigger>
                <TabsTrigger value="week">{t('home.mode.week')}</TabsTrigger>
                <TabsTrigger value="focus">{t('home.mode.focus')}</TabsTrigger>
                <TabsTrigger value="cards">{t('home.mode.cards')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        {/* Quick-Add bar + Undo */}
        <form
          onSubmit={(e) => void handleQuickAdd(e)}
          className="flex flex-wrap items-start gap-2"
        >
          <select
            value={quickProjectId || projects[0]?.id || ''}
            onChange={(e) => setQuickProjectId(e.target.value)}
            className="fb-input h-9 px-2.5 text-xs"
            aria-label="Project"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="min-w-[220px] flex-1">
            <SmartTaskInput
              value={quickTitle}
              onChange={setQuickTitle}
              onParsedChange={setQuickParsed}
              labels={labels}
              projects={projects}
              resetToken={quickResetKey}
              placeholder={t('home.quickAdd')}
              showHint
            />
          </div>
          <Button variant="primary" size="sm" type="submit" disabled={projects.length === 0} className="h-9">
            <Plus size={14} />
            {t('common.add')}
          </Button>
        </form>

        {lastUndo ? (
          <div
            className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
            style={{
              background: 'var(--fb-secondary-container)',
              color: 'var(--fb-on-secondary-container)',
              borderRadius: 'var(--fb-radius-input)',
            }}
          >
            <span>{lastUndo.label}</span>
            <div className="flex items-center gap-1.5">
              <Button variant="tonal" size="sm" className="h-6 px-2 text-[11px]" onClick={() => void runUndo()}>
                <RotateCcw size={11} />
                {t('common.undo')}
              </Button>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={clearUndo}>
                {t('common.dismiss')}
              </Button>
            </div>
          </div>
        ) : null}

        {mode === 'day' ? (
          <div className="flex flex-col gap-4">
            {overdue.length > 0 ? (
              <section className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="m-0 text-xs font-semibold" style={{ color: 'var(--fb-error)' }}>
                    {t('home.overdue')}
                  </h2>
                  <Badge variant="danger" className="tabular-nums">{overdue.length}</Badge>
                </div>
                {overdue.map(renderTaskRow)}
              </section>
            ) : null}

            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <h2 className="m-0 text-xs font-semibold">{t('home.dueToday')}</h2>
                <Badge variant="accent" className="tabular-nums">{dueToday.length}</Badge>
              </div>
              {dueToday.length === 0 ? (
                <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('home.nothing')}
                </p>
              ) : (
                dueToday.map(renderTaskRow)
              )}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <h2 className="m-0 text-xs font-semibold">{t('home.inProgress')}</h2>
                <Badge variant="warning" className="tabular-nums">{inProgress.length}</Badge>
              </div>
              {inProgress.map(renderTaskRow)}
            </section>
          </div>
        ) : mode === 'week' ? (
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-xs font-semibold">{t('home.dueThisWeek')}</h2>
            {dueWeek.length === 0 ? (
              <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('home.nothing')}
              </p>
            ) : (
              dueWeek.map(renderTaskRow)
            )}
          </div>
        ) : mode === 'focus' ? (
          <div className="flex flex-col gap-2">
            {focusList.length === 0 ? (
              <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('home.nothing')}
              </p>
            ) : (
              focusList.map(renderTaskRow)
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="mb-0">
                <CardDescription>{t('home.overdue')}</CardDescription>
                <p className="tabular-nums m-0 text-2xl font-bold leading-tight" style={{ color: 'var(--fb-on-surface)' }}>
                  <RollingNumber value={overdue.length} />
                </p>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="mb-0">
                <CardDescription>{t('home.dueToday')}</CardDescription>
                <p className="tabular-nums m-0 text-2xl font-bold leading-tight" style={{ color: 'var(--fb-on-surface)' }}>
                  <RollingNumber value={dueToday.length} />
                </p>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="mb-0">
                <CardDescription>{t('home.dueThisWeek')}</CardDescription>
                <p className="tabular-nums m-0 text-2xl font-bold leading-tight" style={{ color: 'var(--fb-on-surface)' }}>
                  <RollingNumber value={dueWeek.length} />
                </p>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="mb-0">
                <CardDescription>{t('home.inProgress')}</CardDescription>
                <p className="tabular-nums m-0 text-2xl font-bold leading-tight" style={{ color: 'var(--fb-on-surface)' }}>
                  <RollingNumber value={inProgress.length} />
                </p>
              </CardHeader>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
