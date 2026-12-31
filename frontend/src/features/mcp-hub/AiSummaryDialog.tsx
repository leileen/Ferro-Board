import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Sparkles, WifiOff } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { AiSummaryResult } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';

export function AiSummaryDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const isOpen = activeOverlay?.kind === 'ai-summary';
  const projectId =
    activeOverlay?.kind === 'ai-summary' ? activeOverlay.projectId : undefined;
  const cycleId =
    activeOverlay?.kind === 'ai-summary' ? activeOverlay.cycleId : undefined;

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AiSummaryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const runSummary = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const next = await api.aiWeeklySummary({
        projectId: projectId ?? null,
        cycleId: cycleId ?? null,
      });
      setResult(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    void runSummary();
  }, [isOpen, projectId, cycleId]);

  const handleCopy = () => {
    if (!result) return;
    void navigator.clipboard?.writeText(result.markdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('localAi.summaryTitle')}
      maxWidth="42rem"
    >
      <div className="flex flex-col gap-3">
        {loading ? (
          <div
            className="flex items-center gap-2.5 px-4 py-8 text-xs"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            <Sparkles size={15} className="animate-pulse" />
            <span>{t('localAi.summaryLoading')}</span>
          </div>
        ) : error ? (
          <div className="flex flex-col gap-3">
            <div
              role="alert"
              className="flex items-start gap-2.5 px-3.5 py-3 text-xs"
              style={{
                background: 'var(--fb-error-container)',
                color: 'var(--fb-on-error-container)',
                borderRadius: 'var(--fb-radius-control)',
              }}
            >
              <WifiOff size={15} className="mt-0.5 shrink-0" />
              <div>
                <p className="m-0">{error}</p>
                <p className="m-0 mt-1 opacity-85">{t('localAi.offlineHint')}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openOverlay({ kind: 'settings', tab: 'local-ai' })}
              >
                {t('common.settings')}
              </Button>
              <Button variant="primary" size="sm" onClick={() => void runSummary()}>
                <RefreshCw size={13} />
                Retry
              </Button>
            </div>
          </div>
        ) : result ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">{result.title}</span>
                <Badge variant="outline" className="tabular-nums text-[10px]">
                  {t('localAi.summaryTasksCount', { count: result.taskCount })}
                </Badge>
              </div>
              <Badge variant="accent" className="text-[10px]">
                {result.model}
              </Badge>
            </div>

            <pre
              className="m-0 max-h-[50vh] overflow-auto whitespace-pre-wrap p-3.5 font-mono text-xs leading-relaxed"
              style={{
                background: 'var(--fb-surface-container)',
                borderRadius: 'var(--fb-radius-control)',
                border: '1px solid var(--fb-card-border)',
                color: 'var(--fb-on-surface)',
              }}
            >
              {result.markdown}
            </pre>

            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => void runSummary()}>
                <RefreshCw size={13} />
                Regenerate
              </Button>
              <Button variant="primary" size="sm" onClick={handleCopy}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? t('common.copied') : t('localAi.copyMarkdown')}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
