import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
} from 'lucide-react';

import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Switch,
} from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type { AiKeyStatus, AiProviderId } from '@/lib/types';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useToastStore } from '@/stores/useToastStore';

const LOCAL_PRESETS: { id: AiProviderId; label: string; defaultUrl: string; defaultModel: string }[] = [
  { id: 'ollama', label: 'Ollama', defaultUrl: 'http://127.0.0.1:11434', defaultModel: 'qwen2.5:7b' },
  { id: 'lmstudio', label: 'LM Studio', defaultUrl: 'http://127.0.0.1:1234', defaultModel: 'local-model' },
];

const CLOUD_PRESETS: {
  id: AiProviderId;
  label: string;
  defaultUrl: string;
  defaultModel: string;
  models: string[];
  keyUrl: string;
  guideVi: string[];
  guideEn: string[];
}[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    keyUrl: 'https://aistudio.google.com/apikey',
    guideVi: [
      'Mở Google AI Studio (aistudio.google.com/apikey) và đăng nhập tài khoản Google.',
      'Bấm "Create API key" rồi sao chép khóa bắt đầu bằng AIza...',
      'Dán vào ô bên dưới → bấm Lưu Key → Kiểm tra kết nối.',
    ],
    guideEn: [
      'Open Google AI Studio (aistudio.google.com/apikey) and sign in.',
      'Click "Create API key" and copy your key starting with AIza...',
      'Paste below → click Save Key → Test Connection.',
    ],
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    defaultUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    guideVi: [
      'Mở Anthropic Console (console.anthropic.com/settings/keys).',
      'Bấm "Create Key" và sao chép khóa bắt đầu bằng sk-ant-...',
      'Dán vào ô bên dưới → bấm Lưu Key (được bảo mật bởi Windows Credential Manager).',
    ],
    guideEn: [
      'Open Anthropic Console (console.anthropic.com/settings/keys).',
      'Click "Create Key" and copy your key starting with sk-ant-...',
      'Paste below → click Save Key (secured by OS Credential Manager).',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT)',
    defaultUrl: 'https://api.openai.com',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    keyUrl: 'https://platform.openai.com/api-keys',
    guideVi: [
      'Mở OpenAI Platform (platform.openai.com/api-keys).',
      'Bấm "Create new secret key" và sao chép khóa sk-...',
      'Dán vào ô bên dưới → bấm Lưu Key → chọn model & Kiểm tra kết nối.',
    ],
    guideEn: [
      'Open OpenAI Platform (platform.openai.com/api-keys).',
      'Click "Create new secret key" and copy your sk-... key.',
      'Paste below → click Save Key → pick a model & Test Connection.',
    ],
  },
];

function isCloudProvider(id: string): boolean {
  return id === 'gemini' || id === 'claude' || id === 'openai';
}

