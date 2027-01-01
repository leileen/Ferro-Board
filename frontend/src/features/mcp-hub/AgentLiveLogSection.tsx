import { useEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';

import { Badge } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type { AgentTelemetryEntry } from '@/lib/types';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function AgentLiveLogSection({ taskId }: { taskId: string }) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const allTelemetry = useWorkspaceStore((s) => s.agentTelemetry);
  const [entries, setEntries] = useState<AgentTelemetryEntry[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const filtered = allTelemetry.filter((e) => e.taskId === taskId);
    if (filtered.length > 0) {
      setEntries(filtered);
      return;
    }
    void api
      .listLiveAgentTelemetry(taskId)
      .then(setEntries)
      .catch(() => setEntries([]));
  }, [taskId, allTelemetry]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length]);

  return (
    <section
      data-tour-id="task.agent-telemetry"
      className="flex flex-col gap-2 rounded-[var(--fb-radius-card)] p-3"
      style={{
        background: 'var(--fb-surface-container)',
        border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <Bot size={13} style={{ color: 'var(--fb-primary)' }} />
          {isVi ? 'Agent Live Log (MCP)' : 'Agent Live Log (MCP)'}
        </span>
        {entries.length > 0 ? (
          <Badge variant="outline" className="tabular-nums text-[9px]">
            {entries.length}
          </Badge>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
          {isVi
            ? 'Chưa có AI Agent nào báo cáo tiến trình trên thẻ này.'
            : 'No AI agent telemetry reported for this task yet.'}
        </p>
      ) : (
        <div
          ref={scrollRef}
          className="flex max-h-32 flex-col gap-1.5 overflow-y-auto"
        >
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
              style={{ background: 'var(--fb-surface-container-low)' }}
            >
              <div className="min-w-0">
                <div className="font-semibold">{entry.agentName}</div>
                <div
                  className="truncate text-[10px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {entry.currentStep}
                </div>
              </div>
              <Badge
                variant={
                  entry.status === 'running'
                    ? 'accent'
                    : entry.status === 'waiting'
                      ? 'warning'
                      : 'success'
                }
                dot
                className="shrink-0 text-[9px]"
              >
                {entry.status}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
