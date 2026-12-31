import { useEffect, useState } from 'react';
import { FileText, Pencil, Plus, Trash2 } from 'lucide-react';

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
import type { Priority, TaskTemplate } from '@/lib/types';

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
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [editing, setEditing] = useState<TaskTemplate | null>(null);
  const [labelsDraft, setLabelsDraft] = useState('');
  const [subtasksDraft, setSubtasksDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.listTaskTemplates().then(setTemplates);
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
      const next = await api.deleteTaskTemplate(id);
      setTemplates(next);
      if (editing?.id === id) setEditing(null);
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
              <FileText size={14} />
              {t('templates.title')}
            </CardTitle>
            <CardDescription>{t('templates.desc')}</CardDescription>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => openEditor(emptyDraft())}
          >
            <Plus size={13} />
            {t('templates.new')}
          </Button>
        </div>
      </CardHeader>

      {error ? (
        <p role="alert" className="m-0 mb-3 text-xs" style={{ color: 'var(--fb-error)' }}>
          {error}
        </p>
      ) : null}

      {editing ? (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="mb-3 flex flex-col gap-3 rounded-[var(--fb-radius-control)] p-3"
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
    </Card>
  );
}
