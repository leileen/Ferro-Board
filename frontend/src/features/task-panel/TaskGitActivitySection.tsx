import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type { DirtyTreeStatus, TaskGitActivity } from '@/lib/types';

export function TaskGitActivitySection({
  projectId,
  taskCode,
  taskTitle,
}: {
  projectId: string;
  taskCode: string;
  taskTitle: string;
}) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const [activity, setActivity] = useState<TaskGitActivity | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [dirtyDialog, setDirtyDialog] = useState<{
    branchName: string;
    dirty: DirtyTreeStatus;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTaskGitActivity(projectId, taskCode, taskTitle);
      setActivity(res);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, taskCode, taskTitle]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateBranch = async (forceIfDirty = false) => {
    if (!activity) return;
    setMessage(null);
    try {
      const res = await api.createTaskGitBranch(
        projectId,
        activity.suggestedBranch,
        forceIfDirty,
      );
      if (!res.created && res.dirtyWarning) {
        setDirtyDialog({
          branchName: res.branchName,
          dirty: res.dirtyWarning,
        });
        return;
      }
      setDirtyDialog(null);
      setMessage(res.message);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section
      data-tour-id="task.git-activity"
      className="flex flex-col gap-2.5 rounded-[var(--fb-radius-card)] p-3"
      style={{
        background: 'var(--fb-surface-container)',
        border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <GitBranch size={13} style={{ color: 'var(--fb-primary)' }} />
          {isVi ? 'Git Activity (Cục bộ 0ms)' : 'Git Activity (Local 0ms)'}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => void load()}
            aria-label={isVi ? 'Quét lại Git' : 'Rescan Git'}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </Button>
          {activity?.repoPath ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => void api.openProjectRepoInIde(projectId, 'explorer')}
              >
                <FolderOpen size={11} />
                {isVi ? 'Thư mục' : 'Folder'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => void api.openProjectRepoInIde(projectId, 'vscode')}
              >
                <ExternalLink size={11} />
                VS Code
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {!activity?.repoPath ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
          {isVi
            ? 'Chưa liên kết repo Git cục bộ. Cấu hình trong Cài đặt dự án → General để tự động khớp nhánh & commit.'
            : 'No local Git repository linked. Set it in Project Settings → General to match branches & commits offline.'}
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {activity.currentBranch ? (
                <Badge variant="accent" className="gap-1 font-mono text-[10px]">
                  <GitBranch size={10} />
                  {activity.currentBranch}
                </Badge>
              ) : null}
              {activity.dirtyStatus.isDirty ? (
                <Badge variant="warning" className="gap-1 text-[10px]">
                  <AlertTriangle size={10} />
                  {activity.dirtyStatus.changedCount}{' '}
                  {isVi ? 'thay đổi chưa commit' : 'uncommitted'}
                </Badge>
              ) : null}
            </div>
            <Button
              variant="primary"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => void handleCreateBranch(false)}
            >
              <Plus size={11} />
              {isVi ? '1-Click Create Branch' : '1-Click Create Branch'}
            </Button>
          </div>

          <div
            className="rounded-md px-2.5 py-1.5 font-mono text-[10px]"
            style={{
              background: 'var(--fb-surface-container-low)',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            {activity.suggestedBranch}
          </div>

          {activity.matchingBranches.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {activity.matchingBranches.map((b) => (
                <Badge key={b} variant="outline" className="font-mono text-[10px]">
                  {b}
                </Badge>
              ))}
            </div>
          ) : null}

          {activity.commits.length > 0 ? (
            <ul className="m-0 flex max-h-32 list-none flex-col gap-1 overflow-y-auto p-0">
              {activity.commits.map((c) => (
                <li
                  key={c.sha}
                  className="flex items-start justify-between gap-2 rounded-md px-2 py-1 text-[11px]"
                  style={{ background: 'var(--fb-surface-container-low)' }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <GitCommitHorizontal size={12} className="shrink-0" style={{ color: 'var(--fb-primary)' }} />
                    <span className="truncate">{c.message}</span>
                  </span>
                  <span
                    className="tabular-nums shrink-0 font-mono text-[10px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {c.shortSha}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi
                ? `Chưa thấy commit nào chứa mã "${taskCode}" trong 150 commit gần nhất.`
                : `No commits matching "${taskCode}" found in the last 150 commits.`}
            </p>
          )}
        </div>
      )}

      {message ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-primary)' }}>
          {message}
        </p>
      ) : null}

      <Dialog
        open={Boolean(dirtyDialog)}
        onClose={() => setDirtyDialog(null)}
        title={isVi ? 'Cảnh báo Working Tree chưa sạch' : 'Uncommitted Changes Warning'}
        maxWidth="28rem"
      >
        {dirtyDialog ? (
          <div className="flex flex-col gap-3 text-xs">
            <p className="m-0 leading-relaxed" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi
                ? `Phát hiện ${dirtyDialog.dirty.changedCount} file chưa commit. Chuyển sang nhánh "${dirtyDialog.branchName}" sẽ mang theo các thay đổi chưa lưu.`
                : `Detected ${dirtyDialog.dirty.changedCount} uncommitted file(s). Creating/switching to "${dirtyDialog.branchName}" will carry them over.`}
            </p>
            {dirtyDialog.dirty.sampleFiles.length > 0 ? (
              <pre
                className="m-0 max-h-28 overflow-auto rounded-lg p-2 font-mono text-[10px]"
                style={{ background: 'var(--fb-surface-container)' }}
              >
                {dirtyDialog.dirty.sampleFiles.join('\n')}
              </pre>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDirtyDialog(null)}>
                {isVi ? 'Hủy' : 'Cancel'}
              </Button>
              <Button variant="primary" size="sm" onClick={() => void handleCreateBranch(true)}>
                {isVi ? 'Vẫn tạo & chuyển nhánh' : 'Create & Switch Anyway'}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
