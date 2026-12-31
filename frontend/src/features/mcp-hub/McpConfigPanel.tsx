import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Code2,
  Copy,
  Terminal,
  Wand2,
  Wind,
} from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { McpClient, McpEnvironment } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';

const CLIENT_ICON: Record<McpClient, typeof Bot> = {
  cursor: Terminal,
  claude: Bot,
  windsurf: Wind,
  vscode: Code2,
};

export function McpConfigPanel({
  onStatus,
}: {
  onStatus?: (msg: string | null) => void;
}) {
  const t = useT();
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [env, setEnv] = useState<McpEnvironment | null>(null);
  const [selectedClient, setSelectedClient] = useState<McpClient>('cursor');
  const [previewJson, setPreviewJson] = useState('');
  const [previewPath, setPreviewPath] = useState('');
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshEnv = async () => {
    try {
      const next = await api.getMcpEnvironment();
      setEnv(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void refreshEnv();
  }, []);

  useEffect(() => {
    let active = true;
    setError(null);
    if (!api.isTauri()) {
      const sample =
        selectedClient === 'vscode'
          ? {
              servers: {
                'ferro-board': {
                  type: 'stdio',
                  command: 'ferroboard.exe',
                  args: ['mcp'],
                  env: { FERROBOARD_STORE: 'OpenBoard.sqlite' },
                },
              },
            }
          : {
              mcpServers: {
                'ferro-board': {
                  command: 'ferroboard.exe',
                  args: ['mcp'],
                  env: { FERROBOARD_STORE: 'OpenBoard.sqlite' },
                },
              },
            };
      setPreviewJson(JSON.stringify(sample, null, 2));
      return;
    }
    void api
      .generateMcpConfig(selectedClient)
      .then((res) => {
        if (!active) return;
        setPreviewJson(res.json);
        setPreviewPath(res.configPath);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [selectedClient]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(previewJson);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleInstall = async () => {
    if (!api.isTauri()) return;
    setInstalling(true);
    setError(null);
    onStatus?.(null);
    try {
      const res = await api.installMcpConfig(selectedClient);
      setPreviewJson(res.json);
      setPreviewPath(res.configPath);
      await refreshEnv();
      const clientName =
        env?.clients.find((c) => c.client === selectedClient)?.displayName ??
        selectedClient;
      onStatus?.(
        res.backupPath
          ? t('mcp.installedMsg', { client: clientName })
          : t('mcp.installedNewMsg', { client: clientName }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Card>
      <CardHeader className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Wand2 size={14} />
            {t('mcp.hubTitle')}
          </CardTitle>
          <Button
            variant="tonal"
            size="sm"
            onClick={() => openOverlay({ kind: 'agent-activity' })}
          >
            <Activity size={13} />
            {t('mcp.openAgentFeed')}
          </Button>
        </div>
        <CardDescription>{t('mcp.hubDesc')}</CardDescription>
      </CardHeader>

      {env ? (
        <div
          className="mb-3 flex flex-col gap-1 px-3 py-2 font-mono text-[11px]"
          style={{
            background: 'var(--fb-surface-container)',
            borderRadius: 'var(--fb-radius-input)',
            color: 'var(--fb-on-surface-variant)',
          }}
        >
          <div className="flex items-center gap-2 break-all">
            <span className="shrink-0 font-sans font-semibold">
              {t('mcp.binaryLabel')}:
            </span>
            <span>{env.exePath}</span>
          </div>
          {!env.exeExists && api.isTauri() ? (
            <span className="font-sans" style={{ color: 'var(--fb-error)' }}>
              {t('mcp.binaryMissing')}
            </span>
          ) : null}
          <div className="flex items-center gap-2 break-all">
            <span className="shrink-0 font-sans font-semibold">
              {t('mcp.dbPathLabel')}:
            </span>
            <span>{env.dbPath}</span>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(env?.clients ?? []).map((item) => {
          const Icon = CLIENT_ICON[item.client];
          const active = item.client === selectedClient;
          return (
            <button
              key={item.client}
              type="button"
              onClick={() => setSelectedClient(item.client)}
              className="flex cursor-pointer flex-col items-start gap-1.5 rounded-[var(--fb-radius-control)] p-3 text-left transition-all hover:opacity-95"
              style={{
                borderRadius: 'var(--fb-radius-control, 14px)',
                background: active
                  ? 'var(--fb-primary-container)'
                  : 'var(--fb-surface-container)',
                color: active
                  ? 'var(--fb-on-primary-container)'
                  : 'var(--fb-on-surface)',
                border: active
                  ? '1px solid var(--fb-primary)'
                  : '1px solid var(--fb-card-border)',
              }}
            >
              <Icon size={15} />
              <span className="text-xs font-semibold">{item.displayName}</span>
              <Badge
                variant={item.configured ? 'success' : 'outline'}
                className="px-1.5 py-0 text-[10px]"
              >
                {item.configured ? t('mcp.configured') : t('mcp.notConfigured')}
              </Badge>
            </button>
          );
        })}
      </div>

      {previewPath ? (
        <p
          className="m-0 mt-3 break-all font-mono text-[10px]"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {previewPath}
        </p>
      ) : null}

      <pre
        className="m-0 mt-2 max-h-48 overflow-auto p-3 font-mono text-[11px]"
        style={{
          background: 'var(--fb-surface-container)',
          borderRadius: 'var(--fb-radius-input)',
          color: 'var(--fb-on-surface)',
          border: '1px solid var(--fb-card-border)',
        }}
      >
        {previewJson}
      </pre>

      {error ? (
        <p
          role="alert"
          className="m-0 mt-2 text-xs"
          style={{ color: 'var(--fb-error)' }}
        >
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={handleCopy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? t('common.copied') : t('mcp.copyJson')}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={installing || !api.isTauri()}
          onClick={() => void handleInstall()}
        >
          <Wand2 size={13} />
          {t('mcp.autoConfigure')}
        </Button>
      </div>
    </Card>
  );
}
