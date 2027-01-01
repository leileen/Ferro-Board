import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  GitBranch,
  GitPullRequest,
  MessageSquareReply,
  RefreshCw,
  Send,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';

import {
  Badge,
  Button,
  Card,
} from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type { AgentRunDetailDto, AgentRunRecord } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STATUS_FILTERS = ['all', 'running', 'needs_review', 'changes_requested', 'approved'] as const;

function statusTone(status: string): 'accent' | 'success' | 'default' | 'outline' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'needs_review':
      return 'accent';
    case 'running':
      return 'default';
    default:
      return 'outline';
  }
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

function DiffViewer({ diff, emptyLabel }: { diff: string; emptyLabel: string }) {
  if (!diff.trim()) {
    return (
      <div
        className="rounded-xl p-4 text-xs"
        style={{
          background: 'var(--fb-surface-container)',
          color: 'var(--fb-on-surface-variant)',
        }}
      >
        {emptyLabel}
      </div>
    );
  }
  const lines = diff.split(/\r?\n/);
  return (
    <pre
      className="m-0 max-h-[340px] overflow-auto rounded-xl p-3 font-mono text-[11px] leading-relaxed"
      style={{
        background: 'var(--fb-surface-container)',
        border: '1px solid var(--fb-card-border)',
        color: 'var(--fb-on-surface)',
      }}
    >
      {lines.map((line, i) => {
        let bg = 'transparent';
        let fg = 'var(--fb-on-surface)';
        if (line.startsWith('+') && !line.startsWith('+++')) {
          bg = 'rgba(34, 197, 94, 0.14)';
          fg = '#22c55e';
        } else if (line.startsWith('-') && !line.startsWith('---')) {
          bg = 'rgba(239, 68, 68, 0.14)';
          fg = '#ef4444';
        } else if (line.startsWith('@@')) {
          bg = 'rgba(99, 102, 241, 0.12)';
          fg = 'var(--fb-primary)';
        } else if (line.startsWith('diff ') || line.startsWith('index ')) {
          fg = 'var(--fb-on-surface-variant)';
        }
        return (
          <div
            key={i}
            className="whitespace-pre px-1.5"
            style={{ background: bg, color: fg }}
          >
            {line || ' '}
          </div>
        );
      })}
    </pre>
  );
}