export function LocalAiSettingsPanel() {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const pushToast = useToastStore((s) => s.pushToast);

  const localAi = useSettingsStore((s) => s.localAi);
  const setLocalAiSettings = useSettingsStore((s) => s.setLocalAiSettings);

  const [tab, setTab] = useState<'local' | 'cloud'>(() =>
    isCloudProvider(localAi.provider) ? 'cloud' : 'local',
  );
  const [baseUrlDraft, setBaseUrlDraft] = useState(localAi.baseUrl);
  const [modelDraft, setModelDraft] = useState(localAi.model);
  const [timeoutDraft, setTimeoutDraft] = useState(String(localAi.timeoutSecs));

  const [keyStatuses, setKeyStatuses] = useState<Record<string, AiKeyStatus>>({});
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);

  const [testing, setTesting] = useState(false);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs?: number;
    message: string;
  } | null>(null);

  const refreshKeyStatuses = useCallback(async () => {
    try {
      const overview = await api.getAiProviderStatus();
      const map: Record<string, AiKeyStatus> = {};
      for (const k of overview.keys) map[k.provider] = k;
      setKeyStatuses(map);
    } catch {
      // ignore in preview
    }
  }, []);

  useEffect(() => {
    void refreshKeyStatuses();
  }, [refreshKeyStatuses]);

  useEffect(() => {
    setBaseUrlDraft(localAi.baseUrl);
    setModelDraft(localAi.model);
    setTimeoutDraft(String(localAi.timeoutSecs));
  }, [localAi.baseUrl, localAi.model, localAi.timeoutSecs]);

  const selectProvider = (id: AiProviderId, defaultUrl: string, defaultModel: string) => {
    setLocalAiSettings({ provider: id, baseUrl: defaultUrl, model: defaultModel });
    setBaseUrlDraft(defaultUrl);
    setModelDraft(defaultModel);
    setApiKeyDraft('');
    setShowKey(false);
    setDetectedModels([]);
    setTestResult(null);
  };

  const handleSaveSettings = () => {
    const safeTimeout = Math.min(180, Math.max(5, Number.parseInt(timeoutDraft, 10) || 30));
    setLocalAiSettings({
      baseUrl: baseUrlDraft.trim() || localAi.baseUrl,
      model: modelDraft.trim() || localAi.model,
      timeoutSecs: safeTimeout,
    });
    pushToast({ tone: 'success', message: isVi ? 'Đã lưu cấu hình AI.' : 'AI configuration saved.' });
  };

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim() || !isCloudProvider(localAi.provider)) return;
    setSavingKey(true);
    try {
      const status = await api.saveAiApiKey(localAi.provider, apiKeyDraft.trim());
      setKeyStatuses((prev) => ({ ...prev, [localAi.provider]: status }));
      setApiKeyDraft('');
      setShowKey(false);
      pushToast({
        tone: 'success',
        message: isVi
          ? 'Đã khóa API key trong Windows Credential Manager.'
          : 'API key stored securely in OS Keyring.',
      });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteKey = async () => {
    if (!isCloudProvider(localAi.provider)) return;
    try {
      await api.deleteAiApiKey(localAi.provider);
      setKeyStatuses((prev) => ({
        ...prev,
        [localAi.provider]: { provider: localAi.provider, configured: false, maskedHint: null },
      }));
      pushToast({ tone: 'info', message: isVi ? 'Đã xóa API key khỏi Keyring.' : 'API key removed from Keyring.' });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTestConnection = async () => {
    handleSaveSettings();
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiProvider({
        provider: localAi.provider,
        baseUrl: baseUrlDraft.trim(),
        model: modelDraft.trim(),
        timeoutSecs: Math.min(180, Math.max(5, Number.parseInt(timeoutDraft, 10) || 30)),
      });
      setDetectedModels(res.models);
      setTestResult({ ok: res.ok, latencyMs: res.latencyMs, message: res.message });
      if (res.models.length > 0 && !res.models.includes(modelDraft.trim())) {
        setModelDraft(res.models[0]);
        setLocalAiSettings({ model: res.models[0] });
      }
    } catch (err) {
      setDetectedModels([]);
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const activeCloud = CLOUD_PRESETS.find((c) => c.id === localAi.provider) ?? CLOUD_PRESETS[0];
  const activeKeyStatus = keyStatuses[activeCloud.id];

  return (
    <div className="flex flex-col gap-3" data-tour-id="settings.ai-providers">
      <Card>
        <CardHeader className="mb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles size={15} />
                {isVi ? 'AI Providers — Local AI & BYOK Cloud API' : 'AI Providers — Local AI & BYOK Cloud API'}
              </CardTitle>
              <CardDescription>
                {isVi
                  ? 'Cung cấp trí tuệ cho Pet Chat, AI Architect và tách nhỏ công việc. API key luôn khóa 100% trong OS Keyring.'
                  : 'Powers Pet Chat, AI Architect, and task breakdown. API keys stay 100% sealed inside OS Keyring.'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px]">
                {localAi.provider.toUpperCase()}
              </Badge>
              <Switch
                checked={localAi.enabled}
                onCheckedChange={(enabled) => setLocalAiSettings({ enabled })}
              />
            </div>
          </div>
        </CardHeader>

        <div className="mb-4 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTab('local');
              if (isCloudProvider(localAi.provider)) {
                selectProvider('ollama', LOCAL_PRESETS[0].defaultUrl, LOCAL_PRESETS[0].defaultModel);
              }
            }}
            className="fb-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium"
            style={{
              background: tab === 'local' ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
              color: tab === 'local' ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
              border: '1px solid var(--fb-card-border)',
            }}
          >
            <Cpu size={13} />
            {isVi ? 'Local AI (Ollama / LM Studio)' : 'Local AI (Ollama / LM Studio)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('cloud');
              if (!isCloudProvider(localAi.provider)) {
                selectProvider('gemini', CLOUD_PRESETS[0].defaultUrl, CLOUD_PRESETS[0].defaultModel);
              }
            }}
            className="fb-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium"
            style={{
              background: tab === 'cloud' ? 'var(--fb-primary)' : 'var(--fb-surface-container)',
              color: tab === 'cloud' ? 'var(--fb-on-primary)' : 'var(--fb-on-surface-variant)',
              border: '1px solid var(--fb-card-border)',
            }}
          >
            <Cloud size={13} />
            {isVi ? 'BYOK API (Gemini / Claude / ChatGPT)' : 'BYOK API (Gemini / Claude / ChatGPT)'}
          </button>
        </div>

        {tab === 'local' ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {LOCAL_PRESETS.map((p) => (
                <Button
                  key={p.id}
                  variant={localAi.provider === p.id ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => selectProvider(p.id, p.defaultUrl, p.defaultModel)}
                >
                  {p.label}
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  label="Endpoint URL"
                  value={baseUrlDraft}
                  onChange={(e) => setBaseUrlDraft(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                />
              </div>
              <Input
                label="Timeout (s)"
                type="number"
                min={5}
                max={180}
                value={timeoutDraft}
                onChange={(e) => setTimeoutDraft(e.target.value)}
              />
            </div>

            <Input
              label="Model"
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
              placeholder="qwen2.5:7b"
            />

            <div
              className="rounded-xl p-3 text-[11px] leading-relaxed"
              style={{
                background: 'var(--fb-surface-container-low)',
                border: '1px solid var(--fb-card-border)',
                color: 'var(--fb-on-surface-variant)',
              }}
            >
              <div className="mb-1 font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                {isVi ? 'Hướng dẫn cài đặt nhanh 3 bước (100% Offline)' : 'Quick 3-Step Local Setup Guide (100% Offline)'}
              </div>
              <ol className="m-0 flex list-decimal flex-col gap-0.5 pl-4">
                <li>
                  {isVi
                    ? 'Cài Ollama (ollama.com) hoặc LM Studio (lmstudio.ai).'
                    : 'Install Ollama (ollama.com) or LM Studio (lmstudio.ai).'}
                </li>
                <li>
                  {isVi ? 'Kéo model nhẹ khuyến nghị: ' : 'Pull a lightweight recommended model: '}
                  <code>ollama pull qwen2.5:7b</code>
                </li>
                <li>
                  {isVi
                    ? 'Bật server cục bộ (cổng 11434 / 1234) rồi bấm Kiểm tra kết nối.'
                    : 'Start the local server (port 11434 / 1234) and click Test Connection.'}
                </li>
              </ol>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {CLOUD_PRESETS.map((p) => {
                const selected = localAi.provider === p.id;
                const ks = keyStatuses[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProvider(p.id, p.defaultUrl, p.defaultModel)}
                    className="flex cursor-pointer flex-col items-start gap-1 rounded-xl p-3 text-left transition-colors"
                    style={{
                      background: selected ? 'var(--fb-primary-container)' : 'var(--fb-surface-container)',
                      color: selected ? 'var(--fb-on-primary-container)' : 'var(--fb-on-surface)',
                      border: selected ? '1px solid var(--fb-primary)' : '1px solid var(--fb-card-border)',
                    }}
                  >
                    <span className="text-xs font-semibold">{p.label}</span>
                    <span className="text-[10px] opacity-80">
                      {ks?.configured
                        ? `${isVi ? 'Đã lưu' : 'Saved'} ${ks.maskedHint ?? ''}`
                        : isVi ? 'Chưa có key' : 'No key yet'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="flex flex-col gap-2 rounded-xl p-3"
              style={{
                background: 'var(--fb-surface-container)',
                border: '1px solid var(--fb-card-border)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <KeyRound size={13} />
                  {activeCloud.label} API Key
                </span>
                <Badge variant="success" className="text-[10px]">
                  <ShieldCheck size={10} className="mr-1" />
                  {isVi ? 'Khóa trong OS Keyring' : 'Sealed in OS Keyring'}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder={
                      activeKeyStatus?.configured
                        ? `${activeKeyStatus.maskedHint ?? '••••'} (${isVi ? 'nhập mới để ghi đè' : 'enter to replace'})`
                        : isVi ? 'Dán API key của bạn...' : 'Paste your API key...'
                    }
                    className="fb-input h-8 w-full pr-8 pl-2.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    aria-label={showKey ? 'Hide key' : 'Show key'}
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-0 opacity-65 hover:opacity-100"
                    style={{ color: 'var(--fb-on-surface)' }}
                  >
                    {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingKey || !apiKeyDraft.trim()}
                  onClick={() => void handleSaveKey()}
                >
                  {isVi ? 'Lưu Key' : 'Save Key'}
                </Button>
                {activeKeyStatus?.configured ? (
                  <Button variant="ghost" size="sm" onClick={() => void handleDeleteKey()}>
                    <Trash2 size={13} />
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Model"
                value={modelDraft}
                onChange={(e) => setModelDraft(e.target.value)}
                placeholder={activeCloud.defaultModel}
              />
              <div className="flex flex-col justify-end gap-1">
                <span className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {isVi ? 'Model gợi ý:' : 'Suggested models:'}
                </span>
                <div className="flex flex-wrap gap-1">
                  {activeCloud.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setModelDraft(m);
                        setLocalAiSettings({ model: m });
                      }}
                      className="cursor-pointer border-0 bg-transparent p-0"
                    >
                      <Badge variant={modelDraft === m ? 'accent' : 'outline'} className="text-[10px]">
                        {m}
                      </Badge>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              className="rounded-xl p-3 text-[11px] leading-relaxed"
              style={{
                background: 'var(--fb-surface-container-low)',
                border: '1px solid var(--fb-card-border)',
                color: 'var(--fb-on-surface-variant)',
              }}
            >
              <div className="mb-1 flex items-center justify-between gap-2 font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                <span>{isVi ? `Hướng dẫn lấy key ${activeCloud.label}` : `How to get a ${activeCloud.label} API key`}</span>
                <code className="text-[10px] opacity-75">{activeCloud.keyUrl}</code>
              </div>
              <ol className="m-0 flex list-decimal flex-col gap-0.5 pl-4">
                {(isVi ? activeCloud.guideVi : activeCloud.guideEn).map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              <p className="m-0 mt-1.5 text-[10px] opacity-80">
                {isVi
                  ? 'Bảo mật: API key được lưu cục bộ trong Windows Credential Manager, không bao giờ ghi ra SQLite hay file log.'
                  : 'Privacy: API keys are stored exclusively in OS Credential Manager and automatically redacted from all logs.'}
              </p>
            </div>
          </div>
        )}

        {detectedModels.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {isVi ? 'Model phát hiện:' : 'Detected:'}
            </span>
            {detectedModels.slice(0, 10).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setModelDraft(m);
                  setLocalAiSettings({ model: m });
                }}
                className="cursor-pointer border-0 bg-transparent p-0"
              >
                <Badge variant={modelDraft === m ? 'accent' : 'outline'} className="text-[10px]">
                  {m}
                </Badge>
              </button>
            ))}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={handleSaveSettings}>
            {isVi ? 'Lưu cấu hình' : 'Save Config'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={testing}
            onClick={() => void handleTestConnection()}
          >
            <PlugZap size={13} />
            {testing
              ? isVi ? 'Đang kiểm tra...' : 'Testing...'
              : isVi ? 'Kiểm tra kết nối' : 'Test Connection'}
          </Button>
        </div>

        {testResult ? (
          <div
            role="status"
            className="mt-3 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
            style={{
              background: testResult.ok ? 'rgba(34, 197, 94, 0.14)' : 'var(--fb-error-container)',
              color: testResult.ok ? '#16a34a' : 'var(--fb-on-error-container)',
              border: `1px solid ${testResult.ok ? 'rgba(34, 197, 94, 0.35)' : 'var(--fb-error)'}`,
            }}
          >
            <span className="flex items-center gap-2">
              {testResult.ok ? <CheckCircle2 size={14} /> : <WifiOff size={14} />}
              <span>{testResult.message}</span>
            </span>
            {testResult.latencyMs !== undefined ? (
              <Badge variant="outline" className="tabular-nums text-[10px]">
                {testResult.latencyMs} ms
              </Badge>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
