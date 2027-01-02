import { useEffect, useRef, useState } from 'react';
import { Wifi } from 'lucide-react';

import { Badge, Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { useLanSyncStore } from '@/stores/useLanSyncStore';
import { usePresentationStore } from '@/stores/usePresentationStore';

export function LanSyncTopbarIndicator() {
  const t = useT();
  const status = useLanSyncStore((s) => s.status);
  const syncPulseActive = useLanSyncStore((s) => s.syncPulseActive);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!status?.running) return null;

  const connected = status.connectedCount;
  const primaryUrl = status.urls[0] ?? `https://127.0.0.1:${status.port}`;

  return (
    <div ref={ref} className="relative flex items-center">
      <Tooltip content={t('lanSync.topbarTooltip', { count: connected })}>
        <Button
          variant={connected > 0 ? 'tonal' : 'ghost'}
          size="sm"
          data-tour-id="topbar.lan-sync-indicator"
          onClick={() => setOpen((v) => !v)}
          className="h-7 gap-1 px-2 text-[11px]"
          aria-label={t('lanSync.topbarTooltip', { count: connected })}
        >
          <span
            className="inline-flex items-center justify-center"
            style={{
              color: connected > 0 ? '#16a34a' : 'var(--fb-on-surface-variant)',
              transform: syncPulseActive ? 'scale(1.22)' : 'scale(1)',
              transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <Wifi size={13} />
          </span>
          <span className="tabular-nums">{connected}</span>
        </Button>
      </Tooltip>

      {open ? (
        <div
          className="absolute right-0 top-9 z-50 w-64 rounded-[var(--fb-radius-card)] p-3 shadow-xl"
          style={{
            background: 'var(--fb-surface-container-low, var(--fb-surface))',
            border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
            color: 'var(--fb-on-surface)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">{t('lanSync.title')}</span>
            <Badge variant="success" dot>
              {t('lanSync.connectedBadge', { count: connected })}
            </Badge>
          </div>
          <div className="mt-1.5 font-mono text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
            {primaryUrl}
          </div>
          {connected === 0 ? (
            <p className="m-0 mt-1.5 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('lanSync.topbarNoDevices')}
            </p>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            className="mt-2.5 w-full justify-center"
            onClick={() => {
              setOpen(false);
              openOverlay({ kind: 'settings', tab: 'lan-sync' });
            }}
          >
            {t('lanSync.topbarOpenSettings')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
