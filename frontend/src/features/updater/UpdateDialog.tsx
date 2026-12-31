import { Download, RefreshCw } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { formatBytes } from '@/lib/format';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useUpdaterStore } from '@/stores/useUpdaterStore';

export function UpdateDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const availableVersion = useUpdaterStore((s) => s.availableVersion);
  const releaseDate = useUpdaterStore((s) => s.releaseDate);
  const releaseNotes = useUpdaterStore((s) => s.releaseNotes);
  const status = useUpdaterStore((s) => s.status);
  const progressPercent = useUpdaterStore((s) => s.progressPercent);
  const downloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const totalBytes = useUpdaterStore((s) => s.totalBytes);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const downloadAndInstall = useUpdaterStore((s) => s.downloadAndInstall);

  const isOpen = activeOverlay?.kind === 'update-dialog';
  const busy = status === 'downloading' || status === 'ready';

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('updater.dialogTitle')}
      maxWidth="30rem"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="accent" className="tabular-nums">
            {t('updater.versionChange', {
              current: currentVersion,
              next: availableVersion ?? '?',
            })}
          </Badge>
          {releaseDate ? (
            <span
              className="tabular-nums text-[11px]"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {releaseDate.slice(0, 10)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <span
            className="text-xs font-semibold"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {t('updater.releaseNotes')}
          </span>
          <div
            className="max-h-48 overflow-y-auto whitespace-pre-wrap p-3 text-xs leading-relaxed"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-input)',
              color: 'var(--fb-on-surface)',
            }}
          >
            {releaseNotes?.trim() || t('updater.noNotes')}
          </div>
        </div>

        {status === 'downloading' || status === 'ready' ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span>
                {status === 'ready'
                  ? t('updater.restarting')
                  : t('updater.downloading', { percent: progressPercent })}
              </span>
              {totalBytes > 0 ? (
                <span
                  className="tabular-nums text-[11px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {formatBytes(downloadedBytes)} / {formatBytes(totalBytes)}
                </span>
              ) : null}
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ background: 'var(--fb-surface-container-highest)' }}
            >
              <div
                className="h-full origin-left rounded-full transition-transform duration-200"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, progressPercent / 100))})`,
                  background: 'var(--fb-primary)',
                }}
              />
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="px-3 py-2 text-xs"
            style={{
              background: 'var(--fb-error-container)',
              color: 'var(--fb-on-error-container)',
              borderRadius: 'var(--fb-radius-input)',
            }}
          >
            {t('updater.errorPrefix', { message: errorMessage })}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={closeOverlay}>
            {t('updater.later')}
          </Button>
          <Button
            variant="primary"
            disabled={busy || !availableVersion}
            onClick={() => void downloadAndInstall()}
          >
            {busy ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Download size={14} />
            )}
            {status === 'ready'
              ? t('updater.restarting')
              : t('updater.installAndRestart')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
