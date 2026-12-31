import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';

import { SmartTaskInput } from '@/components/SmartTaskInput';
import { paletteHex } from '@/design-system/spaceTheme';
import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { SmartTaskParseResult } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type { Project, TaskLabel } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { buildHomeUndoExecutor } from './homeUtils';

interface HomeQuickAddProps {
  projects: Project[];
  labels: TaskLabel[];
  defaultProjectId: string;
}

export function HomeQuickAdd({
  projects,
  labels,
  defaultProjectId,
}: HomeQuickAddProps) {
  const t = useT();
  const createTask = useWorkspaceStore((s) => s.createTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const specular = useSpecularHighlight<HTMLFormElement>();

  const [title, setTitle] = useState('');
  const [parsed, setParsed] = useState<SmartTaskParseResult | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [selectedProjectId, setSelectedProjectId] = useState(defaultProjectId);
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!selectedProjectId && defaultProjectId) {
      setSelectedProjectId(defaultProjectId);
    }
  }, [defaultProjectId, selectedProjectId]);

  const activeProjects = projects.filter((p) => !p.archived);
  const currentProjectId =
    activeProjects.some((p) => p.id === selectedProjectId)
      ? selectedProjectId
      : (activeProjects[0]?.id ?? '');
  const currentProject = activeProjects.find((p) => p.id === currentProjectId);
  const dotColor = currentProject
    ? (currentProject.theme_colors[0] ?? paletteHex(currentProject.color))
    : 'var(--fb-primary)';

  const expanded = focused || title.trim().length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const targetProject =
      parsed?.projectId || currentProjectId || activeProjects[0]?.id;
    if (!targetProject || !title.trim()) return;

    setSubmitting(true);
    try {
      const lanes = await api.listLanes(targetProject);
      const todoLane = lanes.find((l) => l.status === 'todo') ?? lanes[0];
      if (!todoLane) return;

      const cleanTitle = parsed?.cleanTitle || title.trim();
      const created = await createTask(todoLane.id, cleanTitle, true, false);
      if (!created) return;

      if (parsed?.priority || parsed?.dueDate) {
        await updateTask({
          ...created,
          priority: parsed.priority ?? created.priority,
          due_date: parsed.dueDate ?? created.due_date,
        });
      }

      if (parsed && parsed.labelIds.length > 0) {
        const targetLabels = await api.listLabels(targetProject);
        const validLabelIds = parsed.labelIds.filter((id) =>
          targetLabels.some((lbl) => lbl.id === id),
        );
        if (validLabelIds.length > 0) {
          await api.setTaskLabels(created.id, validLabelIds);
        }
      }

      const undoEntry = useUndoStore.getState().push({
        label: t('home.quickAddToast', { title: cleanTitle }),
        operations: [
          {
            kind: 'task-create',
            taskId: created.id,
            laneId: todoLane.id,
            title: cleanTitle,
          },
        ],
      });

      await refreshActiveProject();

      setTitle('');
      setParsed(null);
      setResetKey((k) => k + 1);

      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('home.quickAddToast', { title: cleanTitle }),
        durationMs: 7000,
        action: undoEntry
          ? {
              label: t('common.undo'),
              onClick: async () => {
                await useUndoStore
                  .getState()
                  .undoEntryById(
                    undoEntry.id,
                    buildHomeUndoExecutor(refreshActiveProject),
                  );
              },
            }
          : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      className="bento-card mx-auto w-full max-w-[1380px] p-2.5"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div
          className="flex h-9 shrink-0 items-center gap-1.5 px-2.5"
          style={{
            background: 'var(--fb-input-bg)',
            border: '1px solid var(--fb-input-border)',
            borderRadius: 'var(--fb-radius-input)',
          }}
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: dotColor }}
          />
          <select
            value={currentProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            aria-label={t('nav.projects')}
            className="fb-borderless-input h-full cursor-pointer border-0 bg-transparent text-xs font-medium outline-none"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {activeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[220px] flex-1">
          <SmartTaskInput
            value={title}
            onChange={setTitle}
            onParsedChange={setParsed}
            labels={labels}
            projects={activeProjects}
            resetToken={resetKey}
            placeholder={t('home.quickAdd')}
            ariaLabel={t('home.quickAdd')}
            showHint={false}
          />
        </div>

        <Button
          variant="primary"
          size="sm"
          type="submit"
          disabled={activeProjects.length === 0 || submitting || !title.trim()}
          className="h-9 shrink-0 px-3.5"
        >
          <Plus size={14} />
          <span>{t('common.add')}</span>
        </Button>
      </div>

      <div
        className="bento-quick-add-details"
        data-expanded={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div>
          {parsed && parsed.tokens.length === 0 ? (
            <p
              className="m-0 pt-2 pl-1 text-[11px]"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('smartAdd.hint')}
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
