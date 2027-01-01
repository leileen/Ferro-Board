import { useEffect, useState } from 'react';
import { FileText, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { Priority, ProjectTemplate, TaskTemplate } from '@/lib/types';

const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

function emptyDraft(): TaskTemplate {
  return {
    id: '',
    name: '',
    descriptionMarkdown: '',
    defaultPriority: 'none',
    defaultLabels: [],
    defaultSubtasks: [],
    builtIn: false,
  };
}

export function TemplatesSettingsPanel({
  onStatus,
}: {
  onStatus?: (msg: string | null) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<'task' | 'project'>('task');
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [projectTemplates, setProjectTemplates] = useState<ProjectTemplate[]>([]);
  const [editing, setEditing] = useState<TaskTemplate | null>(null);
  const [labelsDraft, setLabelsDraft] = useState('');
  const [subtasksDraft, setSubtasksDraft] = useState('');
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projLabels, setProjLabels] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.listTaskTemplates().then(setTemplates);
    void api.listProjectTemplates().then(setProjectTemplates);
  }, []);

  const openEditor = (tpl: TaskTemplate) => {
    setEditing({ ...tpl });
    setLabelsDraft(tpl.defaultLabels.join(', '));
    setSubtasksDraft(tpl.defaultSubtasks.join('\n'));
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    setError(null);
    try {
      const next = await api.saveTaskTemplate({
        ...editing,
        name: editing.name.trim(),
        defaultLabels: labelsDraft
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        defaultSubtasks: subtasksDraft
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setTemplates(next);
      setEditing(null);
      onStatus?.(`Saved template "${editing.name.trim()}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setTemplates(await api.deleteTaskTemplate(id));
      if (editing?.id === id) setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddProjectTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim()) return;
    setError(null);
    try {
      const next = await api.saveProjectTemplate({
        id: '',
        name: projName.trim(),
        description: projDesc.trim(),
        icon: 'folder',
        color: '#5856D6',
        lanes: [
          { name: 'Backlog', status: 'backlog' },
          { name: 'To Do', status: 'todo' },
          { name: 'In Progress', status: 'doing' },
          { name: 'Done', status: 'done' },
        ],
        labels: projLabels
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name, color: 'blue' })),
        automationNames: [],
        builtIn: false,
      });
      setProjectTemplates(next);
      setProjName('');
      setProjDesc('');
      setProjLabels('');
      onStatus?.(t('templates.projectSaved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteProjectTemplate = async (id: string) => {
    try {
      setProjectTemplates(await api.deleteProjectTemplate(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card>
      <CardHeader className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              {mode === 'task' ? <FileText size={14} /> : <FolderKanban size={14} />}
              {t('templates.title')}
            </CardTitle>
            <CardDescription>{t('templates.desc')}</CardDescription>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant={mode === 'task' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMode('task')}
            >
              {t('templates.tabTask')}
            </Button>
            <Button
              variant={mode === 'project' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMode('project')}
            >
              {t('templates.tabProject')}
            </Button>
            {mode === 'task' ? (
              <Button variant="tonal" size="sm" onClick={() => openEditor(emptyDraft())}>
                <Plus size={13} />
                {t('templates.new')}
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>

      {error ? (
        <p role="alert" className="m-0 mb-3 text-xs" style={{ color: 'var(--fb-error)' }}>
          {error}
        </p>
      ) : null}

      {mode === 'task' ? (
        <>
          {editing ? (
            <form
              onSubmit={(e) => void handleSave(e)}
              className="mb-3 flex flex-col gap-3 rounded-[var(--fb-radius-card)] p-3"
              style={{
                background: 'var(--fb-surface-container)',
                border: '1px solid var(--fb-primary)',
              }}
            >
              <Input
                label={t('templates.name')}
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                required
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="tpl-priority"
                    className="text-xs font-medium"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('templates.priority')}
                  </label>
                  <select
                    id="tpl-priority"
                    value={editing.defaultPriority}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        defaultPriority: e.target.value as Priority,
                      })
                    }
                    className="fb-input h-9 px-2.5 text-xs"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {t(`priority.${p}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <Input
                  label={t('templates.labels')}
                  value={labelsDraft}
                  onChange={(e) => setLabelsDraft(e.target.value)}
                  placeholder="bug, backend"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="tpl-markdown"
                  className="text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('templates.markdown')}
                </label>
                <textarea
                  id="tpl-markdown"
                  rows={4}
                  value={editing.descriptionMarkdown}
                  onChange={(e) =>
                    setEditing({ ...editing, descriptionMarkdown: e.target.value })
                  }
                  className="fb-input p-2.5 font-mono text-xs"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="tpl-subtasks"
                  className="text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('templates.subtasks')}
                </label>
                <textarea
                  id="tpl-subtasks"
                  rows={3}
                  value={subtasksDraft}
                  onChange={(e) => setSubtasksDraft(e.target.value)}
                  className="fb-input p-2.5 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                  {t('common.cancel')}
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  {t('templates.saveBtn')}
                </Button>
              </div>
            </form>
          ) : null}

          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {templates.map((tpl) => (
              <li
                key={tpl.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{tpl.name}</span>
                    {tpl.builtIn ? (
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                        {t('templates.builtIn')}
                      </Badge>
                    ) : null}
                  </div>
                  <p
                    className="m-0 mt-0.5 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('templates.previewHint', {
                      priority: t(`priority.${tpl.defaultPriority}`),
                      count: tpl.defaultSubtasks.length,
                    })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Edit template"
                    onClick={() => openEditor(tpl)}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={t('common.delete')}
                    onClick={() => void handleDelete(tpl.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {projectTemplates.map((pt) => (
              <li
                key={pt.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: pt.color || 'var(--fb-primary)' }} />
                    <span className="font-semibold">{pt.name}</span>
                    {pt.builtIn ? (
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                        {t('templates.builtIn')}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="m-0 mt-0.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {pt.description} · {pt.lanes.length} lanes · {pt.labels.length} labels
                  </p>
                </div>
                {!pt.builtIn ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={t('common.delete')}
                    onClick={() => void handleDeleteProjectTemplate(pt.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>

          <form
            onSubmit={(e) => void handleAddProjectTemplate(e)}
            className="flex flex-col gap-2 rounded-[var(--fb-radius-input)] p-3"
            style={{ background: 'var(--fb-surface-container)' }}
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                label={t('templates.name')}
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="e.g. Client Campaign"
                required
              />
              <Input
                label={t('templates.labels')}
                value={projLabels}
                onChange={(e) => setProjLabels(e.target.value)}
                placeholder="design, copy, review"
              />
            </div>
            <Input
              label={t('templates.projectDescLabel')}
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder={t('templates.projectDescPlaceholder')}
            />
            <div className="flex justify-end">
              <Button variant="primary" size="sm" type="submit">
                <Plus size={13} />
                {t('templates.saveBtn')}
              </Button>
            </div>
          </form>
        </div>
      )}
    </Card>
  );
}
