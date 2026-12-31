import { useEffect, useMemo, useState } from 'react';
import { Activity, Bot, CalendarRange, ChevronRight } from 'lucide-react';

import { useSpecularHighlight } from '@/design-system/useSpecularHighlight';
import { Badge, RollingNumber } from '@/design-system/primitives';
import { computeLocalDayFocusSeconds } from '@/features/daily-review/dailyReviewUtils';
import { useLocaleStore, useT } from '@/i18n';
import { formatDurationShort } from '@/lib/format';
import * as api from '@/lib/tauri';
import type {
  ActiveAgentClaim,
  Cycle,
  HeatmapDay,
  McpEnvironment,
  Project,
  TaskItem,
  TimeEntry,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import {
  computeSevenDaySparkline,
  countCompletedTodayLocal,
  pickActiveCycle,
} from './homeUtils';

const CYCLE_RADIUS = 24;
const CYCLE_CIRCUMFERENCE = 2 * Math.PI * CYCLE_RADIUS;

interface HomePulseCardProps {
  today: string;
  projects: Project[];
  allTasks: TaskItem[];
  timeEntries: TimeEntry[];
  todayDueCount: number;
}

export function HomePulseCard({
  today,
  projects,
  allTasks,
  timeEntries,
  todayDueCount,
}: HomePulseCardProps) {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const specular = useSpecularHighlight<HTMLElement>();
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [heatmapDays, setHeatmapDays] = useState<HeatmapDay[] | null>(null);
  const [mcpEnv, setMcpEnv] = useState<McpEnvironment | null>(null);
  const [activeClaims, setActiveClaims] = useState<ActiveAgentClaim[]>([]);

  useEffect(() => {
    let alive = true;
    const activeProjects = projects.filter((p) => !p.archived);

    void Promise.all([
      api.getActivityHeatmap({ days: 7 }).catch(() => null),
      Promise.all(
        activeProjects.map((p) => api.listCycles(p.id).catch(() => [] as Cycle[])),
      ),
      api.getMcpEnvironment().catch(() => null),
      api.listActiveAgentClaims().catch(() => [] as ActiveAgentClaim[]),
    ]).then(([hm, cycleLists, mcp, claims]) => {
      if (!alive) return;
      if (hm) setHeatmapDays(hm.days);
      setCycles(cycleLists.flat());
      setMcpEnv(mcp);
      setActiveClaims(claims);
    });

    return () => {
      alive = false;
    };
  }, [projects, externalSyncCount]);

  const activeCycle = useMemo(
    () => pickActiveCycle(cycles, allTasks, today),
    [cycles, allTasks, today],
  );

  const sparkline = useMemo(
    () => computeSevenDaySparkline(allTasks, heatmapDays, locale),
    [allTasks, heatmapDays, locale],
  );

  const completedToday = useMemo(
    () => countCompletedTodayLocal(allTasks),
    [allTasks],
  );

  const focusTodaySeconds = useMemo(() => {
    const localSec = computeLocalDayFocusSeconds(timeEntries);
    const hmToday = heatmapDays?.find((d) => d.date === today);
    const hmSec = hmToday ? hmToday.minutesLogged * 60 : 0;
    return Math.max(localSec, hmSec);
  }, [timeEntries, heatmapDays, today]);

  const configuredClients = mcpEnv
    ? mcpEnv.clients.filter((c) => c.configured).length
    : 0;
  const mcpReady = Boolean(mcpEnv?.exeExists) || configuredClients > 0;

  const totalTodayTarget = Math.max(completedToday + todayDueCount, completedToday);
  const cycleOffset = activeCycle
    ? CYCLE_CIRCUMFERENCE * (1 - activeCycle.percent / 100)
    : CYCLE_CIRCUMFERENCE;

  return (
    <section
      aria-label={t('home.pulseTitle')}
      onPointerMove={specular.onPointerMove}
      onPointerLeave={specular.onPointerLeave}
      className="bento-card flex flex-col gap-3 p-3.5"
    >
      {/* Header */}
      <div className="flex items-center gap-2">
        <Activity size={14} style={{ color: 'var(--fb-primary)' }} />
        <h2
          className="fb-section-heading m-0 text-xs"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {t('home.pulseTitle')}
        </h2>
      </div>

      {/* Active Cycle Ring + Today's summary */}
      <div className="flex items-center gap-3.5">
        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 56 56"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="28"
              cy="28"
              r={CYCLE_RADIUS}
              fill="none"
              stroke="var(--fb-surface-container-highest)"
              strokeWidth={5}
            />
            <circle
              cx="28"
              cy="28"
              r={CYCLE_RADIUS}
              fill="none"
              stroke="var(--fb-primary)"
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={CYCLE_CIRCUMFERENCE}
              strokeDashoffset={cycleOffset}
              style={{ transition: 'stroke-dashoffset 360ms var(--fb-ease-effects)' }}
            />
          </svg>
          <span
            className="tabular-nums absolute text-[11px] font-bold"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            {activeCycle ? `${activeCycle.percent}%` : '—'}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {activeCycle ? (
            <button
              type="button"
              onClick={() => setActiveView('cycles')}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left"
            >
              <CalendarRange size={11} style={{ color: 'var(--fb-primary)' }} />
              <span
                className="truncate text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {activeCycle.cycle.name}
              </span>
              <span
                className="tabular-nums shrink-0 text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {activeCycle.done}/{activeCycle.total}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveView('cycles')}
              className="cursor-pointer border-0 bg-transparent p-0 text-left text-xs font-medium"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('home.pulseNoCycle')} · {t('home.pulseOpenCycles')}
            </button>
          )}

          <p
            className="tabular-nums m-0 text-[11px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('home.pulseDoneSummary', {
              done: completedToday,
              total: totalTodayTarget,
              focus: formatDurationShort(focusTodaySeconds),
            })}
          </p>
        </div>
      </div>

      {/* 7-Day GPU Sparkline (transform: scaleY only inside rounded overflow-hidden track) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span
            className="text-[11px] font-medium"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('home.pulseSevenDay')}
          </span>
          <span
            className="tabular-nums text-[10.5px] font-semibold"
            style={{ color: 'var(--fb-on-surface)' }}
          >
            <RollingNumber value={sparkline.reduce((s, d) => s + d.count, 0)} />
          </span>
        </div>

        <div className="grid grid-cols-7 gap-2" aria-label={t('home.pulseSevenDay')}>
          {sparkline.map((day) => {
            const scale = day.count > 0 ? Math.max(0.16, day.ratio) : 0.04;
            return (
              <div
                key={day.date}
                title={`${day.date}: ${day.count}`}
                className="flex flex-col items-center gap-1"
              >
                <div className="bento-sparkline-track">
                  <div
                    className="bento-sparkline-fill"
                    style={{
                      transform: `scaleY(${scale})`,
                      background: day.isToday
                        ? 'var(--fb-primary)'
                        : day.count > 0
                          ? 'color-mix(in oklab, var(--fb-primary) 58%, transparent)'
                          : 'var(--fb-outline-variant)',
                      opacity: day.count > 0 ? 1 : 0.35,
                    }}
                  />
                </div>
                <span
                  className="text-[10px]"
                  style={{
                    color: day.isToday
                      ? 'var(--fb-primary)'
                      : 'var(--fb-on-surface-variant)',
                    fontWeight: day.isToday ? 700 : 500,
                  }}
                >
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* MCP / AI Agent Status Pill */}
      <div
        className="flex items-center justify-between gap-2 pt-1"
        style={{ borderTop: '1px solid var(--fb-bento-hairline)' }}
      >
        <button
          type="button"
          onClick={() =>
            activeClaims.length > 0
              ? openOverlay({ kind: 'agent-activity' })
              : openOverlay({ kind: 'settings', tab: 'cli' })
          }
          className="fb-btn flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 border-0 px-2.5 py-1.5 text-left text-[11px]"
          style={{
            borderRadius: 'var(--fb-radius-pill)',
            background: 'var(--fb-state-hover)',
            color: 'var(--fb-on-surface)',
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Bot
              size={13}
              style={{
                color:
                  activeClaims.length > 0 || mcpReady
                    ? 'var(--fb-success)'
                    : 'var(--fb-on-surface-variant)',
              }}
            />
            <span className="truncate font-medium">
              {activeClaims.length > 0
                ? t('home.pulseAgentsActive', { count: activeClaims.length })
                : mcpReady
                  ? t('home.pulseMcpReady')
                  : t('home.pulseMcpMissing')}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {configuredClients > 0 ? (
              <Badge variant="outline" className="tabular-nums px-1.5 py-0 text-[9.5px]">
                {configuredClients}
              </Badge>
            ) : null}
            <ChevronRight size={12} style={{ color: 'var(--fb-on-surface-variant)' }} />
          </span>
        </button>
      </div>
    </section>
  );
}
