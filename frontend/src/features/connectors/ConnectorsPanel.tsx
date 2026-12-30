import { useEffect, useState } from 'react';
import { FolderPlus, Play, RefreshCw, ShieldCheck, Square, Trash2 } from 'lucide-react';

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
import * as api from '@/lib/tauri';
import type { ConnectorInfo } from '@/lib/types';

export function ConnectorsPanel() {
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const [logText, setLogText] = useState<{ id: string; text: string } | null>(null);

  const load = async () => {
    try {
      setConnectors(await api.listConnectors());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleInstall = async () => {
    const folder = await api.pickFolder();
    if (!folder) return;
    try {
      await api.inspectConnector(folder);
      await api.addConnector(folder);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveField = async (connectorId: string, key: string, raw: string) => {
    try {
      await api.setConnectorValue(
        connectorId,
        key,
        raw ? JSON.stringify(raw) : null,
      );
      setSecretDrafts((prev) => ({ ...prev, [`${connectorId}:${key}`]: '' }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleViewLog = async (id: string) => {
    try {
      const text = await api.connectorLog(id);
      setLogText({ id, text: text || '(empty log)' });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
          Manage connectors from <code>connector.json</code> manifests. Secrets are saved in the OS keychain.
        </p>
        <div className="flex gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshCw size={13} />
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleInstall()}>
            <FolderPlus size={13} />
            Install
          </Button>
        </div>
      </div>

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

      {connectors.length === 0 ? (
        <Card variant="outlined">
          <CardDescription>
            No connectors installed. Choose a folder containing a <code>connector.json</code> manifest.
          </CardDescription>
        </Card>
      ) : (
        connectors.map((conn) => (
          <Card key={conn.id}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  {conn.name}
                  <Badge variant="outline">v{conn.version}</Badge>
                  <Badge variant={conn.running ? 'accent' : conn.enabled ? 'success' : 'default'}>
                    {conn.running ? 'Running' : conn.enabled ? 'On' : 'Off'}
                  </Badge>
                </CardTitle>
                <Switch
                  checked={conn.enabled}
                  onCheckedChange={(enabled) =>
                    void api.setConnectorEnabled(conn.id, enabled).then(load)
                  }
                />
              </div>
              <CardDescription>
                {conn.mode} · {conn.author || 'Unknown author'}
                {conn.attention ? ` · ${conn.attention}` : ''}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              {conn.settings.map((field) => {
                const draftKey = `${conn.id}:${field.key}`;
                const saved = conn.values.find((v) => v.key === field.key);
                return (
                  <div key={field.key} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label={`${field.label}${field.required ? ' *' : ''}${
                          field.kind === 'secret' && saved?.secret_saved
                            ? ' (saved in keychain)'
                            : ''
                        }`}
                        type={field.kind === 'secret' ? 'password' : 'text'}
                        placeholder={field.placeholder || field.help}
                        value={secretDrafts[draftKey] ?? ''}
                        onChange={(e) =>
                          setSecretDrafts((prev) => ({
                            ...prev,
                            [draftKey]: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void handleSaveField(
                          conn.id,
                          field.key,
                          secretDrafts[draftKey] ?? '',
                        )
                      }
                    >
                      Save
                    </Button>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {conn.running ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => void api.stopConnectorRun(conn.id).then(load)}
                  >
                    <Square size={12} /> Stop
                  </Button>
                ) : (
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => void api.runConnectorNow(conn.id).then(load)}
                  >
                    <Play size={12} /> Run Now
                  </Button>
                )}
                {conn.check ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void api
                        .checkConnector(conn.id)
                        .then((ans) =>
                          setError(ans.ok ? null : ans.message || 'Check failed'),
                        )
                    }
                  >
                    <ShieldCheck size={12} /> Validate
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleViewLog(conn.id)}
                >
                  Log
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void api.removeConnector(conn.id).then(load)}
                >
                  <Trash2 size={12} /> Remove
                </Button>
              </div>

              {logText?.id === conn.id ? (
                <pre
                  className="m-0 max-h-40 overflow-auto p-2.5 text-[11px] font-mono"
                  style={{
                    background: 'var(--fb-surface-container)',
                    borderRadius: 'var(--fb-radius-input)',
                  }}
                >
                  {logText.text}
                </pre>
              ) : null}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
