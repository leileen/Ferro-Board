import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileText,
  HardDrive,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatBytes, formatTimestamp } from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  BackupEntry,
  IntegrityCheckReport,
  OrphanCleanupReport,
  StorageDiagnostics,
} from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface DataDiagnosticsPanelProps {
  backups: BackupEntry[];
  onBackupsChanged: (next: BackupEntry[]) => void;
  onStatus: (msg: string | null) => void;
}

export function DataDiagnosticsPanel({
  backups,
  onBackupsChanged,
  onStatus,
}: DataDiagnosticsPanelProps) {
  const t = useT();
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const projects = useWorkspaceStore((s) => s.projects);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const pushToast = useToastStore((s) => s.pushToast);

  const [diag, setDiag] = useState<StorageDiagnostics | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityCheckReport | null>(null);
  const [orphanReport, setOrphanReport] = useState<OrphanCleanupReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<BackupEntry | null>(null);

  const loadDiag = useCallback(async () => {
    try {
      setDiag(await api.getStorageDiagnostics());
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void loadDiag();
  }, [loadDiag, backups.length]);

  const handleIntegrity = async () => {
    setBusy('integrity');
    try {
      const report = await api.runIntegrityCheck();
      setIntegrity(report);
      onStatus(
        report.ok
          ? t('diagnostics.integrityOk')
          : `${t('diagnostics.integrityFail')}: ${report.messages.join('; ')}`,
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleVacuum = async () => {
    setBusy('vacuum');
    try {
      const res = await api.runDbVacuum();
      await loadDiag();
      onStatus(
        t('diagnostics.vacuumDone', {
          reclaimed: formatBytes(res.reclaimedBytes),
          after: formatBytes(res.afterBytes),
        }),
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleScanOrphans = async () => {
    setBusy('scan');
    try {
      const report = await api.scanOrphanAttachments();
      setOrphanReport(report);
    } catch (err) {
      onStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCleanOrphans = async () => {
    setBusy('clean');
    try {
      const report = await api.cleanupOrphanAttachments();
      setOrphanReport(report);
      await loadDiag();
      onStatus(
        t('diagnostics.orphansCleaned', {
          count: report.deletedCount,
          bytes: formatBytes(report.orphanBytes),
        }),
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreConfirmed = async (entry: BackupEntry) => {
    setConfirmRestore(null);
    setBusy('restore');
    try {
      const res = await api.restoreBackup(entry.filename);
      useUndoStore.getState().clear();
      await refreshActiveProject();
      onBackupsChanged(await api.listBackups());
      await loadDiag();
      pushToast({
        tone: 'success',
        message: t('diagnostics.restoreSuccess', {
          file: res.restoredFrom,
          backup: res.preRestoreBackup,
        }),
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportReport = async (format: 'markdown' | 'html') => {
    if (!activeProjectId) return;
    const proj = projects.find((p) => p.id === activeProjectId);
    const slug = (proj?.key || 'project').toLowerCase();
    const ext = format === 'html' ? 'html' : 'md';
    const dest = await api.saveReportFile(`${slug}-report.${ext}`, ext);
    if (!dest) return;
    try {
      await api.exportProjectReport(activeProjectId, format, dest);
      onStatus(t('migration.reportExported', { path: dest }));
    } catch (err) {
      onStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const total = diag && diag.totalBytes > 0 ? diag.totalBytes : 1;
  const dbPct = diag ? ((diag.dbBytes + diag.walBytes + diag.shmBytes) / total) * 100 : 0;
  const attPct = diag ? (diag.attachmentsBytes / total) * 100 : 0;
  const bakPct = diag ? (diag.backupsBytes / total) * 100 : 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Storage Breakdown & Health */}
      <div className="fb-setting-group" data-setting-row="diagnostics-panel">
        <div className="fb-setting-row fb-setting-row-stack">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <HardDrive size={13} />
                {t('diagnostics.title')}
              </div>
              <p className="m-0 mt-0.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('diagnostics.desc')}
              </p>
            </div>
            {diag ? (
              <Badge variant="outline" className="tabular-nums">
                {formatBytes(diag.totalBytes)}
              </Badge>
            ) : null}
          </div>

          {diag ? (
            <div className="flex flex-col gap-2">
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-full"
                style={{ background: 'var(--fb-surface-container-highest)' }}
                aria-label={t('diagnostics.title')}
              >
                <div style={{ width: `${dbPct}%`, background: 'var(--fb-primary)' }} />
                <div style={{ width: `${attPct}%`, background: '#10b981' }} />
                <div style={{ width: `${bakPct}%`, background: '#f59e0b' }} />
              </div>
              <div className="flex flex-wrap gap-3 text-[11px]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: 'var(--fb-primary)' }} />
                  SQLite DB: <strong className="tabular-nums">{formatBytes(diag.dbBytes + diag.walBytes + diag.shmBytes)}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: '#10b981' }} />
                  Attachments ({diag.attachmentsCount}): <strong className="tabular-nums">{formatBytes(diag.attachmentsBytes)}</strong>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: '#f59e0b' }} />
                  Backups ({diag.backupsCount}): <strong className="tabular-nums">{formatBytes(diag.backupsBytes)}</strong>
                </span>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void handleIntegrity()}>
              <Database size={13} />
              {t('diagnostics.integrityBtn')}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void handleVacuum()}>
              <Sparkles size={13} />
              {t('diagnostics.vacuumBtn')}
            </Button>
            <Button variant="tonal" size="sm" disabled={busy !== null} onClick={() => void handleScanOrphans()}>
              <Trash2 size={13} />
              {t('diagnostics.scanOrphansBtn')}
            </Button>
            {orphanReport && orphanReport.orphanFiles.length > 0 && orphanReport.deletedCount === 0 ? (
              <Button variant="destructive" size="sm" disabled={busy !== null} onClick={() => void handleCleanOrphans()}>
                {t('diagnostics.cleanOrphansConfirm', {
                  count: orphanReport.orphanFiles.length,
                  bytes: formatBytes(orphanReport.orphanBytes),
                })}
              </Button>
            ) : null}
          </div>

          {integrity ? (
            <div
              className="flex items-center gap-2 rounded-[var(--fb-radius-input)] px-3 py-2 text-xs"
              style={{
                background: integrity.ok ? 'var(--fb-success-container)' : 'var(--fb-error-container)',
                color: integrity.ok ? 'var(--fb-on-success-container)' : 'var(--fb-on-error-container)',
              }}
            >
              {integrity.ok ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
              <span>
                {integrity.ok ? t('diagnostics.integrityOk') : integrity.messages.join('; ')}
              </span>
            </div>
          ) : null}

          {orphanReport && orphanReport.orphanFiles.length === 0 ? (
            <p className="m-0 text-[11px]" style={{ color: 'var(--fb-success)' }}>
              {t('diagnostics.noOrphans')}
            </p>
          ) : null}
        </div>
      </div>

      {/* 1-Click WAL-Safe Restore List Hint */}
      {backups.some((b) => b.format === 'sqlite') ? (
        <div className="fb-setting-group">
          <div className="fb-setting-row fb-setting-row-stack">
            <div className="text-xs font-semibold">{t('diagnostics.restoreTitle')}</div>
            <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('diagnostics.restoreDesc')}
            </p>
            <ul className="m-0 flex max-h-44 list-none flex-col gap-1.5 overflow-y-auto p-0">
              {backups
                .filter((b) => b.format === 'sqlite')
                .map((b) => (
                  <li
                    key={b.path}
                    className="flex items-center justify-between gap-2 rounded-[var(--fb-radius-badge)] px-2.5 py-1.5 text-[11px]"
                    style={{ background: 'var(--fb-surface-container)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono">{b.filename}</span>
                        <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                          {b.reason}
                        </Badge>
                      </div>
                      <div className="tabular-nums text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                        {formatBytes(b.sizeBytes)} · {b.projectCount}P / {b.taskCount}T · {formatTimestamp(b.modifiedAt)}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => setConfirmRestore(b)}
                    >
                      <RotateCcw size={12} />
                      {t('diagnostics.restoreBtn')}
                    </Button>
                  </li>
                ))}
            </ul>
            {confirmRestore ? (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--fb-radius-input)] px-3 py-2 text-xs"
                style={{
                  background: 'var(--fb-warning-container)',
                  color: 'var(--fb-on-warning-container)',
                }}
              >
                <span>{t('diagnostics.restoreConfirmPrompt', { file: confirmRestore.filename })}</span>
                <div className="flex gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRestore(null)}>
                    {t('common.cancel')}
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => void handleRestoreConfirmed(confirmRestore)}>
                    {t('diagnostics.restoreConfirmBtn')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Project Report Export (Markdown / HTML-PDF) */}
      <div className="fb-setting-group">
        <div className="fb-setting-row">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <FileText size={13} />
              {t('migration.reportTitle')}
            </div>
            <p className="m-0 mt-0.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('migration.reportDesc')}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeProjectId}
              onClick={() => void handleExportReport('markdown')}
            >
              Markdown
            </Button>
            <Button
              variant="tonal"
              size="sm"
              disabled={!activeProjectId}
              onClick={() => void handleExportReport('html')}
            >
              HTML / PDF
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
