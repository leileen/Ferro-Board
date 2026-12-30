import { lazy, Suspense, useEffect, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  Archive,
  Clock,
  ExternalLink,
  FolderOpen,
  GitCommitHorizontal,
  History,
  Paperclip,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Square,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react';

import {
  Badge,
  Button,
  Input,
  Sheet,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import {
  formatBytes,
  formatDuration,
  formatDurationShort,
  formatTimestamp,
  parseDurationInput,
} from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  Attachment,
  CommitDetails,
  Priority,
  TaskChange,
  TaskItem,
  TaskKind,
  TimeEntry,
} from '@/lib/types';
import {
  useBoardPrefsStore,
  useProjectBoardPrefs,
} from '@/stores/useBoardPrefsStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const MarkdownEditor = lazy(() =>
  import('./MarkdownEditor').then((m) => ({ default: m.MarkdownEditor })),
);

const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];
const KINDS: TaskKind[] = ['task', 'feature', 'improvement', 'bug'];

export function TaskDetailPanel() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const lanes = useWorkspaceStore((s) => s.lanes);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const labels = useWorkspaceStore((s) => s.labels);
  const modules = useWorkspaceStore((s) => s.modules);
  const cycles = useWorkspaceStore((s) => s.cycles);
  const pins = useWorkspaceStore((s) => s.pins);
  const timeEntries = useWorkspaceStore((s) => s.timeEntries);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const moveTask = useWorkspaceStore((s) => s.moveTask);
  const setTaskLabels = useWorkspaceStore((s) => s.setTaskLabels);
  const archiveTask = useWorkspaceStore((s) => s.archiveTask);
  const deleteTask = useWorkspaceStore((s) => s.deleteTask);
  const pinItem = useWorkspaceStore((s) => s.pinItem);
  const unpinItem = useWorkspaceStore((s) => s.unpinItem);
  const startTimer = useWorkspaceStore((s) => s.startTimer);
  const stopTimer = useWorkspaceStore((s) => s.stopTimer);
  const logTime = useWorkspaceStore((s) => s.logTime);
  const deleteTimeEntry = useWorkspaceStore((s) => s.deleteTimeEntry);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);

  const prefs = useProjectBoardPrefs(activeProjectId);
  const updateForProject = useBoardPrefsStore((s) => s.updateForProject);

  const taskId =
    activeOverlay?.kind === 'task-sheet' ? activeOverlay.taskId : null;
  const task: TaskItem | undefined = taskId
    ? tasks.find((item) => item.id === taskId)
    : undefined;
  const project = projects.find((p) => p.id === activeProjectId);
  const isPinned = Boolean(
    task && pins.some((p) => p.kind === 'task' && p.item_id === task.id),
  );

  const [tab, setTab] = useState('details');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState<Priority>('none');
  const [kind, setKind] = useState<TaskKind>('task');
  const [dueDate, setDueDate] = useState('');
  const [cycleId, setCycleId] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [commitInput, setCommitInput] = useState('');
  const [commitInfo, setCommitInfo] = useState<CommitDetails | null>(null);
  const [saving, setSaving] = useState(false);

  const [subtasks, setSubtasks] = useState<TaskItem[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [history, setHistory] = useState<TaskChange[]>([]);
  const [durationInput, setDurationInput] = useState('');
  const [timeNote, setTimeNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const taskTimeEntries: TimeEntry[] = task
    ? timeEntries.filter((e) => e.task_id === task.id)
    : [];
  const runningEntry = taskTimeEntries.find((e) => e.ended_at === null);
  const totalLoggedSeconds =
    taskTimeEntries
      .filter((e) => e.ended_at !== null)
      .reduce((sum, e) => sum + e.seconds, 0) +
    (runningEntry
      ? Math.max(0, Math.floor((now - runningEntry.started_at) / 1000))
      : 0);

  useEffect(() => {
    if (!runningEntry) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningEntry]);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setNotes(task.notes);
    setPriority(task.priority);
    setKind(task.kind);
    setDueDate(task.due_date ?? '');
    setCycleId(task.cycle_id ?? '');
    setModuleId(task.module_id ?? '');
    setCommitInput(task.commit_id ?? '');
    setCommitInfo(null);
    setLocalError(null);

    void Promise.all([
      api.listSubtasks(task.id),
      api.listAttachments(task.id),
      api.listTaskHistory(task.id),
    ]).then(([subs, atts, hist]) => {
      setSubtasks(subs);
      setAttachments(atts);
      setHistory(hist);
    });
  }, [task?.id]);

  // Isolated Tauri OS File Drop (completely separate from @dnd-kit)
  useEffect(() => {
    if (!task || !api.isTauri()) return;
    let unlisten: (() => void) | undefined;
    try {
      const webview = getCurrentWebview();
      void webview
        .onDragDropEvent((event) => {
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setIsFileDragOver(true);
          } else if (event.payload.type === 'leave') {
            setIsFileDragOver(false);
          } else if (event.payload.type === 'drop') {
            setIsFileDragOver(false);
            const paths = event.payload.paths;
            void (async () => {
              for (const p of paths) {
                try {
                  await api.addAttachment(task.id, p);
                } catch (err) {
                  setLocalError(err instanceof Error ? err.message : String(err));
                }
              }
              setAttachments(await api.listAttachments(task.id));
              setHistory(await api.listTaskHistory(task.id));
            })();
          }
        })
        .then((fn) => {
          unlisten = fn;
        });
    } catch {
      // Ignore outside Tauri runtime
    }
    return () => {
      unlisten?.();
    };
  }, [task?.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !title.trim()) return;
    setSaving(true);
    setLocalError(null);
    const updated = await updateTask({
      ...task,
      title: title.trim(),
      notes,
      priority,
      kind,
      due_date: dueDate.trim() || null,
      cycle_id: cycleId || null,
      module_id: moduleId || null,
    });
    setSaving(false);
    if (updated) {
      setHistory(await api.listTaskHistory(task.id));
    }
  };

  const handleResolveCommit = async () => {
    if (!task || !project || !commitInput.trim()) return;
    setLocalError(null);
    try {
      const resolved = await api.resolveCommit(project.id, commitInput.trim());
      await updateTask({
        ...task,
        commit_id: resolved.id,
        commit_date: resolved.timestamp,
      });
      const details = await api.commitDetails(project.id, resolved.id);
      setCommitInfo(details);
      setCommitInput(resolved.id);
      setHistory(await api.listTaskHistory(task.id));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleLabel = async (labelId: string) => {
    if (!task) return;
    const exists = task.label_ids.includes(labelId);
    const next = exists
      ? task.label_ids.filter((id) => id !== labelId)
      : [...task.label_ids, labelId];
    await setTaskLabels(task.id, next);
    setHistory(await api.listTaskHistory(task.id));
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newSubtask.trim()) return;
    try {
      const created = await api.createTaskWithParent(
        task.lane_id,
        newSubtask.trim(),
        task.id,
        false,
      );
      setSubtasks((prev) => [...prev, created]);
      setNewSubtask('');
      await refreshActiveProject();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePickAttachment = async () => {
    if (!task) return;
    const filePath = await api.pickFile();
    if (!filePath) return;
    try {
      await api.addAttachment(task.id, filePath);
      setAttachments(await api.listAttachments(task.id));
      setHistory(await api.listTaskHistory(task.id));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveAttachment = async (attId: string) => {
    if (!task) return;
    await api.removeAttachment(attId);
    setAttachments(await api.listAttachments(task.id));
    setHistory(await api.listTaskHistory(task.id));
  };

  const handleLogManualTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task) return;
    const secs = parseDurationInput(durationInput);
    if (!secs) {
      setLocalError('Enter a valid duration like 30m or 1h 15m.');
      return;
    }
    setLocalError(null);
    await logTime(task.id, secs, timeNote.trim());
    setDurationInput('');
    setTimeNote('');
  };

  const handleRestoreChange = async (seq: number) => {
    if (!task || seq <= 0) return;
    try {
      await api.restoreChange(`t${seq}`);
      await refreshActiveProject();
      setHistory(await api.listTaskHistory(task.id));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Sheet
      open={Boolean(task)}
      onClose={closeOverlay}
      title={task ? `${project?.key ?? 'TASK'}-${task.number}` : 'Task'}
      description={task ? task.title : undefined}
      width="34rem"
    >
      {task ? (
        <div className="flex flex-col gap-4">
          {/* Quick action strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                variant={runningEntry ? 'primary' : 'tonal'}
                size="sm"
                className="tabular-nums"
                onClick={() =>
                  runningEntry
                    ? void stopTimer(task.id)
                    : void startTimer(task.id)
                }
              >
                {runningEntry ? (
                  <Square size={12} fill="currentColor" />
                ) : (
                  <Play size={12} />
                )}
                {runningEntry
                  ? formatDuration(
                      Math.max(
                        0,
                        Math.floor((now - runningEntry.started_at) / 1000),
                      ),
                    )
                  : t('task.startTimer')}
              </Button>
              <Button
                variant="tonal"
                size="sm"
                onClick={() =>
                  openOverlay({ kind: 'focus-mode', taskId: task.id })
                }
              >
                <Timer size={13} />
                {t('focus.open')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  isPinned
                    ? void unpinItem('task', task.id)
                    : void pinItem('task', task.id)
                }
              >
                {isPinned ? <PinOff size={13} /> : <Pin size={13} />}
                {isPinned ? t('task.unpin') : t('task.pin')}
              </Button>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('common.archive')}
                onClick={() => {
                  void archiveTask(task.id, true);
                  closeOverlay();
                }}
              >
                <Archive size={14} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('common.delete')}
                onClick={() => {
                  void deleteTask(task.id);
                  closeOverlay();
                }}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>

          {localError ? (
            <div
              role="alert"
              className="px-3 py-2 text-xs"
              style={{
                background: 'var(--fb-error-container)',
                color: 'var(--fb-on-error-container)',
                borderRadius: 'var(--fb-radius-control)',
              }}
            >
              {localError}
            </div>
          ) : null}

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-full overflow-x-auto">
              <TabsTrigger value="details">{t('task.details')}</TabsTrigger>
              <TabsTrigger value="subtasks">
                {t('task.subtasks')} ({subtasks.length})
              </TabsTrigger>
              <TabsTrigger value="attachments">
                {t('task.attachments')} ({attachments.length})
              </TabsTrigger>
              <TabsTrigger value="time">{t('task.time')}</TabsTrigger>
              <TabsTrigger value="history">{t('task.history')}</TabsTrigger>
            </TabsList>

            {/* Details */}
            <TabsContent value="details">
              <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-3.5">
                <Input
                  label={t('task.title')}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onFocus={() => beginMutation('text-edit')}
                  onBlur={() => endMutation('text-edit')}
                  required
                />

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="td-lane"
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.lane')}
                    </label>
                    <select
                      id="td-lane"
                      value={task.lane_id}
                      onChange={(e) => void moveTask(task.id, e.target.value, 0)}
                      className="fb-input h-9 px-2.5 text-xs"
                    >
                      {lanes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="td-priority"
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.priority')}
                    </label>
                    <select
                      id="td-priority"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as Priority)}
                      className="fb-input h-9 px-2.5 text-xs"
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {t(`priority.${p}`)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="td-kind"
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.type')}
                    </label>
                    <select
                      id="td-kind"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as TaskKind)}
                      className="fb-input h-9 px-2.5 text-xs"
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {t(`kind.${k}`)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Input
                    label={t('task.dueDate')}
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="td-cycle"
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.cycle')}
                    </label>
                    <select
                      id="td-cycle"
                      value={cycleId}
                      onChange={(e) => setCycleId(e.target.value)}
                      className="fb-input h-9 px-2.5 text-xs"
                    >
                      <option value="">{t('common.none')}</option>
                      {cycles.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="td-module"
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.module')}
                    </label>
                    <select
                      id="td-module"
                      value={moduleId}
                      onChange={(e) => setModuleId(e.target.value)}
                      className="fb-input h-9 px-2.5 text-xs"
                    >
                      <option value="">{t('common.none')}</option>
                      {modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Labels */}
                {labels.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.labels')}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {labels.map((label) => {
                        const selected = task.label_ids.includes(label.id);
                        return (
                          <button
                            key={label.id}
                            type="button"
                            onClick={() => void handleToggleLabel(label.id)}
                            className="fb-btn cursor-pointer px-2.5 py-1 text-xs font-medium"
                            style={{
                              background: selected
                                ? 'var(--fb-primary-container)'
                                : 'var(--fb-surface-container-high)',
                              color: selected
                                ? 'var(--fb-on-primary-container)'
                                : 'var(--fb-on-surface-variant)',
                              border: selected
                                ? '1px solid var(--fb-primary)'
                                : '1px solid transparent',
                            }}
                          >
                            {label.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* IME-Safe Markdown Editor */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.notes')}
                    </span>
                    {activeProjectId ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() =>
                          updateForProject(activeProjectId, {
                            liveMarkdownPreview: !prefs.liveMarkdownPreview,
                          })
                        }
                      >
                        {prefs.liveMarkdownPreview
                          ? t('task.notesRaw')
                          : t('task.notesLive')}
                      </Button>
                    ) : null}
                  </div>
                  <Suspense
                    fallback={
                      <div
                        className="flex min-h-[180px] items-center justify-center text-xs"
                        style={{
                          background: 'var(--fb-input-bg)',
                          border: '1px solid var(--fb-input-border)',
                          borderRadius: 'var(--fb-radius-input)',
                          color: 'var(--fb-on-surface-variant)',
                        }}
                      >
                        {t('common.loading')}
                      </div>
                    }
                  >
                    <MarkdownEditor
                      value={notes}
                      livePreview={prefs.liveMarkdownPreview}
                      onChange={setNotes}
                      onFocusChange={(focused) =>
                        focused
                          ? beginMutation('text-edit')
                          : endMutation('text-edit')
                      }
                    />
                  </Suspense>
                </div>

                {/* Git Commit Link */}
                <div className="flex flex-col gap-2 pt-1">
                  <label
                    htmlFor="td-commit"
                    className="flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    <GitCommitHorizontal size={13} />
                    {t('task.gitCommit')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="td-commit"
                      value={commitInput}
                      onChange={(e) => setCommitInput(e.target.value)}
                      placeholder={t('task.gitCommitPlaceholder')}
                      className="fb-input h-8 flex-1 px-2.5 text-xs font-mono"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleResolveCommit()}
                    >
                      {t('task.gitResolve')}
                    </Button>
                  </div>
                  {commitInfo ? (
                    <div
                      className="flex flex-col gap-1.5 p-3 text-xs"
                      style={{
                        background: 'var(--fb-surface-container)',
                        borderRadius: 'var(--fb-radius-input)',
                      }}
                    >
                      <pre className="m-0 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                        {commitInfo.text}
                      </pre>
                      {commitInfo.github_url ? (
                        <a
                          href={commitInfo.github_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium"
                          style={{ color: 'var(--fb-primary)' }}
                        >
                          <ExternalLink size={12} />
                          {t('task.gitLink')}
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="primary" type="submit" disabled={saving}>
                    {saving ? t('common.saving') : t('task.saveChanges')}
                  </Button>
                </div>
              </form>
            </TabsContent>

            {/* Subtasks */}
            <TabsContent value="subtasks">
              <div className="flex flex-col gap-3">
                <form onSubmit={(e) => void handleAddSubtask(e)} className="flex gap-2">
                  <input
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    placeholder={t('task.subtaskPlaceholder')}
                    className="fb-input h-9 flex-1 px-3 text-xs"
                  />
                  <Button variant="primary" size="sm" type="submit">
                    <Plus size={14} />
                    {t('common.add')}
                  </Button>
                </form>

                {subtasks.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                        Progress
                      </span>
                      <span className="tabular-nums font-semibold">
                        {subtasks.filter((s) => s.status === 'done').length}/{subtasks.length} (
                        {Math.round(
                          (subtasks.filter((s) => s.status === 'done').length /
                            subtasks.length) *
                            100,
                        )}
                        %)
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full"
                      style={{ background: 'var(--fb-surface-container-highest)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.round(
                            (subtasks.filter((s) => s.status === 'done').length /
                              subtasks.length) *
                              100,
                          )}%`,
                          background: 'var(--fb-success)',
                        }}
                      />
                    </div>
                  </div>
                ) : null}

                {subtasks.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {t('task.noSubtasks')}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {subtasks.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        style={{
                          background: 'var(--fb-surface-container)',
                          borderRadius: 'var(--fb-radius-input)',
                        }}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={sub.status === 'done'}
                            aria-label={`Toggle subtask ${sub.title}`}
                            onChange={(e) => {
                              const nextStatus = e.target.checked ? 'done' : 'todo';
                              void api.setTaskStatus(sub.id, nextStatus).then((updated) => {
                                setSubtasks((prev) =>
                                  prev.map((item) =>
                                    item.id === updated.id ? updated : item,
                                  ),
                                );
                                void refreshActiveProject();
                              });
                            }}
                            className="h-4 w-4 shrink-0 cursor-pointer"
                            style={{ accentColor: 'var(--fb-primary)' }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              openOverlay({ kind: 'task-sheet', taskId: sub.id })
                            }
                            className="cursor-pointer truncate border-0 bg-transparent p-0 text-left font-medium"
                            style={{
                              color: 'var(--fb-on-surface)',
                              textDecoration:
                                sub.status === 'done' ? 'line-through' : 'none',
                              opacity: sub.status === 'done' ? 0.65 : 1,
                            }}
                          >
                            {project?.key}-{sub.number} · {sub.title}
                          </button>
                        </div>
                        <Badge variant={sub.status === 'done' ? 'success' : 'outline'}>
                          {t(`status.${sub.status}`)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </TabsContent>

            {/* Attachments (OS File Drop zone isolated from @dnd-kit) */}
            <TabsContent value="attachments">
              <div className="flex flex-col gap-3">
                <div
                  className="flex flex-col items-center justify-center gap-2 p-5 text-center transition-colors"
                  style={{
                    border: `2px dashed ${isFileDragOver ? 'var(--fb-primary)' : 'var(--fb-outline-variant)'}`,
                    borderRadius: 'var(--fb-radius-card)',
                    background: isFileDragOver
                      ? 'var(--fb-primary-container)'
                      : 'var(--fb-surface-container-low)',
                  }}
                >
                  <Upload size={18} style={{ color: 'var(--fb-on-surface-variant)' }} />
                  <p
                    className="m-0 text-xs"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('task.dropFiles')}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handlePickAttachment()}
                  >
                    <Paperclip size={13} />
                    {t('task.attachFile')}
                  </Button>
                </div>

                {attachments.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {t('task.noAttachments')}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        style={{
                          background: 'var(--fb-surface-container)',
                          borderRadius: 'var(--fb-radius-input)',
                        }}
                      >
                        <div className="min-w-0">
                          <p
                            className="m-0 truncate font-medium"
                            style={{ color: 'var(--fb-on-surface)' }}
                          >
                            {att.filename}
                          </p>
                          <p
                            className="tabular-nums m-0 text-[10px]"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {formatBytes(att.size_bytes)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t('common.open')}
                            onClick={() => void api.openAttachment(att.id)}
                          >
                            <ExternalLink size={12} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t('common.reveal')}
                            onClick={() =>
                              void api
                                .attachmentPath(att.id)
                                .then((p) => api.revealPath(p))
                            }
                          >
                            <FolderOpen size={12} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t('common.remove')}
                            onClick={() => void handleRemoveAttachment(att.id)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </TabsContent>

            {/* Time Tracking */}
            <TabsContent value="time">
              <div className="flex flex-col gap-3">
                <div
                  className="flex items-center justify-between p-3"
                  style={{
                    background: 'var(--fb-surface-container)',
                    borderRadius: 'var(--fb-radius-card)',
                  }}
                >
                  <div>
                    <p
                      className="m-0 text-[11px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {t('task.totalTime')}
                    </p>
                    <p
                      className="tabular-nums m-0 text-lg font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {formatDuration(totalLoggedSeconds)}
                    </p>
                  </div>
                  <Button
                    variant={runningEntry ? 'destructive' : 'primary'}
                    size="sm"
                    onClick={() =>
                      runningEntry
                        ? void stopTimer(task.id)
                        : void startTimer(task.id)
                    }
                  >
                    <Clock size={13} />
                    {runningEntry ? t('task.stopTimer') : t('task.startTimer')}
                  </Button>
                </div>

                <form
                  onSubmit={(e) => void handleLogManualTime(e)}
                  className="flex flex-col gap-2"
                >
                  <div className="flex gap-2">
                    <input
                      value={durationInput}
                      onChange={(e) => setDurationInput(e.target.value)}
                      placeholder={t('task.durationPlaceholder')}
                      className="fb-input h-8 w-36 px-2.5 text-xs"
                    />
                    <input
                      value={timeNote}
                      onChange={(e) => setTimeNote(e.target.value)}
                      placeholder={t('task.timeNotePlaceholder')}
                      className="fb-input h-8 flex-1 px-2.5 text-xs"
                    />
                    <Button variant="secondary" size="sm" type="submit">
                      {t('task.logTime')}
                    </Button>
                  </div>
                </form>

                {taskTimeEntries.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {t('task.noTimeEntries')}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {taskTimeEntries.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        style={{
                          background: 'var(--fb-surface-container)',
                          borderRadius: 'var(--fb-radius-input)',
                        }}
                      >
                        <div className="min-w-0">
                          <span className="tabular-nums font-semibold">
                            {entry.ended_at === null
                              ? 'Running…'
                              : formatDurationShort(entry.seconds)}
                          </span>
                          {entry.note ? (
                            <span
                              className="ml-2"
                              style={{ color: 'var(--fb-on-surface-variant)' }}
                            >
                              {entry.note}
                            </span>
                          ) : null}
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          aria-label={t('common.delete')}
                          onClick={() => void deleteTimeEntry(entry.id)}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </TabsContent>

            {/* History */}
            <TabsContent value="history">
              {history.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('task.noHistory')}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {history.map((change, idx) => (
                    <li
                      key={`${change.seq}-${idx}`}
                      className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                      style={{
                        background: 'var(--fb-surface-container)',
                        borderRadius: 'var(--fb-radius-input)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <History size={11} style={{ color: 'var(--fb-on-surface-variant)' }} />
                          <span className="font-semibold">{change.field}</span>
                          {change.actor ? (
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {change.actor}
                            </Badge>
                          ) : null}
                        </div>
                        <p
                          className="m-0 mt-0.5 break-words text-[11px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {change.old_value ? `${change.old_value} → ` : ''}
                          {change.new_value || '—'}
                        </p>
                        <p
                          className="tabular-nums m-0 mt-0.5 text-[10px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {formatTimestamp(change.at)}
                        </p>
                      </div>
                      {change.seq > 0 && change.field !== 'created' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 shrink-0 px-2 text-[10px]"
                          onClick={() => void handleRestoreChange(change.seq)}
                        >
                          <RotateCcw size={11} />
                          {t('task.restoreChange')}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
          </Tabs>
        </div>
      ) : null}
    </Sheet>
  );
}
