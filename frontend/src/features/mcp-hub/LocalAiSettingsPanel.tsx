import { useEffect, useState } from 'react';
import { CheckCircle2, PlugZap, Sparkles, WifiOff } from 'lucide-react';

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
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { LocalAiProvider } from '@/lib/types';
import { useSettingsStore } from '@/stores/useSettingsStore';

export function LocalAiSettingsPanel() {
  const t = useT();
  const localAi = useSettingsStore((s) => s.localAi);
  const setLocalAiSettings = useSettingsStore((s) => s.setLocalAiSettings);

  const [baseUrlDraft, setBaseUrlDraft] = useState(localAi.baseUrl);
  const [modelDraft, setModelDraft] = useState(localAi.model);
  const [timeoutDraft, setTimeoutDraft] = useState(String(localAi.timeoutSecs));
  const [urlError, setUrlError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [testing, setTesting] = useState(false);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setBaseUrlDraft(localAi.baseUrl);
    setModelDraft(localAi.model);
    setTimeoutDraft(String(localAi.timeoutSecs));
  }, [localAi.baseUrl, localAi.model, localAi.timeoutSecs]);

  const handleSelectProvider = (provider: LocalAiProvider) => {
    const defaultUrl =
      provider === 'lmstudio'
        ? 'http://127.0.0.1:1234'
        : 'http://127.0.0.1:11434';
    setLocalAiSettings({ provider, baseUrl: defaultUrl });
    setBaseUrlDraft(defaultUrl);
    setUrlError(null);
    setTestResult(null);
    setDetectedModels([]);
  };

  const validateAndApply = () => {
    const trimmedUrl = baseUrlDraft.trim();
    if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
      setUrlError(t('localAi.invalidUrl'));
      return false;
    }
    const parsedTimeout = Number.parseInt(timeoutDraft, 10);
    const safeTimeout = Number.isNaN(parsedTimeout)
      ? localAi.timeoutSecs
      : Math.min(180, Math.max(5, parsedTimeout));
    const trimmedModel = modelDraft.trim() || localAi.model;
    setUrlError(null);
    setLocalAiSettings({
      baseUrl: trimmedUrl,
      model: trimmedModel,
      timeoutSecs: safeTimeout,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
    return true;
  };

  const handleTestConnection = async () => {
    if (!validateAndApply()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const candidate = {
        ...localAi,
        baseUrl: baseUrlDraft.trim(),
        model: modelDraft.trim() || localAi.model,
        timeoutSecs: Math.min(
          180,
          Math.max(5, Number.parseInt(timeoutDraft, 10) || localAi.timeoutSecs),
        ),
      };
      const res = await api.testLocalAiConnection(candidate);
      setDetectedModels(res.models);
      setTestResult({ ok: res.ok, message: res.message });
      if (res.models.length > 0 && !res.models.includes(candidate.model)) {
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

  const isDirty =
    baseUrlDraft.trim() !== localAi.baseUrl ||
    modelDraft.trim() !== localAi.model ||
    String(timeoutDraft) !== String(localAi.timeoutSecs);

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="mb-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles size={14} />
                {t('localAi.title')}
              </CardTitle>
              <CardDescription>{t('localAi.desc')}</CardDescription>
            </div>
            <Switch
              checked={localAi.enabled}
              onCheckedChange={(enabled) => setLocalAiSettings({ enabled })}
            />
          </div>
        </CardHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('localAi.provider')}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                variant={localAi.provider === 'ollama' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => handleSelectProvider('ollama')}
              >
                {t('localAi.ollama')}
              </Button>
              <Button
                variant={localAi.provider === 'lmstudio' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => handleSelectProvider('lmstudio')}
              >
                {t('localAi.lmstudio')}
              </Button>
            </div>
          </div>

          <Input
            label={t('localAi.baseUrl')}
            value={baseUrlDraft}
            onChange={(e) => {
              setBaseUrlDraft(e.target.value);
              setUrlError(null);
            }}
            placeholder="http://127.0.0.1:11434"
          />
          {urlError ? (
            <p role="alert" className="m-0 text-xs" style={{ color: 'var(--fb-error)' }}>
              {urlError}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label={t('localAi.model')}
                value={modelDraft}
                onChange={(e) => setModelDraft(e.target.value)}
                placeholder="llama3.2"
              />
            </div>
            <Input
              label={t('localAi.timeout')}
              type="number"
              min={5}
              max={180}
              value={timeoutDraft}
              onChange={(e) => setTimeoutDraft(e.target.value)}
            />
          </div>

          {detectedModels.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span
                className="text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('localAi.detectedModels')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {detectedModels.map((modelName) => (
                  <button
                    key={modelName}
                    type="button"
                    onClick={() => {
                      setModelDraft(modelName);
                      setLocalAiSettings({ model: modelName });
                    }}
                    className="cursor-pointer border-0 bg-transparent p-0"
                  >
                    <Badge
                      variant={
                        modelDraft === modelName ? 'accent' : 'outline'
                      }
                    >
                      {modelName}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p
              className="m-0 max-w-md text-[11px]"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {savedNotice ? t('settings.appliedSaved') : t('localAi.offlineHint')}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={!isDirty}
                onClick={validateAndApply}
              >
                {t('settings.validateAndApply')}
              </Button>
              <Button
                variant="tonal"
                size="sm"
                disabled={testing}
                onClick={() => void handleTestConnection()}
              >
                <PlugZap size={13} />
                {testing ? t('localAi.testing') : t('localAi.testConnection')}
              </Button>
            </div>
          </div>

          {testResult ? (
            <div
              role="status"
              className="flex items-start gap-2 px-3 py-2 text-xs"
              style={{
                background: testResult.ok
                  ? 'var(--fb-primary-container)'
                  : 'var(--fb-error-container)',
                color: testResult.ok
                  ? 'var(--fb-on-primary-container)'
                  : 'var(--fb-on-error-container)',
                borderRadius: 'var(--fb-radius-input)',
              }}
            >
              {testResult.ok ? (
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              ) : (
                <WifiOff size={14} className="mt-0.5 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
