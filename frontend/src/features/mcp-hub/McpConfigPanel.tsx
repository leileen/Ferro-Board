import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Braces,
  Check,
  Code2,
  Copy,
  FileCode2,
  FolderOpen,
  RotateCcw,
  Sparkles,
  Terminal,
  Wand2,
  Wind,
  Wrench,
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
import type {
  McpClient,
  McpConfigFormat,
  McpEnvironment,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';

const CUSTOM_PATHS_STORAGE_KEY = 'ferro-board.mcp.custom-paths';

const CLIENT_ICON: Record<McpClient, typeof Bot> = {
  codex: Terminal,
  antigravity: Sparkles,
  claude: Bot,
  'claude-code': Terminal,
  cursor: Code2,
  windsurf: Wind,
  vscode: FileCode2,
  cline: Wrench,
  zed: Braces,
};

function loadCustomPaths(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PATHS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function saveCustomPaths(paths: Record<string, string>) {
  try {
    window.localStorage.setItem(CUSTOM_PATHS_STORAGE_KEY, JSON.stringify(paths));
  } catch {
    // non-fatal
  }
}

function buildGenericSnippet(
  format: McpConfigFormat,
  exePath: string,
  dbPath: string,
): string {
  if (format === 'toml') {
    const escExe = exePath.replace(/\\/g, '\\\\');
    const escDb = dbPath.replace(/\\/g, '\\\\');
    return `[mcp_servers.ferro-board]\ncommand = "${escExe}"\nargs = []\n\n[mcp_servers.ferro-board.env]\nFERROBOARD_STORE = "${escDb}"`;
  }
  return JSON.stringify(
    {
      mcpServers: {
        'ferro-board': {
          command: exePath,
          args: [],
          env: { FERROBOARD_STORE: dbPath },
        },
      },
    },
    null,
    2,
  );
}

type HubMode = 'clients' | 'generic-json' | 'generic-toml';

export function McpConfigPanel({
  onStatus,
}: {
  onStatus?: (msg: string | null) => void;
}) {
  const t = useT();
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [env, setEnv] = useState<McpEnvironment | null>(null);
  const [customPaths, setCustomPaths] = useState<Record<string, string>>(() =>
    typeof window !== 'undefined' ? loadCustomPaths() : {},
  );
  const [mode, setMode] = useState<HubMode>('clients');
  const [selectedClient, setSelectedClient] = useState<McpClient>('codex');
  const [previewContent, setPreviewContent] = useState('');
  const [previewPath, setPreviewPath] = useState('');
  const [previewFormat, setPreviewFormat] = useState<McpConfigFormat>('toml');
  const [previewCliCmd, setPreviewCliCmd] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'config' | 'cli' | null>(null);
  const [installing, setInstalling] = useState(false);
  const [testingMcp, setTestingMcp] = useState(false);
  const [selfTestResult, setSelfTestResult] = useState<import('@/lib/types').McpSelfTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshEnv = useCallback(
    async (overrides = customPaths) => {
      try {
        const next = await api.getMcpEnvironment(overrides);
        setEnv(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [customPaths],
  );

  useEffect(() => {
    void refreshEnv(customPaths);
  }, [refreshEnv, customPaths]);

  const selectedStatus = useMemo(
    () => env?.clients.find((c) => c.client === selectedClient) ?? null,
    [env, selectedClient],
  );
  const activeCustomPath = customPaths[selectedClient] ?? '';

  useEffect(() => {
    if (mode !== 'clients') {
      const fmt: McpConfigFormat = mode === 'generic-toml' ? 'toml' : 'json';
      const exe = env?.exePath || 'ferro-mcp.exe';
      const db = env?.dbPath || 'OpenBoard.sqlite';
      setPreviewFormat(fmt);
      setPreviewContent(buildGenericSnippet(fmt, exe, db));
      setPreviewPath('');
      setPreviewCliCmd(null);
      return;
    }

    let active = true;
    setError(null);
    const exe = env?.exePath || 'ferro-mcp.exe';
    const db = env?.dbPath || 'OpenBoard.sqlite';

    if (!api.isTauri()) {
      const isToml = selectedClient === 'codex';
      const fmt: McpConfigFormat = isToml ? 'toml' : 'json';
      let sample = '';
      if (isToml) {
        sample = buildGenericSnippet('toml', exe, db);
      } else if (selectedClient === 'vscode') {
        sample = JSON.stringify(
          {
            servers: {
              'ferro-board': {
                type: 'stdio',
                command: exe,
                args: ['mcp'],
                env: { FERROBOARD_STORE: db },
              },
            },
          },
          null,
          2,
        );
      } else if (selectedClient === 'zed') {
        sample = JSON.stringify(
          {
            context_servers: {
              'ferro-board': {
                command: {
                  path: exe,
                  args: ['mcp'],
                  env: { FERROBOARD_STORE: db },
                },
              },
            },
          },
          null,
          2,
        );
      } else {
        sample = buildGenericSnippet('json', exe, db);
      }
      setPreviewFormat(fmt);
      setPreviewContent(sample);
      setPreviewPath(selectedStatus?.configPath ?? '');
      setPreviewCliCmd(selectedStatus?.cliCommand ?? null);
      return;
    }

    void api
      .generateMcpConfig(selectedClient, activeCustomPath || null)
      .then((res) => {
        if (!active) return;
        setPreviewContent(res.content ?? res.json);
        setPreviewPath(res.configPath);
        setPreviewFormat(res.format ?? 'json');
        setPreviewCliCmd(res.cliCommand ?? null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [
    mode,
    selectedClient,
    activeCustomPath,
    env?.exePath,
    env?.dbPath,
    selectedStatus?.configPath,
    selectedStatus?.cliCommand,
  ]);

  const handleCopy = (target: 'config' | 'cli', text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(target);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const handlePickCustomPath = async () => {
    const ext = previewFormat === 'toml' ? ['toml'] : ['json'];
    const picked = await api.pickFile([{ name: ext[0].toUpperCase(), extensions: ext }]);
    if (!picked) return;
    const next = { ...customPaths, [selectedClient]: picked };
    setCustomPaths(next);
    saveCustomPaths(next);
  };

  const handleResetCustomPath = () => {
    if (!customPaths[selectedClient]) return;
    const next = { ...customPaths };
    delete next[selectedClient];
    setCustomPaths(next);
    saveCustomPaths(next);
  };

  const handleOpenFolder = async () => {
    if (!previewPath || !api.isTauri()) return;
    try {
      await api.openMcpConfigFolder(previewPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstall = async () => {
    if (!api.isTauri() || mode !== 'clients') return;
    setInstalling(true);
    setError(null);
    onStatus?.(null);
    try {
      const res = await api.installMcpConfig(
        selectedClient,
        activeCustomPath || null,
      );
      setPreviewContent(res.content ?? res.json);
      setPreviewPath(res.configPath);
      setPreviewFormat(res.format ?? previewFormat);
      await refreshEnv(customPaths);
      const clientName = selectedStatus?.displayName ?? selectedClient;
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

  const handleTestMcp = async () => {
    setTestingMcp(true);
    setError(null);
    setSelfTestResult(null);
    try {
      const res = await api.testMcpSelfCheck();
      setSelfTestResult(res);
      onStatus?.(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingMcp(false);
    }
  };

  const copyLabel =
    copiedKey === 'config'
      ? t('common.copied')
      : previewFormat === 'toml'
        ? t('mcp.copyToml')
        : t('mcp.copyJson');

  return (
    <Card data-tour-id="settings.mcp-hub">
      <CardHeader className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <Wand2 size={14} />
              {t('mcp.hubTitle')}
            </CardTitle>
            {env?.bridgeRunning ? (
              <Badge variant="success" dot className="text-[10px]">
                Bridge :{env.bridgePort}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              disabled={testingMcp}
              onClick={() => void handleTestMcp()}
            >
              <Sparkles size={13} />
              {testingMcp ? 'Testing…' : 'Test MCP'}
            </Button>
            <Button
              variant="tonal"
              size="sm"
              onClick={() => openOverlay({ kind: 'agent-activity' })}
            >
              <Activity size={13} />
              {t('mcp.openAgentFeed')}
            </Button>
          </div>
        </div>
        <CardDescription>{t('mcp.hubDesc')}</CardDescription>
        {selfTestResult ? (
          <div
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
            style={{
              background: selfTestResult.ok ? 'rgba(34, 197, 94, 0.14)' : 'var(--fb-error-container)',
              color: selfTestResult.ok ? '#16a34a' : 'var(--fb-on-error-container)',
              border: `1px solid ${selfTestResult.ok ? 'rgba(34, 197, 94, 0.35)' : 'var(--fb-error)'}`,
            }}
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Check size={13} />
              {selfTestResult.message}
            </span>
            <span className="tabular-nums text-[10px] opacity-85">
              stdout={selfTestResult.stdoutClean ? 'clean' : 'dirty'} · bridge={selfTestResult.bridgeConnected ? 'live' : 'wal-fallback'}
            </span>
          </div>
        ) : null}
      </CardHeader>

      {env ? (
        <div
          className="mb-3 flex flex-col gap-1 px-3 py-2.5 font-mono text-[11px]"
          style={{
            background: 'var(--fb-surface-container)',
            borderRadius: 'var(--fb-radius-input)',
            color: 'var(--fb-on-surface-variant)',
          }}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 break-all">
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
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 break-all">
            <span className="shrink-0 font-sans font-semibold">
              {t('mcp.dbPathLabel')}:
            </span>
            <span>{env.dbPath}</span>
          </div>
        </div>
      ) : null}

      {/* Mode Switch: Agent/IDE grid vs Generic JSON/TOML snippets */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <div className="fb-toolbar-group inline-flex items-center gap-0.5 p-0.5">
          <button
            type="button"
            data-active={mode === 'clients' ? 'true' : undefined}
            onClick={() => setMode('clients')}
            className="fb-segment-select h-7 px-3 text-xs"
          >
            AI Agents &amp; IDEs
          </button>
          <button
            type="button"
            data-active={mode === 'generic-json' ? 'true' : undefined}
            onClick={() => setMode('generic-json')}
            className="fb-segment-select h-7 px-3 text-xs"
          >
            {t('mcp.genericJson')}
          </button>
          <button
            type="button"
            data-active={mode === 'generic-toml' ? 'true' : undefined}
            onClick={() => setMode('generic-toml')}
            className="fb-segment-select h-7 px-3 text-xs"
          >
            {t('mcp.genericToml')}
          </button>
        </div>
      </div>

      {/* 9-Agent / IDE Grid */}
      {mode === 'clients' ? (
        <div className="grid grid-cols-2 gap-2.5 p-0.5 sm:grid-cols-3">
          {(env?.clients ?? []).map((item) => {
            const Icon = CLIENT_ICON[item.client] ?? Terminal;
            const active = item.client === selectedClient;
            const fmt = item.format === 'toml' ? t('mcp.formatToml') : t('mcp.formatJson');
            const badgeVariant = item.configured
              ? 'success'
              : item.exists
                ? 'accent'
                : 'outline';
            const badgeText = item.configured
              ? t('mcp.configured')
              : item.exists
                ? t('mcp.detected')
                : t('mcp.notFound');

            return (
              <button
                key={item.client}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedClient(item.client)}
                className="flex cursor-pointer flex-col items-start gap-2 p-3 text-left transition-[background-color,border-color,box-shadow]"
                style={{
                  borderRadius: 'var(--fb-radius-card)',
                  background: active
                    ? 'var(--fb-primary-container)'
                    : 'var(--fb-surface-container)',
                  color: active
                    ? 'var(--fb-on-primary-container)'
                    : 'var(--fb-on-surface)',
                  border: active
                    ? '1px solid var(--fb-primary)'
                    : '1px solid var(--fb-card-border)',
                  boxShadow: active
                    ? '0 0 0 2px var(--fb-focus-ring-soft)'
                    : 'none',
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon size={15} className="shrink-0" />
                  <span
                    className="tabular-nums font-mono text-[10px] opacity-75"
                  >
                    {fmt}
                  </span>
                </div>
                <span className="line-clamp-1 w-full text-xs font-semibold">
                  {item.displayName}
                </span>
                <Badge
                  variant={badgeVariant}
                  dot={item.configured || item.exists}
                  className="px-1.5 py-0 text-[10px]"
                >
                  {badgeText}
                </Badge>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Target Config Path + Custom Override + Open Folder */}
      {mode === 'clients' && previewPath ? (
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          style={{
            background: 'var(--fb-surface-container-low)',
            borderRadius: 'var(--fb-radius-input)',
            border: '1px solid var(--fb-card-border)',
          }}
        >
          <span
            className="min-w-0 flex-1 break-all font-mono text-[11px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {previewPath}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {selectedStatus?.supportsCustomPath ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  disabled={!api.isTauri()}
                  onClick={() => void handlePickCustomPath()}
                >
                  {t('mcp.customPath')}
                </Button>
                {activeCustomPath ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    onClick={handleResetCustomPath}
                  >
                    <RotateCcw size={12} />
                    {t('mcp.resetPath')}
                  </Button>
                ) : null}
              </>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={!api.isTauri()}
              onClick={() => void handleOpenFolder()}
            >
              <FolderOpen size={12} />
              {t('mcp.openFolder')}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Optional CLI Command (e.g. Claude Code) */}
      {mode === 'clients' && previewCliCmd ? (
        <div className="mt-2.5 flex items-center gap-2">
          <code
            className="min-w-0 flex-1 overflow-x-auto px-3 py-2 font-mono text-[11px] whitespace-nowrap"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-input)',
              border: '1px solid var(--fb-card-border)',
              color: 'var(--fb-on-surface)',
            }}
          >
            {previewCliCmd}
          </code>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleCopy('cli', previewCliCmd)}
          >
            {copiedKey === 'cli' ? <Check size={13} /> : <Copy size={13} />}
            {copiedKey === 'cli' ? t('common.copied') : t('mcp.copyCommand')}
          </Button>
        </div>
      ) : null}

      {/* Preview Code Block */}
      <pre
        className="m-0 mt-2.5 max-h-52 overflow-auto p-3 font-mono text-[11px] leading-relaxed"
        style={{
          background: 'var(--fb-surface-container)',
          borderRadius: 'var(--fb-radius-card)',
          color: 'var(--fb-on-surface)',
          border: '1px solid var(--fb-card-border)',
        }}
      >
        {previewContent}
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

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => handleCopy('config', previewContent)}
        >
          {copiedKey === 'config' ? <Check size={13} /> : <Copy size={13} />}
          {copyLabel}
        </Button>
        {mode === 'clients' ? (
          <Button
            variant="primary"
            size="sm"
            disabled={installing || !api.isTauri()}
            onClick={() => void handleInstall()}
          >
            <Wand2 size={13} />
            {t('mcp.installOneClick')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
