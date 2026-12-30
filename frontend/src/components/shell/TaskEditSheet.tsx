import { useEffect, useState } from 'react';

import { Button, Input, Sheet } from '@/design-system/primitives';
import type { Priority, TaskItem } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'none', label: 'No Priority' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export function TaskEditSheet() {
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const updateTask = useWorkspaceStore((s) => s.updateTask);

  const taskId =
    activeOverlay?.kind === 'task-sheet' ? activeOverlay.taskId : null;
  const task: TaskItem | undefined = taskId
    ? tasks.find((t) => t.id === taskId)
    : undefined;
  const project = projects.find((p) => p.id === activeProjectId);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState<Priority>('none');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setNotes(task.notes);
    setPriority(task.priority);
  }, [task]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!task || !title.trim()) return;
    setSaving(true);
    const updated = await updateTask({
      ...task,
      title: title.trim(),
      notes,
      priority,
    });
    setSaving(false);
    if (updated) closeOverlay();
  };

  return (
    <Sheet
      open={Boolean(task)}
      onClose={closeOverlay}
      title={task ? `${project?.key ?? 'TASK'}-${task.number}` : 'Task'}
      description="Edit task details saved directly to SQLite"
      width="26rem"
    >
      {task ? (
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-priority"
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              Priority
            </label>
            <select
              id="task-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="fb-input h-9 px-3 text-sm"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-notes"
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              Notes
            </label>
            <textarea
              id="task-notes"
              rows={8}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write task details…"
              className="fb-input resize-y p-3 text-sm"
              style={{ color: 'var(--fb-on-surface)' }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={closeOverlay}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      ) : null}
    </Sheet>
  );
}
