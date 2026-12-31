import { useState } from 'react';
import { CalendarRange, Plus, Sparkles, Trash2 } from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  Input,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import { addDaysIso, todayIso } from '@/lib/format';
import type { Cycle, Project } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface CyclesViewProps {
  project: Project;
}

export function CyclesView({ project }: CyclesViewProps) {
  const t = useT();
  const cycles = useWorkspaceStore((s) => s.cycles);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const createCycle = useWorkspaceStore((s) => s.createCycle);
  const deleteCycle = useWorkspaceStore((s) => s.deleteCycle);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const dialogOpen = activeOverlay?.kind === 'create-cycle';
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(addDaysIso(14));

  const today = todayIso();

  const cycleStatus = (cycle: Cycle) => {
    if (cycle.end_date < today) return { label: t('cycles.completed'), variant: 'success' as const };
    if (cycle.start_date > today) return { label: t('cycles.upcoming'), variant: 'outline' as const };
    return { label: t('cycles.active'), variant: 'accent' as const };
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const created = await createCycle(name.trim(), startDate, endDate);
    if (created) {
      setName('');
      closeOverlay();
    }
  };

  const unassignedTasks = tasks.filter((item) => !item.cycle_id && !item.archived_at);

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1
              className="fb-page-title m-0"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {t('cycles.title')}
            </h1>
            <p
              className="m-0 mt-0.5 text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {project.name} · {cycles.length}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => openOverlay({ kind: 'create-cycle' })}>
            <Plus size={14} />
            {t('cycles.new')}
          </Button>
        </div>

        {cycles.length === 0 ? (
          <Card variant="outlined">
            <CardDescription>{t('cycles.empty')}</CardDescription>
          </Card>
        ) : (
          <div className="flex flex-col gap-4">
            {cycles.map((cycle) => {
              const cycleTasks = tasks.filter((item) => item.cycle_id === cycle.id);
              const doneCount = cycleTasks.filter((item) => item.status === 'done').length;
              const pct =
                cycleTasks.length === 0
                  ? 0
                  : Math.round((doneCount / cycleTasks.length) * 100);
              const status = cycleStatus(cycle);

              return (
                <Card key={cycle.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <CalendarRange size={15} />
                        {cycle.name}
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </CardTitle>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="tonal"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          onClick={() =>
                            openOverlay({
                              kind: 'ai-summary',
                              projectId: project.id,
                              cycleId: cycle.id,
                            })
                          }
                        >
                          <Sparkles size={12} />
                          {t('localAi.cycleReportBtn')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={t('common.delete')}
                          onClick={() => void deleteCycle(cycle.id)}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                    <CardDescription className="tabular-nums">
                      {cycle.start_date} → {cycle.end_date} · {doneCount}/{cycleTasks.length} {t('overview.done')} ({pct}%)
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-3">
                    <div
                      className="h-2 w-full overflow-hidden rounded-full"
                      style={{ background: 'var(--fb-surface-container-highest)' }}
                    >
                      <div
                        className="h-full origin-left rounded-full transition-transform duration-200"
                        style={{
                          transform: `scaleX(${pct / 100})`,
                          background: 'var(--fb-primary)',
                        }}
                      />
                    </div>

                    {cycleTasks.length > 0 ? (
                      <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {cycleTasks.map((task) => (
                          <li
                            key={task.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                            style={{
                              background: 'var(--fb-surface-container)',
                              borderRadius: 'var(--fb-radius-input)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                openOverlay({ kind: 'task-sheet', taskId: task.id })
                              }
                              className="cursor-pointer truncate border-0 bg-transparent p-0 text-left font-medium"
                              style={{ color: 'var(--fb-on-surface)' }}
                            >
                              {project.key}-{task.number} · {task.title}
                            </button>
                            <Badge variant={task.status === 'done' ? 'success' : 'outline'}>
                              {t(`status.${task.status}`)}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {unassignedTasks.length > 0 ? (
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const target = tasks.find((item) => item.id === e.target.value);
                          if (target) {
                            void updateTask({ ...target, cycle_id: cycle.id });
                          }
                          e.target.value = '';
                        }}
                        className="fb-input h-8 w-full max-w-xs px-2.5 text-xs"
                      >
                        <option value="" disabled>
                          {t('cycles.assignTask')}
                        </option>
                        {unassignedTasks.map((item) => (
                          <option key={item.id} value={item.id}>
                            {project.key}-{item.number} · {item.title}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onClose={closeOverlay}
        title={t('cycles.new')}
        maxWidth="26rem"
      >
        <form onSubmit={(e) => void handleCreate(e)} className="flex flex-col gap-4">
          <Input
            autoFocus
            label={t('cycles.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sprint 12"
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('cycles.start')}
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
            <Input
              label={t('cycles.end')}
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeOverlay}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit">
              {t('common.create')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
