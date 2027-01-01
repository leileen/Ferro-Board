import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  GitFork,
  Layers,
  Sparkles,
  Wand2,
} from 'lucide-react';

import { Badge, Button, Dialog, Input } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  ArchitectPlanPreview,
  ArchitectTaskDraft,
  DocTreeNode,
} from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface AiArchitectDialogProps {
  open: boolean;
  projectId: string;
  initialDocRelPath?: string | null;
  onClose: () => void;
}

function flattenMdFiles(nodes: DocTreeNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.isDir) {
      out.push(...flattenMdFiles(n.children));
    } else if (n.name.toLowerCase().endsWith('.md')) {
      out.push(n.relPath);
    }
  }
  return out;
}

function buildSamplePreview(): ArchitectPlanPreview {
  return {
    epicTitle: 'v1.3 Autonomous AI Rollout',
    repairedJson: false,
    sourceSummary: 'Sample PRD',
    tasks: [
      {
        clientId: 'T1',
        title: 'Define authenticated MCP bridge schema',
        notes: 'Keep JSON schemas flat across Gemini, Claude & GPT.',
        priority: 'high',
        startDate: '2027-01-02',
        endDate: '2027-01-04',
        subtasks: ['Add Bearer token check', 'Verify WAL fallback'],
        blockedBy: [],
        included: true,
      },
      {
        clientId: 'T2',
        title: 'Build Mission Control review UI',
        notes: 'Show agent steps, local git diff & approve/reject controls.',
        priority: 'high',
        startDate: '2027-01-05',
        endDate: '2027-01-08',
        subtasks: ['Render unified diff viewer', 'Wire Approve -> Done'],
        blockedBy: ['T1'],
        included: true,
      },
      {
        clientId: 'T3',
        title: 'Add Git merge automation & CLI trust gate',
        notes: 'Use SHA-256 trust-per-machine and last_processed_oid guard.',
        priority: 'medium',
        startDate: '2027-01-09',
        endDate: '2027-01-12',
        subtasks: ['Implement env-var runner', 'Test pull-storm guard'],
        blockedBy: ['T2'],
        included: true,
      },
    ],
    removedCycles: [],
  };
}

