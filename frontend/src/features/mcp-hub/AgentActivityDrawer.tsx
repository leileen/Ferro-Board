import { useCallback, useEffect, useState } from 'react';
import { Bot, History, RefreshCw, RotateCcw, Unlock } from 'lucide-react';

import { Badge, Button, Sheet } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatTimestamp } from '@/lib/format';
import * as api from '@/lib/tauri';
import type { ActiveAgentClaim, AgentActivityEntry } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function AgentActivityDrawer() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const isOpen = activeOverlay?.kind === 'agent-activity';
  const [onlyAgents, setOnlyAgents] = useState(true);
  const [claims, setClaims] = useState<ActiveAgentClaim[]>([]);
  const [activity, setActivity] = useState<AgentActivityEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextClaims, nextActivity] = await Promise.all([
        api.listActiveAgentClaims(),
        api.listAgentActivity(60, onlyAgents),
      ]);
      setClaims(nextClaims);
      setActivity(nextActivity);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onlyAgents]);

  useEffect(() => {
    if (!isOpen) return;
    void loadFeed();
  }, [isOpen, loadFeed]);

  const handleRelease = async (taskId: string) => {
    try {
      await api.releaseAgentClaim(taskId);
      await Promise.all([loadFeed(), refreshActiveProject()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUndo = async (changeId: string) => {
    try {
      await api.restoreChange(changeId);
      await Promise.all([loadFeed(), refreshActiveProject()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const openTask = (projectId: string, taskId: string) => {
    void selectProject(projectId).then(() => {
      openOverlay({ kind: 'task-sheet', taskId });
    });
  };

  return (
    <Sheet
      open={isOpen}
      onClose={closeOverlay}
      title={t('agentFeed.title')}
      description={t('agentFeed.desc')}
      width="32rem"
    >
      <div className="flex flex-col gap-5">
        {error ? (
          <div
            role="alert"
            className="px-3 py-2 text-xs"
            style={{
              background: 'var(--fb-error-container)',
              color: 'var(--fb-on-error-container)',
              borderRadius: 'var(--fb-radius-control)',
            }}
          >
            {error}
          </div>
        ) : null}

        {/* Active Claims */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot size={14} style={{ color: 'var(--fb-primary)' }} />
              <h3 className="m-0 text-xs font-semibold">
                {t('agentFeed.activeClaims')}
              </h3>
              <Badge variant={claims.length > 0 ? 'accent' : 'outline'} className="tabular-nums">
                {claims.length}
              </Badge>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => void loadFeed()}
              aria-label="Refresh feed"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </Button>
          </div>

          {claims.length === 0 ? (
            <p
              className="m-0 rounded-[var(--fb-radius-input)] px-3 py-3 text-xs"
              style={{
                background: 'var(--fb-surface-container)',
                color: 'var(--fb-on-surface-variant)',
              }}
            >
              {t('agentFeed.noClaims')}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {claims.map((claim) => (
                <li
                  key={claim.taskId}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  style={{
                    background: 'var(--fb-surface-container)',
                    borderRadius: 'var(--fb-radius-control)',
                    border: '1px solid var(--fb-card-border)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={claim.agentSession === 'blocked' ? 'danger' : 'accent'}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {claim.agent} · {claim.agentSession}
                      </Badge>
                      <span
                        className="tabular-nums text-[10px] font-medium"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        {claim.taskKey}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openTask(claim.projectId, claim.taskId)}
                      className="mt-1 block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-xs font-medium"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {claim.title}
                    </button>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-[11px]"
                    onClick={() => void handleRelease(claim.taskId)}
                  >
                    <Unlock size={12} />
                    {t('agentFeed.releaseClaim')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Activity Timeline */}
        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History size={14} style={{ color: 'var(--fb-on-surface-variant)' }} />
              <h3 className="m-0 text-xs font-semibold">
                {t('agentFeed.recentChanges')}
              </h3>
            </div>
            <div className="fb-toolbar-group inline-flex p-0.5">
              <button
                type="button"
                data-active={onlyAgents ? 'true' : undefined}
                onClick={() => setOnlyAgents(true)}
                className="fb-segment-select h-6 px-2.5 text-[11px]"
              >
                {t('agentFeed.filterAgents')}
              </button>
              <button
                type="button"
                data-active={!onlyAgents ? 'true' : undefined}
                onClick={() => setOnlyAgents(false)}
                className="fb-segment-select h-6 px-2.5 text-[11px]"
              >
                {t('agentFeed.filterAll')}
              </button>
            </div>
          </div>

          {activity.length === 0 ? (
            <p
              className="m-0 rounded-[var(--fb-radius-input)] px-3 py-3 text-xs"
              style={{
                background: 'var(--fb-surface-container)',
                color: 'var(--fb-on-surface-variant)',
              }}
            >
              {t('agentFeed.noActivity')}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {activity.map((entry) => (
                <li
                  key={`${entry.seq}-${entry.taskId}`}
                  className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                  style={{
                    background: 'var(--fb-surface-container)',
                    borderRadius: 'var(--fb-radius-input)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                        {entry.actor || 'ui'}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => openTask(entry.projectId, entry.taskId)}
                        className="tabular-nums cursor-pointer border-0 bg-transparent p-0 text-[11px] font-semibold"
                        style={{ color: 'var(--fb-primary)' }}
                      >
                        {entry.taskKey}
                      </button>
                      <span className="font-medium">{entry.field}</span>
                    </div>
                    <p
                      className="m-0 mt-0.5 break-words text-[11px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {entry.oldValue ? `${entry.oldValue} → ` : ''}
                      {entry.newValue || '—'}
                    </p>
                    <p
                      className="tabular-nums m-0 mt-0.5 text-[10px]"
                      style={{ color: 'var(--fb-on-surface-variant)' }}
                    >
                      {formatTimestamp(entry.at)}
                    </p>
                  </div>
                  {entry.seq > 0 && entry.field !== 'created' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-[10px]"
                      onClick={() => void handleUndo(entry.changeId)}
                    >
                      <RotateCcw size={11} />
                      {t('agentFeed.undo')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}
