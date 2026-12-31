import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  FolderOpen,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Switch,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { SyncStatusDto } from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

function formatClock(ms: number | null | undefined): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function SyncSettingsPanel() {
  const t = useT();
  const pushToast = useToastStore((s) => s.pushToast);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);

  const [status, setStatus] = useState<SyncStatusDto | null>(null);
  const [folderDraft, setFolderDraft] = useState('');
  const [passphraseDraft, setPassphraseDraft] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const next = await api.getSyncStatus();
      setStatus(next);
      setFolderDraft(next.folderPath ?? '');
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, [pushToast]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const applyConfig = async (
    nextFolder: string | null,
    nextEnabled: boolean,
    nextE2e: boolean,
    syncDraftFromServer = false,
  ) => {
    try {
      const updated = await api.configureSync(nextFolder, nextEnabled, nextE2e);
      setStatus(updated);
      if (syncDraftFromServer) {
        setFolderDraft(updated.folderPath ?? '');
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleChooseFolder = async () => {
    const picked = await api.pickFolder();
    if (!picked) return;
    setFolderDraft(picked);
    await applyConfig(
      picked,
      status?.enabled ?? true,
      status?.e2eEnabled ?? false,
      true,
    );
    pushToast({ tone: 'success', message: t('sync.folderSaved') });
  };

  const handleSaveFolderText = async () => {
    await applyConfig(
      folderDraft.trim() || null,
      status?.enabled ?? false,
      status?.e2eEnabled ?? false,
      true,
    );
    pushToast({ tone: 'success', message: t('sync.folderSaved') });
  };

  const handleSavePassphrase = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!passphraseDraft.trim()) return;
    setSavingPw(true);
    try {
      await api.setSyncPassphrase(passphraseDraft);
      setPassphraseDraft('');
      await loadStatus();
      pushToast({ tone: 'success', message: t('sync.passphraseSaved') });
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingPw(false);
    }
  };

  const handleClearPassphrase = async () => {
    try {
      await api.clearSyncPassphrase();
      await loadStatus();
      pushToast({ tone: 'success', message: t('sync.passphraseCleared') });
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      // Persist any edited folder path before syncing
      const effectiveFolder = folderDraft.trim() || status?.folderPath || null;
      if (effectiveFolder !== (status?.folderPath ?? null)) {
        await api.configureSync(
          effectiveFolder,
          status?.enabled ?? false,
          status?.e2eEnabled ?? false,
        );
      }
      const res = await api.syncNow();
      await loadStatus();
      if (res.appliedLines > 0) {
        await refreshActiveProject();
      }
      if (res.errors.length > 0) {
        pushToast({
          tone: 'error',
          message: res.errors.join(' | '),
          durationMs: 9000,
        });
      } else {
        pushToast({
          tone: 'success',
          message: t('sync.syncDoneToast', {
            pushed: res.pushedLines,
            applied: res.appliedLines,
          }),
        });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
      await loadStatus();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Folder & Auto-Sync */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud size={15} style={{ color: 'var(--fb-primary)' }} />
              <CardTitle>{t('sync.title')}</CardTitle>
            </div>
            {status?.lastSyncedAt ? (
              <Badge variant="success" dot className="tabular-nums text-[10px]">
                {t('sync.lastSynced', { time: formatClock(status.lastSyncedAt) })}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px]">
                {t('sync.neverSynced')}
              </Badge>
            )}
          </div>
          <CardDescription>{t('sync.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <Input
                label={t('sync.folderLabel')}
                placeholder="C:\Users\...\OneDrive\FerroBoardSync"
                value={folderDraft}
                onChange={(e) => setFolderDraft(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-9"
              onClick={() => void handleSaveFolderText()}
            >
              {t('common.save')}
            </Button>
            <Button
              variant="tonal"
              size="sm"
              className="h-9"
              onClick={() => void handleChooseFolder()}
            >
              <FolderOpen size={14} />
              {t('sync.chooseFolder')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3">
              <Switch
                checked={status?.enabled ?? false}
                onCheckedChange={(checked) =>
                  void applyConfig(
                    folderDraft.trim() || status?.folderPath || null,
                    checked,
                    status?.e2eEnabled ?? false,
                  )
                }
                aria-label={t('sync.autoSync')}
              />
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                  {t('sync.autoSync')}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('sync.autoSyncDesc')}
                </div>
              </div>
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={syncing || (!folderDraft.trim() && !status?.folderPath)}
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : undefined} />
              {syncing ? t('sync.syncing') : t('sync.syncNow')}
            </Button>
          </div>

          {status?.lastError ? (
            <div
              role="alert"
              className="flex items-start gap-2 p-2.5 text-xs"
              style={{
                background: 'var(--fb-error-container)',
                color: 'var(--fb-on-error-container)',
                borderRadius: 'var(--fb-radius-control)',
              }}
            >
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span className="break-words">{status.lastError}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* E2E Encryption */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock size={15} style={{ color: 'var(--fb-primary)' }} />
              <CardTitle>{t('sync.e2eTitle')}</CardTitle>
            </div>
            <Badge variant={status?.hasPassphrase ? 'success' : 'outline'}>
              {status?.hasPassphrase
                ? t('sync.passphraseSet')
                : t('sync.passphraseMissing')}
            </Badge>
          </div>
          <CardDescription>{t('sync.e2eDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                {t('sync.e2eToggle')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                Argon2id + AES-256-GCM (OS Credential Manager)
              </div>
            </div>
            <Switch
              checked={status?.e2eEnabled ?? false}
              onCheckedChange={(checked) =>
                void applyConfig(
                  folderDraft.trim() || status?.folderPath || null,
                  status?.enabled ?? false,
                  checked,
                )
              }
              aria-label={t('sync.e2eToggle')}
            />
          </div>

          <div
            className="flex items-start gap-2 p-2.5 text-[11px]"
            style={{
              background: 'var(--fb-warning-container)',
              color: 'var(--fb-on-warning-container)',
              borderRadius: 'var(--fb-radius-control)',
            }}
          >
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span>{t('sync.e2eWarning')}</span>
          </div>

          <form onSubmit={(e) => void handleSavePassphrase(e)} className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Input
                type="password"
                label={t('sync.passphraseLabel')}
                placeholder={t('sync.passphrasePlaceholder')}
                value={passphraseDraft}
                onChange={(e) => setPassphraseDraft(e.target.value)}
              />
            </div>
            <Button
              variant="tonal"
              size="sm"
              className="h-9"
              type="submit"
              disabled={savingPw || !passphraseDraft.trim()}
            >
              <KeyRound size={14} />
              {t('sync.savePassphrase')}
            </Button>
            {status?.hasPassphrase ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label={t('sync.clearPassphrase')}
                onClick={() => void handleClearPassphrase()}
              >
                <Trash2 size={14} />
              </Button>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {/* Device & Peers Status */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} style={{ color: 'var(--fb-primary)' }} />
            <CardTitle>{t('sync.devicesTitle')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <div
            className="flex items-center justify-between gap-2 p-2.5 text-xs"
            style={{
              background: 'var(--fb-surface-container-low)',
              borderRadius: '8px',
            }}
          >
            <span style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('sync.thisDevice')}
            </span>
            <code
              className="tabular-nums text-[11px] font-semibold"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {status?.deviceId ?? '—'}
            </code>
          </div>

          {status && status.peers.length > 0 ? (
            status.peers.map((peer) => (
              <div
                key={peer.deviceId}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                style={{
                  border: '1px solid var(--fb-outline-variant)',
                  borderRadius: '8px',
                }}
              >
                <code className="tabular-nums font-semibold">{peer.deviceId}</code>
                <div className="flex items-center gap-2">
                  {peer.encrypted ? (
                    <Badge variant="accent" className="text-[9px]">
                      E2E
                    </Badge>
                  ) : null}
                  <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {peer.lineCount} ops · {formatClock(peer.lastSeenAt)}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('sync.noPeers')}
            </p>
          )}

          {status && status.logs.length > 0 ? (
            <div className="mt-2 flex max-h-36 flex-col gap-1 overflow-y-auto pt-2" style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}>
              {status.logs.slice(0, 10).map((entry, idx) => (
                <div
                  key={`${entry.at}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="truncate" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {entry.message}
                  </span>
                  <span className="tabular-nums shrink-0 text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    {formatClock(entry.at)}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
