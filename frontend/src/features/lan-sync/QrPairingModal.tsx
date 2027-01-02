import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, ShieldCheck } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { PairingSessionDto } from '@/lib/types';
import { useLanSyncStore } from '@/stores/useLanSyncStore';
import { useVaultStore } from '@/stores/useVaultStore';

interface QrPairingModalProps {
  open: boolean;
  onClose: () => void;
}

export function QrPairingModal({ open, onClose }: QrPairingModalProps) {
  const t = useT();
  const vaults = useVaultStore((s) => s.vaults);
  const lastPairedDevice = useLanSyncStore((s) => s.lastPairedDevice);
  const clearLastPaired = useLanSyncStore((s) => s.clearLastPaired);

  const [selectedVaults, setSelectedVaults] = useState<string[]>([]);
  const [session, setSession] = useState<PairingSessionDto | null>(null);
  const [remainingSecs, setRemainingSecs] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSession(null);
      setError(null);
      setRemainingSecs(0);
      clearLastPaired();
      return;
    }
    const defaults = vaults.length > 0 ? vaults.map((v) => v.id) : ['default'];
    setSelectedVaults(defaults);
    setSession(null);
    setError(null);
    clearLastPaired();
  }, [open, vaults, clearLastPaired]);

  useEffect(() => {
    if (!session) return;
    const update = () => {
      const left = Math.max(0, Math.ceil((session.expiresAtMs - Date.now()) / 1000));
      setRemainingSecs(left);
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [session]);

  const toggleVault = (id: string) => {
    setSelectedVaults((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleGenerate = async () => {
    if (selectedVaults.length === 0) return;
    setGenerating(true);
    setError(null);
    clearLastPaired();
    try {
      const next = await api.createLanPairingQr(selectedVaults, 60);
      setSession(next);
      setRemainingSecs(next.ttlSecs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const expired = Boolean(session && remainingSecs === 0);
  const progressPct = useMemo(() => {
    if (!session || session.ttlSecs <= 0) return 0;
    return Math.max(0, Math.min(100, (remainingSecs / session.ttlSecs) * 100));
  }, [session, remainingSecs]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('lanSync.qrTitle')}
      description={t('lanSync.qrDesc')}
      maxWidth="34rem"
    >
      {lastPairedDevice ? (
        <div
          className="flex flex-col items-center gap-3 rounded-[var(--fb-radius-card)] p-6 text-center"
          style={{
            background: 'var(--fb-surface-container)',
            border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
          }}
        >
          <CheckCircle2 size={44} style={{ color: '#16a34a' }} />
          <div className="text-base font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
            {t('lanSync.qrPairedSuccess', { name: lastPairedDevice.deviceName })}
          </div>
          <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
            {t('lanSync.qrPairedDesc')}
          </p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {lastPairedDevice.allowedVaultIds.map((vid) => {
              const vName = vaults.find((v) => v.id === vid)?.name ?? vid;
              return (
                <Badge key={vid} variant="accent">
                  {vName}
                </Badge>
              );
            })}
          </div>
          <Button variant="primary" size="sm" onClick={onClose} className="mt-2">
            OK
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Vault ACL picker */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
              {t('lanSync.qrSelectVaults')}
            </span>
            <div className="flex flex-wrap gap-2">
              {(vaults.length > 0 ? vaults : [{ id: 'default', name: 'Personal', accentColor: '#5856D6' }]).map((v) => {
                const active = selectedVaults.includes(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => toggleVault(v.id)}
                    aria-pressed={active}
                    className="flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-opacity"
                    style={{
                      background: active ? 'var(--fb-primary-container)' : 'var(--fb-surface-container)',
                      color: active ? 'var(--fb-on-primary-container)' : 'var(--fb-on-surface-variant)',
                      border: `1px solid ${active ? 'var(--fb-primary)' : 'var(--fb-outline-variant)'}`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ background: v.accentColor }}
                    />
                    <span>{v.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error ? (
            <div
              className="rounded-[var(--fb-radius-card)] px-3 py-2 text-xs"
              style={{
                background: 'color-mix(in srgb, var(--fb-error, #ef4444) 12%, transparent)',
                color: 'var(--fb-error, #ef4444)',
              }}
            >
              {error}
            </div>
          ) : null}

          {!session ? (
            <Button
              variant="primary"
              size="md"
              disabled={generating || selectedVaults.length === 0}
              onClick={handleGenerate}
              className="w-full justify-center"
            >
              <QrCode size={16} />
              {t('lanSync.qrGenerateBtn')}
            </Button>
          ) : (
            <div className="flex flex-col items-center gap-3">
              {/* High-contrast white quiet-zone plate so QR stays scannable in Dark mode */}
              <div
                className="relative flex items-center justify-center rounded-2xl p-4 shadow-md"
                style={{ background: '#ffffff' }}
              >
                <div
                  className="h-[220px] w-[220px] transition-opacity"
                  style={{ opacity: expired ? 0.18 : 1 }}
                  // SVG is generated locally by Rust `qrcode` crate (trusted deterministic geometry)
                  dangerouslySetInnerHTML={{ __html: session.svg }}
                />
                {expired ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <span className="text-xs font-semibold text-slate-900">
                      {t('lanSync.qrExpired')}
                    </span>
                    <Button variant="primary" size="sm" onClick={handleGenerate}>
                      <RefreshCw size={13} />
                      {t('lanSync.qrRegenerateBtn')}
                    </Button>
                  </div>
                ) : null}
              </div>

              {/* TTL bar (GPU-only scaleX transform) */}
              <div className="w-full max-w-[260px]">
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="tabular-nums font-medium" style={{ color: expired ? 'var(--fb-error, #ef4444)' : 'var(--fb-on-surface-variant)' }}>
                    {expired ? t('lanSync.qrExpired') : t('lanSync.qrExpiresIn', { secs: remainingSecs })}
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[10px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                    <ShieldCheck size={12} />
                    {session.certFp.slice(0, 19)}…
                  </span>
                </div>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full"
                  style={{ background: 'var(--fb-surface-container-highest)' }}
                >
                  <div
                    className="h-full origin-left rounded-full"
                    style={{
                      background: expired ? 'var(--fb-error, #ef4444)' : 'var(--fb-primary)',
                      transform: `scaleX(${progressPct / 100})`,
                      transition: 'transform 350ms linear',
                    }}
                  />
                </div>
              </div>

              <div
                className="w-full rounded-[var(--fb-radius-card)] p-3 text-[11px] leading-relaxed"
                style={{
                  background: 'var(--fb-surface-container)',
                  color: 'var(--fb-on-surface-variant)',
                }}
              >
                <div>{t('lanSync.qrStep1')}</div>
                <div>{t('lanSync.qrStep2')}</div>
                <div>{t('lanSync.qrStep3')}</div>
              </div>

              <Button variant="secondary" size="sm" onClick={handleGenerate} disabled={generating}>
                <RefreshCw size={13} />
                {t('lanSync.qrRegenerateBtn')}
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
