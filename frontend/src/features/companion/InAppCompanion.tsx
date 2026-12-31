import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, X } from 'lucide-react';

import { useTheme } from '@/design-system/ThemeProvider';
import { computeHomeTaskBuckets, countCompletedTodayLocal } from '@/features/home/homeUtils';
import { useT } from '@/i18n';
import { formatLocalIsoDate } from '@/lib/smartTaskParser';

function addDaysFromTodayIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatLocalIsoDate(d);
}
import * as api from '@/lib/tauri';
import type { PetState, TaskItem } from '@/lib/types';
import { useCompanionStore } from '@/stores/useCompanionStore';
import { useFocusStore } from '@/stores/useFocusStore';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { CompanionBriefingPopover } from './CompanionBriefingPopover';
import { PetAvatar } from './PetAvatar';
import {
  getCompanionDialogue,
  getMorningBriefing,
  shouldShowDailyReviewNudge,
} from './companionDialogue';

export function InAppCompanion() {
  const t = useT();
  const { designSystem, resolvedTheme } = useTheme();

  // Primitive selectors only (Zustand v5 safety)
  const enabled = useCompanionStore((s) => s.prefs.enabled);
  const skin = useCompanionStore((s) => s.prefs.skin);
  const persona = useCompanionStore((s) => s.prefs.persona);
  const autoPopOnFocus = useCompanionStore((s) => s.prefs.autoPopOnFocus);
  const localAiBriefing = useCompanionStore((s) => s.prefs.localAiBriefing);
  const desktopMode = useCompanionStore((s) => s.prefs.desktopMode);
  const desktopVisible = useCompanionStore((s) => s.desktopVisible);

  const locale = useSettingsStore((s) => s.locale);
  const allTasks = useWorkspaceStore((s) => s.allTasks);
  const projects = useWorkspaceStore((s) => s.projects);
  const externalSyncCount = useWorkspaceStore((s) => s.externalSyncCount);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const focusStatus = useFocusStore((s) => s.status);
  const focusPhase = useFocusStore((s) => s.phase);
  const focusWorkMinutes = useFocusStore((s) => s.workMinutes);
  const focusBreakMinutes = useFocusStore((s) => s.breakMinutes);
  const focusRemaining = useFocusStore((s) => s.remainingSeconds);
  const startFocus = useFocusStore((s) => s.start);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [bubbleIsReviewNudge, setBubbleIsReviewNudge] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [mcpActiveCount, setMcpActiveCount] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const briefedOnceRef = useRef(false);
  const reviewNudgedDateRef = useRef<string | null>(null);
  const prevCompletedRef = useRef<number | null>(null);

  const today = formatLocalIsoDate(new Date());
  const weekEnd = addDaysFromTodayIso(7);

  const buckets = useMemo(
    () =>
      computeHomeTaskBuckets(allTasks, projects, {
        selectedProjectId: null,
        today,
        weekEnd,
      }),
    [allTasks, projects, today, weekEnd],
  );

  const completedToday = useMemo(
    () => countCompletedTodayLocal(allTasks),
    [allTasks],
  );

  // Check active MCP agent claims when workspace syncs
  useEffect(() => {
    let active = true;
    void api
      .listActiveAgentClaims()
      .then((claims) => {
        if (active) setMcpActiveCount(claims.length);
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      active = false;
    };
  }, [externalSyncCount]);

  // Celebrate for 3s when a task is completed
  useEffect(() => {
    if (prevCompletedRef.current === null) {
      prevCompletedRef.current = completedToday;
      return;
    }
    if (completedToday > prevCompletedRef.current) {
      setCelebrating(true);
      setBubbleIsReviewNudge(false);
      setBubbleText(
        getCompanionDialogue({
          persona,
          locale,
          state: 'celebrate',
          completedTodayCount: completedToday,
        }),
      );
      const timer = window.setTimeout(() => {
        setCelebrating(false);
        setBubbleText(null);
      }, 3200);
      prevCompletedRef.current = completedToday;
      return () => window.clearTimeout(timer);
    }
    prevCompletedRef.current = completedToday;
  }, [completedToday, persona, locale]);

  // Morning / Daily Briefing bubble shown once after initial data load, auto-collapses after 6s
  useEffect(() => {
    if (!enabled || desktopVisible || briefedOnceRef.current) return;
    if (allTasks.length === 0 && projects.length === 0) return;

    briefedOnceRef.current = true;
    const msg = getMorningBriefing({
      persona,
      locale,
      overdueCount: buckets.overdue.length,
      dueTodayCount: buckets.dueToday.length,
      topFocusTitles: buckets.topFocus.map((item) => item.title),
    });
    setBubbleIsReviewNudge(false);
    setBubbleText(msg);

    const timer = window.setTimeout(() => {
      setBubbleText((curr) => (curr === msg ? null : curr));
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [
    enabled,
    desktopVisible,
    allTasks.length,
    projects.length,
    persona,
    locale,
    buckets.overdue.length,
    buckets.dueToday.length,
    buckets.topFocus,
  ]);

  // Daily Review gentle nudge after 17:30 if open tasks remain
  useEffect(() => {
    if (!enabled || desktopVisible) return;
    const check = () => {
      const now = new Date();
      const remaining = buckets.todaySection.length + buckets.overdue.length;
      if (shouldShowDailyReviewNudge(now, remaining, reviewNudgedDateRef.current)) {
        reviewNudgedDateRef.current = formatLocalIsoDate(now);
        setBubbleIsReviewNudge(true);
        setBubbleText(t('companion.dailyReviewNudge', { count: remaining }));
      }
    };
    check();
    const id = window.setInterval(check, 60_000);
    return () => window.clearInterval(id);
  }, [enabled, desktopVisible, buckets.todaySection.length, buckets.overdue.length, t]);

  // Close popover & bubble on outside click
  useEffect(() => {
    if (!popoverOpen && !bubbleText) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
        setBubbleText(null);
        setBubbleIsReviewNudge(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [popoverOpen, bubbleText]);

  // Hide inside app when disabled or when Desktop Companion window is already visible
  if (!enabled || desktopVisible) return null;

  const petState: PetState = celebrating
    ? 'celebrate'
    : mcpActiveCount > 0
      ? 'mcp'
      : focusStatus === 'running' && focusPhase === 'break'
        ? 'break'
        : focusStatus === 'running'
          ? 'focus'
          : buckets.overdue.length > 0
            ? 'overdue'
            : 'normal';

  const totalPhaseSec = (focusPhase === 'work' ? focusWorkMinutes : focusBreakMinutes) * 60;
  const focusProgress =
    totalPhaseSec > 0
      ? Math.min(1, Math.max(0, 1 - focusRemaining / totalPhaseSec))
      : 0;

  const currentDialogue = getCompanionDialogue({
    persona,
    locale,
    state: petState,
    overdueCount: buckets.overdue.length,
    dueTodayCount: buckets.dueToday.length,
    completedTodayCount: completedToday,
    topFocusTitles: buckets.topFocus.map((item) => item.title),
    focusElapsedMinutes: Math.floor((totalPhaseSec - focusRemaining) / 60),
    mcpActiveCount,
  });

  const handleStartFocus = (task: TaskItem) => {
    startFocus(task.id);
    setPopoverOpen(false);
    setBubbleText(null);
    if (autoPopOnFocus && desktopMode !== 'widget') {
      void api.showCompanion();
    }
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute bottom-4 left-4 flex flex-col items-start gap-2"
      style={{ zIndex: 45 }}
      data-testid="in-app-companion"
    >
      {/* Mini Briefing Popover */}
      {popoverOpen ? (
        <div className="pointer-events-auto">
          <CompanionBriefingPopover
            mode="in-app"
            persona={persona}
            locale={locale}
            overdueCount={buckets.overdue.length}
            dueTodayCount={buckets.dueToday.length}
            topFocus={buckets.topFocus}
            projects={projects}
            localAiBriefing={localAiBriefing}
            initialMessage={bubbleText ?? currentDialogue}
            onStartFocus={handleStartFocus}
            onOpenDailyReview={() => {
              setPopoverOpen(false);
              setBubbleText(null);
              openOverlay({ kind: 'daily-review' });
            }}
            onOpenSettings={() => {
              setPopoverOpen(false);
              openOverlay({ kind: 'settings', tab: 'companion' });
            }}
            onToggleDesktop={() => {
              setPopoverOpen(false);
              void api.showCompanion();
            }}
            onClose={() => setPopoverOpen(false)}
          />
        </div>
      ) : bubbleText ? (
        <div
          role="status"
          className="fc-glass-surface fc-bubble-in pointer-events-auto flex max-w-[260px] flex-col gap-1.5 px-3 py-2 text-xs leading-snug"
          style={{
            borderRadius: '16px',
            color: 'var(--fb-on-surface)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <span>{bubbleText}</span>
            <button
              type="button"
              onClick={() => {
                setBubbleText(null);
                setBubbleIsReviewNudge(false);
              }}
              aria-label={t('common.dismiss')}
              className="mt-0.5 shrink-0 cursor-pointer border-0 bg-transparent p-0.5 opacity-60 hover:opacity-100"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              <X size={11} />
            </button>
          </div>
          {bubbleIsReviewNudge ? (
            <button
              type="button"
              onClick={() => {
                setBubbleText(null);
                setBubbleIsReviewNudge(false);
                openOverlay({ kind: 'daily-review' });
              }}
              className="flex w-fit cursor-pointer items-center gap-1 rounded-full border-0 px-2.5 py-1 text-[11px] font-semibold"
              style={{
                background: 'var(--fb-primary)',
                color: 'var(--fb-on-primary)',
              }}
            >
              <CalendarCheck2 size={11} />
              {t('companion.openDailyReview')}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Pet Trigger Button */}
      <button
        type="button"
        onClick={() => {
          setPopoverOpen((open) => !open);
          setBubbleIsReviewNudge(false);
        }}
        aria-label={t('companion.title')}
        aria-expanded={popoverOpen}
        title={t('companion.title')}
        className="pointer-events-auto relative flex h-[74px] w-[74px] cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-2"
      >
        <PetAvatar
          skin={skin}
          state={petState}
          designSystem={designSystem}
          resolvedTheme={resolvedTheme}
          size={68}
          progress={focusProgress}
          interactive={!popoverOpen}
        />
      </button>
    </div>
  );
}
