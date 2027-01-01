import { memo, useEffect, useState } from 'react';
import { Bot } from 'lucide-react';

import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

/**
 * Subtle Live Pulse Pill rendered on task cards/rows when an AI Agent is active via MCP.
 * Respects prefers-reduced-motion automatically via CSS motion-safe utilities.
 */
export const AgentPulsePill = memo(function AgentPulsePill({
  taskId,
}: {
  taskId: string;
}) {
  const entry = useWorkspaceStore((s) =>
    s.agentTelemetry.find(
      (e) => e.taskId === taskId && (e.status === 'running' || e.status === 'waiting'),
    ),
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!entry) return;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [entry?.id]);

  if (!entry) return null;

  const elapsedSec = Math.max(0, Math.floor((now - entry.startedAt) / 1000));
  const elapsedLabel =
    elapsedSec >= 60 ? `${Math.floor(elapsedSec / 60)}m` : `${elapsedSec}s`;

  const color = entry.status === 'waiting' ? '#d97706' : 'var(--fb-primary)';

  return (
    <span
      title={entry.currentStep}
      className="tabular-nums inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
      style={{
        background: 'var(--fb-primary-container)',
        color: 'var(--fb-on-primary-container)',
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full motion-safe:animate-pulse"
        style={{ background: color }}
      />
      <Bot size={9} />
      <span>{entry.agentName}</span>
      <span className="opacity-70">{elapsedLabel}</span>
    </span>
  );
});