export function AiArchitectDialog({
  open,
  projectId,
  initialDocRelPath,
  onClose,
}: AiArchitectDialogProps) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const pushToast = useToastStore((s) => s.pushToast);
  const pushUndo = useUndoStore((s) => s.push);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const [sourceKind, setSourceKind] = useState<'doc' | 'spec'>(initialDocRelPath ? 'doc' : 'spec');
  const [docFiles, setDocFiles] = useState<string[]>([]);
  const [selectedDoc, setSelectedDoc] = useState(initialDocRelPath ?? '');
  const [rawSpec, setRawSpec] = useState('');
  const [generating, setGenerating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<ArchitectPlanPreview | null>(null);
  const [insertBacklinks, setInsertBacklinks] = useState(true);

  useEffect(() => {
    if (!open || !projectId) return;
    setPreview(null);
    if (initialDocRelPath) {
      setSourceKind('doc');
      setSelectedDoc(initialDocRelPath);
    }
    void api
      .listProjectDocs(projectId)
      .then((nodes) => {
        const files = flattenMdFiles(nodes);
        setDocFiles(files);
        if (!initialDocRelPath && files.length > 0 && !selectedDoc) {
          setSelectedDoc(files[0]);
        }
      })
      .catch(() => setDocFiles([]));
  }, [open, projectId, initialDocRelPath]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const plan = await api.aiArchitectGeneratePlan({
        projectId,
        sourceKind,
        docRelPath: sourceKind === 'doc' ? selectedDoc : null,
        rawSpec: sourceKind === 'spec' ? rawSpec : null,
      });
      setPreview(plan);
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setGenerating(false);
    }
  };

  const updateTask = (idx: number, patch: Partial<ArchitectTaskDraft>) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const nextTasks = prev.tasks.map((t, i) => (i === idx ? { ...t, ...patch } : t));
      return { ...prev, tasks: nextTasks };
    });
  };

  const handleCommit = async () => {
    if (!preview) return;
    const selectedCount = preview.tasks.filter((t) => t.included).length;
    if (selectedCount === 0) return;
    setCommitting(true);
    try {
      const res = await api.aiArchitectCommitPlan({
        projectId,
        epicTitle: preview.epicTitle,
        tasks: preview.tasks,
        docRelPath: sourceKind === 'doc' ? selectedDoc : null,
        insertBacklinks: sourceKind === 'doc' && insertBacklinks,
      });
      pushUndo({
        label: isVi
          ? `AI Architect (${res.createdTaskIds.length} thẻ)`
          : `AI Architect (${res.createdTaskIds.length} tasks)`,
        operations: [{ kind: 'architect-commit', taskIds: res.createdTaskIds }],
      });
      await refreshActiveProject();
      pushToast({
        tone: 'success',
        message: isVi
          ? `Đã tạo ${res.createdTaskIds.length} thẻ & ${res.linkCount} dây nối Blocks trong 1 transaction!`
          : `Created ${res.createdTaskIds.length} tasks & ${res.linkCount} Blocks links in 1 atomic transaction!`,
      });
      onClose();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setCommitting(false);
    }
  };

  const includedCount = preview ? preview.tasks.filter((t) => t.included).length : 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isVi ? 'AI Architect — Bóc tách Spec thành Project Graph' : 'AI Architect — Spec to Project Graph'}
      maxWidth="48rem"
    >
      <div className="flex max-h-[75vh] flex-col gap-4 overflow-y-auto p-1" data-tour-id="ai-architect.dialog">
        {!preview ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSourceKind('doc')}
                  className="fb-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    background: sourceKind === 'doc' ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
                    color: sourceKind === 'doc' ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  <FileText size={13} />
                  {isVi ? 'Từ Docs Hub (.md)' : 'From Docs Hub (.md)'}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind('spec')}
                  className="fb-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                  style={{
                    background: sourceKind === 'spec' ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
                    color: sourceKind === 'spec' ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  <Sparkles size={13} />
                  {isVi ? 'Dán Spec / PRD' : 'Paste Spec / PRD'}
                </button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPreview(buildSamplePreview())}
              >
                {isVi ? 'Xem Dry-Run mẫu' : 'Load Sample Preview'}
              </Button>
            </div>

            {sourceKind === 'doc' ? (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {isVi ? 'Chọn tài liệu Markdown trong dự án:' : 'Select a project Markdown document:'}
                </label>
                {docFiles.length === 0 ? (
                  <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {isVi
                      ? 'Chưa có file .md nào trong Docs Hub của dự án. Hãy gắn thư mục Docs hoặc dán Spec.'
                      : 'No .md files linked yet. Attach a Docs folder or paste a spec.'}
                  </p>
                ) : (
                  <select
                    value={selectedDoc}
                    onChange={(e) => setSelectedDoc(e.target.value)}
                    className="fb-input h-9 rounded-xl px-3 text-xs"
                  >
                    {docFiles.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                )}
              </div>
            ) : (
              <textarea
                value={rawSpec}
                onChange={(e) => setRawSpec(e.target.value)}
                rows={7}
                placeholder={
                  isVi
                    ? 'Dán PRD, mô tả tính năng, checklist yêu cầu...'
                    : 'Paste a PRD, feature spec, or requirements outline...'
                }
                className="fb-input w-full rounded-xl p-3 text-xs leading-relaxed"
              />
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {isVi ? 'Hủy' : 'Cancel'}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={generating || (sourceKind === 'doc' ? !selectedDoc : !rawSpec.trim())}
                onClick={() => void handleGenerate()}
              >
                <Wand2 size={13} />
                {generating
                  ? isVi ? 'Đang phân tích...' : 'Generating...'
                  : isVi ? 'Sinh bản nháp Dry-Run' : 'Generate Dry-Run Preview'}
              </Button>
            </div>
          </>
        ) : (
          <>
            {/* Dry-Run Preview Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers size={15} style={{ color: 'var(--fb-primary)' }} />
                <span className="text-xs font-semibold">
                  {isVi ? 'Bản nháp Dry-Run (Chưa ghi DB)' : 'Dry-Run Preview (Not yet committed)'}
                </span>
                <Badge variant="success" className="text-[10px]">
                  <CheckCircle2 size={10} className="mr-1" />
                  {preview.removedCycles.length === 0
                    ? isVi ? 'Không có chu trình vòng' : 'DAG Cycle-Free'
                    : isVi ? `Đã gỡ ${preview.removedCycles.length} vòng lặp` : `Broke ${preview.removedCycles.length} cycle(s)`}
                </Badge>
                {preview.repairedJson ? (
                  <Badge variant="outline" className="text-[10px]">JSON Auto-Repaired</Badge>
                ) : null}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
                {isVi ? 'Quay lại' : 'Back'}
              </Button>
            </div>

            <Input
              label={isVi ? 'Tên Epic gốc' : 'Epic Title'}
              value={preview.epicTitle}
              onChange={(e) => setPreview({ ...preview, epicTitle: e.target.value })}
            />

            <div className="flex flex-col gap-2">
              {preview.tasks.map((task, idx) => (
                <div
                  key={task.clientId}
                  className="flex flex-col gap-1.5 rounded-xl p-3 text-xs"
                  style={{
                    background: 'var(--fb-surface-container)',
                    border: '1px solid var(--fb-card-border)',
                    opacity: task.included ? 1 : 0.55,
                  }}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={task.included}
                      onChange={(e) => updateTask(idx, { included: e.target.checked })}
                      className="h-4 w-4 shrink-0"
                    />
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {task.clientId}
                    </Badge>
                    <input
                      type="text"
                      value={task.title}
                      onChange={(e) => updateTask(idx, { title: e.target.value })}
                      className="fb-input h-7 flex-1 rounded-lg px-2 text-xs font-medium"
                    />
                    {task.priority ? (
                      <Badge variant="default" className="text-[10px]">{task.priority}</Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {task.startDate || task.endDate ? (
                      <span className="tabular-nums">
                        {task.startDate ?? '?'} → {task.endDate ?? '?'}
                      </span>
                    ) : null}
                    {task.blockedBy.length > 0 ? (
                      <span className="flex items-center gap-1">
                        <GitFork size={11} />
                        Blocked by: {task.blockedBy.join(', ')}
                      </span>
                    ) : null}
                    {task.subtasks.length > 0 ? (
                      <span>• {task.subtasks.length} subtask(s)</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {sourceKind === 'doc' && selectedDoc ? (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={insertBacklinks}
                  onChange={(e) => setInsertBacklinks(e.target.checked)}
                />
                <span>
                  {isVi
                    ? `Chèn ngược chip [[CODE]] vào cuối file ${selectedDoc}`
                    : `Insert [[CODE]] backlinks into ${selectedDoc}`}
                </span>
              </label>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--fb-card-border)' }}>
              <span className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {isVi
                  ? 'Ghi nguyên tử trong 1 SQLite Transaction + 1 bước Undo.'
                  : 'Commits atomically in 1 SQLite Transaction + 1 Undo step.'}
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={onClose}>
                  {isVi ? 'Hủy' : 'Cancel'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={committing || includedCount === 0}
                  onClick={() => void handleCommit()}
                >
                  <CheckCircle2 size={13} />
                  {committing
                    ? isVi ? 'Đang áp dụng...' : 'Applying...'
                    : isVi ? `Áp dụng (${includedCount} thẻ)` : `Apply (${includedCount} tasks)`}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
