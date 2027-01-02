import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Monitor,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Wifi,
  WifiOff,
} from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Switch,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import { useLanSyncStore } from '@/stores/useLanSyncStore';
import { useToastStore } from '@/stores/useToastStore';
import { useVaultStore } from '@/stores/useVaultStore';

import { QrPairingModal } from './QrPairingModal';

function DeviceIcon({ type }: { type: string }) {
  if (type === 'tablet' || type === 'ipad') return <Tablet size={16} />;
  if (type === 'pc' || type === 'desktop') return <Monitor size={16} />;
  return <Smartphone size={16} />;
}

function formatLastSeen(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function LanSyncSettingsPanel() {
  const t = useT();
  const pushToast = useToastStore((s) => s.pushToast);
  const vaults = useVaultStore((s) => s.vaults);

  const status = useLanSyncStore((s) => s.status);
  const devices = useLanSyncStore((s) => s.devices);
  const diagnostics = useLanSyncStore((s) => s.diagnostics);
  const loading = useLanSyncStore((s) => s.loading);
  const error = useLanSyncStore((s) => s.error);
  const hydrate = useLanSyncStore((s) => s.hydrate);
  const refreshDiagnostics = useLanSyncStore((s) => s.refreshDiagnostics);
  const startHub = useLanSyncStore((s) => s.startHub);
  const stopHub = useLanSyncStore((s) => s.stopHub);
  const updateDeviceVaults = useLanSyncStore((s) => s.updateDeviceVaults);
  const revokeDevice = useLanSyncStore((s) => s.revokeDevice);

  const [qrOpen, setQrOpen] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'fp' | 'cmd' | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const running = Boolean(status?.running);
  const primaryUrl = status?.urls[0] ?? `https://127.0.0.1:${status?.port ?? 27443}`;

  const handleToggleHub = async (checked: boolean) => {
    if (checked) {
      await startHub(status?.port ?? 27443);
    } else {
      await stopHub();
    }
  };

  const handleToggleDeviceVault = async (deviceId: string, currentVaults: string[], vaultId: string) => {
    const next = currentVaults.includes(vaultId)
      ? currentVaults.filter((v) => v !== vaultId)
      : [...currentVaults, vaultId];
    if (next.length === 0) return;
    try {
      await updateDeviceVaults(deviceId, next);
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRevoke = async (deviceId: string) => {
    try {
      await revokeDevice(deviceId);
      setConfirmRevokeId(null);
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const copyText = async (text: string, which: 'fp' | 'cmd') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Hub Control Card */}
      <Card data-tour-id="lan-sync.hub-toggle">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              {running ? (
                <Wifi size={16} style={{ color: '#16a34a' }} />
              ) : (
                <WifiOff size={16} style={{ color: 'var(--fb-on-surface-variant)' }} />
              )}
              <span>{t('lanSync.title')}</span>
              {running ? (
                <Badge variant="success" dot>
                  {t('lanSync.connectedBadge', { count: status?.connectedCount ?? 0 })}
                </Badge>
              ) : (
                <Badge variant="outline">{t('lanSync.statusStopped')}</Badge>
              )}
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              {t('lanSync.subtitle')}
            </CardDescription>
          </div>
          <Switch
            checked={running}
            disabled={loading}
            onCheckedChange={handleToggleHub}
            aria-label={t('lanSync.hubToggleTitle')}
          />
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--fb-radius-card)] px-3 py-2 text-xs"
            style={{ background: 'var(--fb-surface-container)' }}
          >
            <span className="font-mono text-[11px]" style={{ color: running ? 'var(--fb-on-surface)' : 'var(--fb-on-surface-variant)' }}>
              {running
                ? t('lanSync.statusBroadcasting', { url: primaryUrl })
                : t('lanSync.statusStopped')}
            </span>
            <Button
              variant="primary"
              size="sm"
              data-tour-id="lan-sync.pair-btn"
              disabled={!running}
              onClick={() => setQrOpen(true)}
            >
              <QrCode size={14} />
              {t('lanSync.pairNewBtn')}
            </Button>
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
        </CardContent>
      </Card>

      {/* Paired Devices & Vault ACL */}
      <Card data-tour-id="lan-sync.devices-list">
        <CardHeader>
          <CardTitle className="text-sm">{t('lanSync.devicesTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {devices.length === 0 ? (
            <p className="m-0 py-4 text-center text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('lanSync.devicesEmpty')}
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {devices.map((dev) => {
                const isConfirming = confirmRevokeId === dev.deviceId;
                return (
                  <div
                    key={dev.deviceId}
                    className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3"
                    style={{
                      background: 'var(--fb-surface-container)',
                      opacity: dev.revoked ? 0.6 : 1,
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                          style={{
                            background: dev.online
                              ? 'color-mix(in srgb, #16a34a 15%, transparent)'
                              : 'var(--fb-surface-container-highest)',
                            color: dev.online ? '#16a34a' : 'var(--fb-on-surface-variant)',
                          }}
                        >
                          <DeviceIcon type={dev.deviceType} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                              {dev.deviceName}
                            </span>
                            {dev.revoked ? (
                              <Badge variant="outline">{t('lanSync.deviceRevoked')}</Badge>
                            ) : dev.online ? (
                              <Badge variant="success" dot>{t('lanSync.deviceOnline')}</Badge>
                            ) : (
                              <Badge variant="outline">{t('lanSync.deviceOffline')}</Badge>
                            )}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                            {t('lanSync.lastSyncLabel', { time: formatLastSeen(dev.lastSeenAt) })}
                          </div>
                        </div>
                      </div>

                      {!dev.revoked ? (
                        isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <Button variant="destructive" size="sm" onClick={() => handleRevoke(dev.deviceId)}>
                              {t('lanSync.revokeConfirm')}
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setConfirmRevokeId(null)}>
                              {t('lanSync.cancelBtn')}
                            </Button>
                          </div>
                        ) : (
                          <Button variant="ghost" size="sm" onClick={() => setConfirmRevokeId(dev.deviceId)}>
                            {t('lanSync.revokeBtn')}
                          </Button>
                        )
                      ) : null}
                    </div>

                    {!dev.revoked && vaults.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="mr-1 text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                          {t('lanSync.vaultAclLabel')}:
                        </span>
                        {vaults.map((v) => {
                          const allowed = dev.allowedVaultIds.includes(v.id);
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => handleToggleDeviceVault(dev.deviceId, dev.allowedVaultIds, v.id)}
                              aria-pressed={allowed}
                              className="cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-medium transition-opacity"
                              style={{
                                background: allowed ? 'var(--fb-primary-container)' : 'transparent',
                                color: allowed ? 'var(--fb-on-primary-container)' : 'var(--fb-on-surface-variant)',
                                border: `1px solid ${allowed ? 'var(--fb-primary)' : 'var(--fb-outline-variant)'}`,
                              }}
                            >
                              {v.name}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* LAN Diagnostics Panel */}
      <Card data-tour-id="lan-sync.diagnostics">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm">{t('lanSync.diagTitle')}</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => void refreshDiagnostics()}>
            <RefreshCw size={13} />
            {t('lanSync.diagRefresh')}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-[var(--fb-radius-card)] p-2.5" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('lanSync.diagRealIps')}
              </div>
              <div className="mt-1 flex flex-wrap gap-1 font-mono text-[11px]">
                {diagnostics && diagnostics.realLanIps.length > 0 ? (
                  diagnostics.realLanIps.map((i) => (
                    <Badge key={i.ip} variant="accent">{i.ip}</Badge>
                  ))
                ) : (
                  <span style={{ color: 'var(--fb-on-surface-variant)' }}>—</span>
                )}
              </div>
            </div>

            <div className="rounded-[var(--fb-radius-card)] p-2.5" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('lanSync.diagMdns')}
              </div>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant={diagnostics?.mdnsActive ? 'success' : 'outline'} dot>
                  {diagnostics?.mdnsActive ? t('lanSync.diagMdnsActive') : t('lanSync.diagMdnsInactive')}
                </Badge>
                <span className="tabular-nums font-mono text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  :{diagnostics?.port ?? status?.port ?? 27443}
                </span>
              </div>
            </div>

            <div className="rounded-[var(--fb-radius-card)] p-2.5" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('lanSync.diagProfile')}
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                {diagnostics?.networkProfile === 'public' ? (
                  <Badge variant="warning" dot>Public Wi-Fi</Badge>
                ) : (
                  <Badge variant="success" dot>{diagnostics?.networkProfile ?? 'unknown'}</Badge>
                )}
              </div>
            </div>

            <div className="rounded-[var(--fb-radius-card)] p-2.5" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                {t('lanSync.diagFirewall')}
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                {diagnostics?.firewallRulePresent ? (
                  <Badge variant="success"><ShieldCheck size={11} /> {t('lanSync.diagFirewallOk')}</Badge>
                ) : (
                  <Badge variant="warning"><ShieldAlert size={11} /> {t('lanSync.diagFirewallMissing')}</Badge>
                )}
              </div>
            </div>
          </div>

          {diagnostics?.tlsFingerprint ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--fb-radius-card)] px-3 py-2" style={{ background: 'var(--fb-surface-container)' }}>
              <div className="min-w-0">
                <div className="text-[10px] font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('lanSync.diagTlsFp')}
                </div>
                <div className="truncate font-mono text-[11px]" style={{ color: 'var(--fb-on-surface)' }}>
                  {diagnostics.tlsFingerprint}
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => copyText(diagnostics.tlsFingerprint, 'fp')}>
                {copiedKey === 'fp' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'fp' ? t('lanSync.diagCopied') : 'Copy'}
              </Button>
            </div>
          ) : null}

          {diagnostics && diagnostics.filteredVirtualAdapters.length > 0 ? (
            <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              <strong>{t('lanSync.diagFilteredAdapters')}:</strong>{' '}
              {diagnostics.filteredVirtualAdapters.join(', ')}
            </div>
          ) : null}

          {diagnostics && diagnostics.warnings.length > 0 ? (
            <div
              className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3"
              style={{
                background: 'color-mix(in srgb, #f59e0b 12%, transparent)',
                border: '1px solid color-mix(in srgb, #f59e0b 35%, transparent)',
              }}
            >
              {diagnostics.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2 text-[11px]" style={{ color: 'var(--fb-on-surface)' }}>
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: '#d97706' }} />
                  <span>{w}</span>
                </div>
              ))}
              {!diagnostics.firewallRulePresent ? (
                <div className="flex items-center gap-2 pt-1">
                  <code
                    className="min-w-0 flex-1 truncate rounded px-2 py-1 text-[10px]"
                    style={{ background: 'var(--fb-surface-container-highest)' }}
                  >
                    {diagnostics.firewallFixCommand}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => copyText(diagnostics.firewallFixCommand, 'cmd')}
                  >
                    {copiedKey === 'cmd' ? <Check size={12} /> : <Copy size={12} />}
                    {copiedKey === 'cmd' ? t('lanSync.diagCopied') : t('lanSync.diagCopyCmd')}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
            {t('lanSync.diagApIsolationHint')}
          </p>
        </CardContent>
      </Card>

      <QrPairingModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