export function MissionControlView() {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const pushToast = useToastStore((s) => s.pushToast);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>('all');
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AgentRunDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [showFeedbackBox, setShowFeedbackBox] = useState(false);
  const composingRef = useRef(false);

  const loadRuns = useCallback(async () => {
    try {
      const list = await api.listAgentRuns(filter);
      setRuns(list);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  }, [filter, pushToast]);

  const loadDetail = useCallback(async (runId: string) => {
    try {
      const d = await api.getAgentRunDetail(runId);
      setDetail(d);
    } catch {
      setDetail(null);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void api
      .onDomainEvent((evt) => {
        if (evt.type === 'agentRunUpdated') {
          void loadRuns();
          if (selectedId && evt.runId === selectedId) {
            void loadDetail(selectedId);
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => unlisten?.();
  }, [loadRuns, loadDetail, selectedId]);

  const statusLabel = (st: string) => {
    if (isVi) {
      switch (st) {
        case 'all': return 'Tất cả';
        case 'running': return 'Đang chạy';
        case 'waiting_user': return 'Chờ bạn';
        case 'needs_review': return 'Cần duyệt';
        case 'changes_requested': return 'Cần sửa tiếp';
        case 'approved': return 'Đã duyệt';
        default: return st;
      }
    }
    switch (st) {
      case 'all': return 'All';
      case 'running': return 'Running';
      case 'waiting_user': return 'Waiting';
      case 'needs_review': return 'Needs Review';
      case 'changes_requested': return 'Changes Requested';
      case 'approved': return 'Approved';
      default: return st;
    }
  };

  const handleApprove = async () => {
    if (!detail) return;
    setBusyAction(true);
    try {
      await api.approveAgentRun(detail.run.id);
      pushToast({
        tone: 'success',
        message: isVi ? 'Đã duyệt & chuyển thẻ sang Done.' : 'Approved & moved task to Done.',
      });
      await loadRuns();
      await loadDetail(detail.run.id);
      await refreshActiveProject();
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRequestChanges = async () => {
    if (!detail || !feedbackDraft.trim()) return;
    setBusyAction(true);
    try {
      await api.requestAgentChanges(detail.run.id, feedbackDraft.trim());
      setFeedbackDraft('');
      setShowFeedbackBox(false);
      pushToast({
        tone: 'info',
        message: isVi ? 'Đã gửi phản hồi về cho Agent qua MCP.' : 'Sent feedback back to Agent via MCP.',
      });
      await loadRuns();
      await loadDetail(detail.run.id);
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-5"
      data-tour-id="mission-control.root"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
            <ShieldCheck size={20} style={{ color: 'var(--fb-primary)' }} />
            {isVi ? 'Mission Control — Điều phối AI Agent' : 'Mission Control — AI Agent Review'}
          </h1>
          <p className="m-0 mt-0.5 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
            {isVi
              ? 'Theo dõi Agent theo thời gian thực, soi Local Git Diff, bấm Approve hoặc trả về sửa tiếp qua MCP.'
              : 'Monitor live Agent runs, inspect Local Git Diffs, Approve to Done, or request changes via MCP.'}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadRuns()}>
          <RefreshCw size={13} />
          {isVi ? 'Làm mới' : 'Refresh'}
        </Button>
      </div>

      {/* Filter pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {STATUS_FILTERS.map((f) => {
          const active = filter === f;
          return (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className="fb-btn cursor-pointer rounded-full px-3 py-1 text-xs font-medium"
              style={{
                background: active ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
                color: active ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
                border: '1px solid var(--fb-card-border)',
              }}
            >
              {statusLabel(f)}
            </button>
          );
        })}
      </div>

      {/* 2-Pane Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left: Runs List */}
        <div
          className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-2xl p-2"
          style={{
            background: 'var(--fb-surface-container-low)',
            border: '1px solid var(--fb-card-border)',
          }}
        >
          {loading ? (
            <div className="p-4 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi ? 'Đang tải phiên Agent...' : 'Loading agent runs...'}
            </div>
          ) : runs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              <Bot size={28} style={{ opacity: 0.45 }} />
              <span>
                {isVi
                  ? 'Chưa có Agent nào chạy trong Vault này. Gọi ferro_agent_claim_task từ Antigravity, Claude Code hoặc Codex.'
                  : 'No agent runs in this Vault yet. Call ferro_agent_claim_task from Antigravity, Claude Code, or Codex.'}
              </span>
            </div>
          ) : (
            runs.map((run) => {
              const selected = run.id === selectedId;
              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedId(run.id)}
                  className="flex w-full cursor-pointer flex-col gap-1.5 rounded-xl p-3 text-left transition-colors"
                  style={{
                    background: selected ? 'var(--fb-primary-container)' : 'var(--fb-surface-container)',
                    color: selected ? 'var(--fb-on-primary-container)' : 'var(--fb-on-surface)',
                    border: selected ? '1px solid var(--fb-primary)' : '1px solid var(--fb-card-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <Terminal size={12} />
                      {run.agentName}
                    </span>
                    <Badge variant={statusTone(run.status)} className="text-[10px]">
                      {statusLabel(run.status)}
                    </Badge>
                  </div>
                  <div className="line-clamp-2 text-[11px] opacity-85">
                    {run.summary || (isVi ? 'Không có mô tả' : 'No summary')}
                  </div>
                  {run.branchName ? (
                    <div className="flex items-center gap-1 font-mono text-[10px] opacity-75">
                      <GitBranch size={10} />
                      <span className="truncate">{run.branchName}</span>
                    </div>
                  ) : null}
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(128,128,128,0.2)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(0, run.progressPct))}%`,
                        background: 'var(--fb-primary)',
                        transition: 'width 200ms ease',
                      }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right: Run Detail, Timeline, Diff & Review Controls */}
        <Card className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
          {!detail ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              <GitPullRequest size={32} style={{ opacity: 0.4 }} />
              <span>{isVi ? 'Chọn một phiên Agent để xem log & diff.' : 'Select an agent run to inspect steps and git diff.'}</span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{detail.run.agentName}</span>
                    <Badge variant={statusTone(detail.run.status)}>{statusLabel(detail.run.status)}</Badge>
                    {detail.taskCode ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {detail.taskCode}
                      </Badge>
                    ) : null}
                    {detail.run.branchName ? (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        <GitBranch size={10} className="mr-1" />
                        {detail.run.branchName}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="m-0 mt-1 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {detail.taskTitle ? `${detail.taskTitle} — ` : ''}
                    {detail.run.summary}
                  </p>
                </div>
                <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--fb-primary)' }}>
                  {detail.run.progressPct}%
                </span>
              </div>

              {/* Execution Timeline */}
              <div className="flex flex-col gap-2">
                <h2 className="m-0 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {isVi ? 'Nhật ký từng bước' : 'Execution Timeline'} ({detail.steps.length})
                </h2>
                {detail.steps.length === 0 ? (
                  <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {isVi ? 'Chưa có bước nào được báo cáo.' : 'No steps reported yet.'}
                  </p>
                ) : (
                  <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {detail.steps.map((step) => (
                      <li
                        key={step.id}
                        className="flex items-start gap-2.5 rounded-xl px-3 py-2 text-xs"
                        style={{
                          background: 'var(--fb-surface-container)',
                          border: '1px solid var(--fb-card-border)',
                        }}
                      >
                        <span className="mt-0.5 shrink-0">
                          {step.status === 'done' ? (
                            <CheckCircle2 size={14} style={{ color: '#22c55e' }} />
                          ) : step.status === 'error' ? (
                            <XCircle size={14} style={{ color: '#ef4444' }} />
                          ) : (
                            <Clock size={14} style={{ color: 'var(--fb-primary)' }} />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{step.title}</span>
                            <span className="tabular-nums text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                              {formatTime(step.createdAt)}
                            </span>
                          </div>
                          {step.detail ? (
                            <p className="m-0 mt-0.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                              {step.detail}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* Local Git Diff Viewer */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {isVi ? 'Local Git Diff' : 'Local Git Diff'}
                  </h2>
                  <Badge variant="outline" className="text-[10px]">
                    {detail.diffSource === 'local_git'
                      ? isVi ? 'Đọc từ .git cục bộ' : 'Live .git'
                      : detail.diffSource === 'snapshot'
                        ? isVi ? 'Bản chụp Agent gửi' : 'Agent Snapshot'
                        : isVi ? 'Trống' : 'Empty'}
                  </Badge>
                </div>
                <DiffViewer
                  diff={detail.gitDiff}
                  emptyLabel={
                    isVi
                      ? 'Không có thay đổi diff đính kèm.'
                      : 'No diff attached or detected in linked local repo.'
                  }
                />
              </div>

              {/* Existing Feedback */}
              {detail.run.feedback ? (
                <div
                  className="rounded-xl px-3 py-2 text-xs"
                  style={{
                    background: 'var(--fb-surface-container-high)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  <strong className="mr-1.5">{isVi ? 'Góp ý gần nhất:' : 'Latest Feedback:'}</strong>
                  <span>{detail.run.feedback}</span>
                </div>
              ) : null}

              {/* Human-in-the-Loop Controls */}
              <div className="mt-auto flex flex-col gap-2 border-t pt-3" style={{ borderColor: 'var(--fb-card-border)' }}>
                {showFeedbackBox ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      value={feedbackDraft}
                      onChange={(e) => setFeedbackDraft(e.target.value)}
                      onCompositionStart={() => { composingRef.current = true; }}
                      onCompositionEnd={() => { composingRef.current = false; }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && !composingRef.current) {
                          e.preventDefault();
                          void handleRequestChanges();
                        }
                      }}
                      rows={3}
                      placeholder={
                        isVi
                          ? 'Nhập góp ý cần Agent sửa (Agent đọc qua ferro_agent_get_feedback)...'
                          : 'Describe requested changes (Agent fetches via ferro_agent_get_feedback)...'
                      }
                      className="fb-input w-full rounded-xl p-2.5 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setShowFeedbackBox(false)}>
                        {isVi ? 'Hủy' : 'Cancel'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyAction || !feedbackDraft.trim()}
                        onClick={() => void handleRequestChanges()}
                      >
                        <Send size={13} />
                        {isVi ? 'Gửi góp ý cho Agent' : 'Send Feedback'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyAction}
                      onClick={() => setShowFeedbackBox(true)}
                    >
                      <MessageSquareReply size={14} />
                      {isVi ? 'Trả về sửa tiếp' : 'Request Changes'}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busyAction || detail.run.status === 'approved'}
                      onClick={() => void handleApprove()}
                    >
                      <CheckCircle2 size={14} />
                      {detail.run.status === 'approved'
                        ? isVi ? 'Đã duyệt' : 'Approved'
                        : isVi ? 'Approve & Chuyển Done' : 'Approve & Move to Done'}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
