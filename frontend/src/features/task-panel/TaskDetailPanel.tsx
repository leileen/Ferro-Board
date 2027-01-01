import { lazy, Suspense, useEffect, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
  Archive,
  Clock,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  GitCommitHorizontal,
  History,
  Link2,
  Paperclip,
  Pin,
  PinOff,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react';

import {
  Badge,
  Button,
  Dialog,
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
  RecurrenceFrequency,
  TaskChange,
  TaskItem,
  TaskKind,
  TaskLinkView,
  TimeEntry,
} from '@/lib/types';
import {
  useBoardPrefsStore,
  useProjectBoardPrefs,
} from '@/stores/useBoardPrefsStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSplitViewStore } from '@/stores/useSplitViewStore';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { TaskNotesEnhancements } from './TaskNotesEnhancements';
import { TaskCustomFieldsSection } from '@/features/custom-fields/TaskCustomFieldsSection';
import { TaskGitActivitySection } from './TaskGitActivitySection';
import { AgentLiveLogSection } from '@/features/mcp-hub/AgentLiveLogSection';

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
  const recurrenceRules = useWorkspaceStore((s) => s.recurrenceRules);
  const setTaskRecurrence = useWorkspaceStore((s) => s.setTaskRecurrence);
  const beginMutation = useWorkspaceStore((s) => s.beginMutation);
  const endMutation = useWorkspaceStore((s) => s.endMutation);

  const prefs = useProjectBoardPrefs(activeProjectId);
  const updateForProject = useBoardPrefsStore((s) => s.updateForProject);
  const splitEnabled = useSplitViewStore((s) => s.enabled);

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
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [aiSelected, setAiSelected] = useState<Record<number, boolean>>({});
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [links, setLinks] = useState<TaskLinkView[]>([]);
  const [linkType, setLinkType] = useState<'blocks' | 'blocked_by' | 'relates'>('blocks');
  const [linkSearch, setLinkSearch] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');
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
    setAiSuggestions([]);
    setAiSelected({});
    setLinkSearch('');
    setLinkTargetId('');
    setLocalError(null);

    void Promise.all([
      api.listSubtasks(task.id),
      api.listAttachments(task.id),
      api.listTaskHistory(task.id),
      api.listTaskLinks(task.id),
    ]).then(([subs, atts, hist, taskLinks]) => {
      setSubtasks(subs);
      setAttachments(atts);
      setHistory(hist);
      setLinks(taskLinks);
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

  const handleAiBreakdown = async () => {
    if (!task) return;
    setAiLoading(true);
    setLocalError(null);
    try {
      const res = await api.aiBreakdownTask(task.id);
      setAiSuggestions(res.subtasks);
      const initial: Record<number, boolean> = {};
      res.subtasks.forEach((_, i) => {
        initial[i] = true;
      });
      setAiSelected(initial);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleCommitAiSuggestions = async () => {
    if (!task) return;
    const chosen = aiSuggestions.filter((_, idx) => aiSelected[idx]);
    if (chosen.length === 0) return;
    setLocalError(null);
    try {
      const createdList: TaskItem[] = [];
      for (const itemTitle of chosen) {
        const created = await api.createTaskWithParent(
          task.lane_id,
          itemTitle,
          task.id,
          false,
        );
        createdList.push(created);
      }
      setSubtasks((prev) => [...prev, ...createdList]);
      setAiSuggestions([]);
      setAiSelected({});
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

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !linkTargetId) return;
    setLocalError(null);
    try {
      await api.addTaskLink(task.id, linkTargetId, linkType);
      setLinkTargetId('');
      setLinkSearch('');
      const [nextLinks, nextHist] = await Promise.all([
        api.listTaskLinks(task.id),
        api.listTaskHistory(task.id),
      ]);
      setLinks(nextLinks);
      setHistory(nextHist);
      await refreshActiveProject();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeRecurrence = task ? recurrenceRules[task.id] ?? null : null;

  const handleSaveAsTemplate = async () => {
    if (!task) return;
    setLocalError(null);
    try {
      const labelNames = labels
        .filter((l) => task.label_ids.includes(l.id))
        .map((l) => l.name);
      await api.saveTaskTemplate({
        id: '',
        name: title.trim() || task.title,
        descriptionMarkdown: notes,
        defaultPriority: priority,
        defaultLabels: labelNames,
        defaultSubtasks: subtasks.map((s) => s.title),
        builtIn: false,
      });
      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('templates.savedFromTask', { name: title.trim() || task.title }),
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveLink = async (linkId: string) => {
    if (!task) return;
    setLocalError(null);
    try {
      await api.removeTaskLink(linkId);
      const [nextLinks, nextHist] = await Promise.all([
        api.listTaskLinks(task.id),
        api.listTaskHistory(task.id),
      ]);
      setLinks(nextLinks);
      setHistory(nextHist);
      await refreshActiveProject();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const linkCandidates = task
    ? tasks.filter((item) => {
        if (item.id === task.id || item.archived_at) return false;
        const q = linkSearch.trim().toLowerCase();
        if (!q) return true;
        const keyStr = `${project?.key ?? 'TASK'}-${item.number}`.toLowerCase();
        return item.title.toLowerCase().includes(q) || keyStr.includes(q);
      })
    : [];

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

  const panelContent = task ? (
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
                  const deletedId = task.id;
                  const deletedTitle = task.title;
                  void deleteTask(deletedId, true).then(() => {
                    const entry = useUndoStore.getState().past[
                      useUndoStore.getState().past.length - 1
                    ];
                    const flushTimer = window.setTimeout(() => {
                      void api.flushScheduledTaskDelete(deletedId);
                    }, 12_500);
                    useToastStore.getState().pushToast({
                      tone: 'info',
                      message: t('undo.deletedToast', { title: deletedTitle }),
                      durationMs: 12_000,
                      action: {
                        label: t('common.undo'),
                        onClick: async () => {
                          window.clearTimeout(flushTimer);
                          if (entry) {
                            await useUndoStore.getState().undoEntryById(entry.id, {
                              getTask: (id) => api.getTask(id),
                              updateTask: (tk, flag) => api.updateTask(tk, flag),
                              moveTask: (id, l, i, flag) => api.moveTask(id, l, i, flag),
                              setTaskLabels: (id, ls, flag) => api.setTaskLabels(id, ls, flag),
                              archiveTask: (id, flag) => api.archiveTask(id, flag),
                              restoreTask: (id, flag) => api.restoreTask(id, flag),
                              cancelScheduledTaskDelete: (id) => api.cancelScheduledTaskDelete(id),
                              scheduleTaskDelete: (id) => api.scheduleTaskDelete(id),
                              createTask: (l, ti, top, flag) => api.createTask(l, ti, top, flag),
                              deleteTask: (id, flag) => api.deleteTask(id, flag),
                              upsertTimeBlock: (b) => api.upsertTimeBlock(b),
                              deleteTimeBlock: (id) => api.deleteTimeBlock(id),
                              refreshAll: () => refreshActiveProject(),
                            });
                          } else {
                            await api.cancelScheduledTaskDelete(deletedId);
                            await refreshActiveProject();
                          }
                        },
                      },
                    });
                  });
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
                borderRadius: 'var(--fb-radius-input)',
              }}
            >
              {localError}
            </div>
          ) : null}

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-full flex-nowrap overflow-x-auto">
              <TabsTrigger value="details" className="px-2 text-[11px]">{t('task.details')}</TabsTrigger>
              <TabsTrigger value="subtasks" className="px-2 text-[11px]">
                {t('task.subtasks')} ({subtasks.length})
              </TabsTrigger>
              <TabsTrigger value="attachments" className="px-2 text-[11px]">
                {t('task.attachments')} ({attachments.length})
              </TabsTrigger>
              <TabsTrigger value="links" className="px-2 text-[11px]">
                {t('task.links')} ({links.length})
              </TabsTrigger>
              <TabsTrigger value="time" className="px-2 text-[11px]">{t('task.time')}</TabsTrigger>
              <TabsTrigger value="history" className="px-2 text-[11px]">{t('task.history')}</TabsTrigger>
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

                  <div className="col-span-2 grid grid-cols-3 gap-2">
                    <div className="col-span-2 flex flex-col gap-1">
                      <label
                        htmlFor="td-recurrence"
                        className="flex items-center gap-1 text-xs font-medium"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        <Repeat size={11} />
                        {t('recurrence.label')}
                      </label>
                      <select
                        id="td-recurrence"
                        value={activeRecurrence?.frequency ?? ''}
                        onChange={(e) => {
                          const val = e.target.value as '' | RecurrenceFrequency;
                          void setTaskRecurrence(
                            task.id,
                            val || null,
                            activeRecurrence?.interval ?? 1,
                          );
                        }}
                        className="fb-input h-9 px-2.5 text-xs"
                      >
                        <option value="">{t('recurrence.none')}</option>
                        <option value="daily">{t('recurrence.daily')}</option>
                        <option value="weekly">{t('recurrence.weekly')}</option>
                        <option value="monthly">{t('recurrence.monthly')}</option>
                      </select>
                    </div>
                    <Input
                      label={t('recurrence.interval')}
                      type="number"
                      min={1}
                      max={30}
                      disabled={!activeRecurrence}
                      value={String(activeRecurrence?.interval ?? 1)}
                      onChange={(e) => {
                        if (!activeRecurrence) return;
                        const n = Number.parseInt(e.target.value, 10);
                        if (!Number.isNaN(n) && n >= 1) {
                          void setTaskRecurrence(
                            task.id,
                            activeRecurrence.frequency,
                            Math.min(30, n),
                          );
                        }
                      }}
                    />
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
                      wikilinkOptions={tasks
                        .filter((item) => item.id !== task.id && !item.archived_at)
                        .map((item) => ({
                          code: `${project?.key ?? 'TASK'}-${item.number}`,
                          title: item.title,
                        }))}
                      onPasteImage={async (file) => {
                        beginMutation('paste-image');
                        try {
                          const buf = await file.arrayBuffer();
                          const bytes = Array.from(new Uint8Array(buf));
                          const res = await api.pasteClipboardImage(
                            task.id,
                            bytes,
                            file.name || 'paste.png',
                          );
                          setAttachments(await api.listAttachments(task.id));
                          setHistory(await api.listTaskHistory(task.id));
                          return res.markdownSnippet;
                        } catch (err) {
                          setLocalError(
                            err instanceof Error ? err.message : String(err),
                          );
                          return null;
                        } finally {
                          endMutation('paste-image');
                        }
                      }}
                    />
                  </Suspense>
                  <TaskNotesEnhancements
                    task={task}
                    notes={notes}
                    allTasks={useWorkspaceStore.getState().allTasks.length > 0 ? useWorkspaceStore.getState().allTasks : tasks}
                    projects={projects}
                  />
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

                <div className="flex items-center justify-between gap-2 pt-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSaveAsTemplate()}
                  >
                    <FilePlus2 size={13} />
                    {t('templates.saveFromTask')}
                  </Button>
                  <Button variant="primary" type="submit" disabled={saving}>
                    {saving ? t('common.saving') : t('task.saveChanges')}
                  </Button>
                </div>
              </form>

              <div className="mt-4 flex flex-col gap-3">
                <TaskCustomFieldsSection taskId={task.id} projectId={task.project_id} />
                <TaskGitActivitySection
                  projectId={task.project_id}
                  taskCode={`${project?.key ?? 'TASK'}-${task.number}`}
                  taskTitle={task.title}
                />
                <AgentLiveLogSection taskId={task.id} />
              </div>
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
                  <Button
                    variant="tonal"
                    size="sm"
                    disabled={aiLoading}
                    onClick={() => void handleAiBreakdown()}
                  >
                    <Sparkles size={13} />
                    {aiLoading
                      ? t('localAi.breakingDown')
                      : t('localAi.breakdownBtn')}
                  </Button>
                </form>

                {aiSuggestions.length > 0 ? (
                  <div
                    className="flex flex-col gap-2 p-3 text-xs"
                    style={{
                      background: 'var(--fb-surface-container)',
                      border: '1px solid var(--fb-primary)',
                      borderRadius: 'var(--fb-radius-card)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <Sparkles size={12} style={{ color: 'var(--fb-primary)' }} />
                        {t('localAi.suggestionsTitle')}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => setAiSuggestions([])}
                      >
                        {t('localAi.dismissSuggestions')}
                      </Button>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                      {aiSuggestions.map((item, idx) => (
                        <li key={`${idx}-${item}`} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(aiSelected[idx])}
                            onChange={(e) =>
                              setAiSelected((prev) => ({
                                ...prev,
                                [idx]: e.target.checked,
                              }))
                            }
                            style={{ accentColor: 'var(--fb-primary)' }}
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleCommitAiSuggestions()}
                        disabled={
                          aiSuggestions.filter((_, i) => aiSelected[i]).length === 0
                        }
                      >
                        {t('localAi.addSelected', {
                          count: aiSuggestions.filter((_, i) => aiSelected[i]).length,
                        })}
                      </Button>
                    </div>
                  </div>
                ) : null}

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
                        className="h-full origin-left rounded-full transition-transform duration-200"
                        style={{
                          transform: `scaleX(${
                            subtasks.filter((s) => s.status === 'done').length /
                            subtasks.length
                          })`,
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

            {/* Links / Dependencies */}
            <TabsContent value="links">
              <div className="flex flex-col gap-3">
                <form
                  onSubmit={(e) => void handleAddLink(e)}
                  className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3"
                  style={{
                    background: 'var(--fb-surface-container-low)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  <span
                    className="text-xs font-semibold"
                    style={{ color: 'var(--fb-on-surface)' }}
                  >
                    {t('links.addTitle')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Link type"
                      value={linkType}
                      onChange={(e) =>
                        setLinkType(
                          e.target.value as 'blocks' | 'blocked_by' | 'relates',
                        )
                      }
                      className="fb-input h-8 px-2 text-xs"
                    >
                      <option value="blocks">{t('links.blocks')}</option>
                      <option value="blocked_by">{t('links.blockedBy')}</option>
                      <option value="relates">{t('links.relates')}</option>
                    </select>
                    <input
                      value={linkSearch}
                      onChange={(e) => setLinkSearch(e.target.value)}
                      placeholder={t('links.searchPlaceholder')}
                      className="fb-input h-8 min-w-[140px] flex-1 px-2.5 text-xs"
                    />
                  </div>
                  <div className="flex gap-2">
                    <select
                      aria-label="Target task"
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      className="fb-input h-8 min-w-0 flex-1 px-2 text-xs"
                    >
                      <option value="">—</option>
                      {linkCandidates.map((item) => (
                        <option key={item.id} value={item.id}>
                          {project?.key}-{item.number} · {item.title}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="primary"
                      size="sm"
                      type="submit"
                      disabled={!linkTargetId}
                    >
                      <Link2 size={13} />
                      {t('links.addBtn')}
                    </Button>
                  </div>
                </form>

                {links.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {t('links.empty')}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {links.map((link) => {
                      const badgeVariant =
                        link.direction === 'blocked_by' &&
                        link.otherTaskStatus !== 'done'
                          ? 'danger'
                          : link.direction === 'blocks'
                            ? 'warning'
                            : 'outline';
                      const label =
                        link.direction === 'blocks'
                          ? t('links.blocks')
                          : link.direction === 'blocked_by'
                            ? t('links.blockedBy')
                            : link.direction === 'relates'
                              ? t('links.relates')
                              : t('links.evidence');
                      return (
                        <li
                          key={link.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                          style={{
                            background: 'var(--fb-surface-container)',
                            borderRadius: 'var(--fb-radius-input)',
                          }}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <Badge variant={badgeVariant} className="shrink-0 px-1.5 py-0 text-[10px]">
                              {label}
                            </Badge>
                            {link.otherTaskId ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openOverlay({
                                    kind: 'task-sheet',
                                    taskId: link.otherTaskId!,
                                  })
                                }
                                className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-medium"
                                style={{
                                  color: 'var(--fb-on-surface)',
                                  textDecoration:
                                    link.otherTaskStatus === 'done'
                                      ? 'line-through'
                                      : 'none',
                                }}
                              >
                                {link.otherTaskKey} · {link.otherTaskTitle}
                              </button>
                            ) : (
                              <span className="truncate font-mono text-[11px]">
                                {link.targetRef}
                              </span>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 shrink-0"
                            aria-label={t('common.remove')}
                            onClick={() => void handleRemoveLink(link.id)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        </li>
                      );
                    })}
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
  ) : null;

  if (splitEnabled) {
    return (
      <Dialog
        open={Boolean(task)}
        onClose={closeOverlay}
        title={task ? `${project?.key ?? 'TASK'}-${task.number}` : 'Task'}
        description={task ? task.title : undefined}
        maxWidth="46rem"
      >
        <div className="max-h-[72vh] overflow-y-auto pr-1">{panelContent}</div>
      </Dialog>
    );
  }

  const originRect =
    activeOverlay?.kind === 'task-sheet' ? activeOverlay.originRect : undefined;

  return (
    <Sheet
      open={Boolean(task)}
      onClose={closeOverlay}
      title={task ? `${project?.key ?? 'TASK'}-${task.number}` : 'Task'}
      description={task ? task.title : undefined}
      width="38rem"
      originRect={originRect}
      morphTaskId={task?.id}
    >
      {panelContent}
    </Sheet>
  );
}
