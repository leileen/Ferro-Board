import { useState } from 'react';
import {
  CalendarCheck2,
  ExternalLink,
  Moon,
  Play,
  Settings2,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';

import { PRIORITY_DOT_COLOR } from '@/features/home/homeUtils';
import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import type { CompanionPersona, Project, TaskItem } from '@/lib/types';

import { requestBriefingWithFallback } from './companionDialogue';

export interface CompanionBriefingPopoverProps {
  mode: 'in-app' | 'desktop';
  persona: CompanionPersona;
  locale: 'en' | 'vi';
  overdueCount: number;
  dueTodayCount: number;
  topFocus: TaskItem[];
  projects: Project[];
  localAiBriefing: boolean;
  initialMessage: string;
  sleepMode?: boolean;
  onStartFocus: (task: TaskItem) => void;
  onOpenDailyReview: () => void;
  onOpenSettings: () => void;
  onToggleDesktop: () => void;
  onToggleSleep?: () => void;
  onClose: () => void;
  onProgress?: (busy: boolean) => void;
}

export function CompanionBriefingPopover({
  mode,
  persona,
  locale,
  overdueCount,
  dueTodayCount,
  topFocus,
  projects,
  localAiBriefing,
  initialMessage,
  sleepMode = false,
  onStartFocus,
  onOpenDailyReview,
  onOpenSettings,
  onToggleDesktop,
  onToggleSleep,
  onClose,
}: CompanionBriefingPopoverProps) {
  const t = useT();
  const [message, setMessage] = useState(initialMessage);
  const [source, setSource] = useState<'local_ai' | 'offline' | 'fallback'>('offline');
  const [askingAi, setAskingAi] = useState(false);

  const projectById = new Map<string, Project>();
  for (const p of projects) projectById.set(p.id, p);

  const handleAskAi = async () => {
    setAskingAi(true);
    try {
      const res = await requestBriefingWithFallback({
        persona,
        locale,
        overdueCount,
        dueTodayCount,
        topTasks: topFocus.map((item) => item.title),
        useLocalAi: localAiBriefing,
      });
      setMessage(res.message);
      setSource(res.source);
    } finally {
      setAskingAi(false);
    }
  };

  const sourceBadge =
    source === 'local_ai'
      ? t('companion.sourceAi')
      : source === 'fallback'
        ? t('companion.sourceFallback')
        : t('companion.sourceOffline');

  return (
    <div
      role="dialog"
      aria-label={t('companion.title')}
      className="fc-glass-surface fc-bubble-in flex w-[308px] flex-col gap-2.5 p-3"
      style={{
        borderRadius: '22px',
        color: 'var(--fb-on-surface)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-bold tracking-tight">
            {t('companion.title')}
          </span>
          <Badge variant="outline" className="text-[9.5px] uppercase">
            {persona}
          </Badge>
          <Badge
            variant={source === 'local_ai' ? 'accent' : 'outline'}
            className="text-[9.5px]"
          >
            {sourceBadge}
          </Badge>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X size={13} />
        </Button>
      </div>

      {/* Briefing Message */}
      <div
        className="px-3 py-2 text-xs leading-relaxed"
        style={{
          background: 'var(--fb-surface-container-low)',
          borderRadius: '14px',
          color: 'var(--fb-on-surface)',
        }}
      >
        {message}
      </div>

      {/* Top 3 Focus Today */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-0.5">
          <span
            className="text-[11px] font-semibold"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {t('companion.topFocus')}
          </span>
          <span
            className="tabular-nums text-[10px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {topFocus.length}
          </span>
        </div>

        {topFocus.length === 0 ? (
          <p
            className="m-0 rounded-xl px-3 py-2.5 text-center text-xs"
            style={{
              background: 'var(--fb-surface-container-low)',
              color: 'var(--fb-on-surface-variant)',
            }}
          >
            {t('companion.noTasks')}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {topFocus.slice(0, 3).map((task) => {
              const proj = projectById.get(task.project_id);
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                  style={{
                    background: 'var(--fb-surface-container-low)',
                    borderRadius: '12px',
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: PRIORITY_DOT_COLOR[task.priority] }}
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-xs font-medium"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        {task.title}
                      </div>
                      {proj ? (
                        <div
                          className="tabular-nums text-[10px]"
                          style={{ color: 'var(--fb-on-surface-variant)' }}
                        >
                          {proj.key}-{task.number}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <Button
                    variant="tonal"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-[11px]"
                    aria-label={`${t('companion.focusStarted')}: ${task.title}`}
                    onClick={() => onStartFocus(task)}
                  >
                    <Play size={10} />
                    {t('home.focusBtn')}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Actions Footer */}
      <div className="flex flex-col gap-1.5 pt-0.5">
        <Button
          variant="primary"
          size="sm"
          className="h-8 w-full justify-center text-xs"
          disabled={askingAi}
          onClick={() => void handleAskAi()}
        >
          <Sparkles size={12} />
          {askingAi ? t('companion.askingAi') : t('companion.askAi')}
        </Button>

        <div className="flex items-center justify-between gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            className="h-7 flex-1 justify-center text-[11px]"
            onClick={onOpenDailyReview}
          >
            <CalendarCheck2 size={12} />
            {t('companion.openDailyReview')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            title={
              mode === 'in-app'
                ? t('companion.showDesktop')
                : t('companion.hideDesktop')
            }
            aria-label={
              mode === 'in-app'
                ? t('companion.showDesktop')
                : t('companion.hideDesktop')
            }
            onClick={onToggleDesktop}
          >
            <ExternalLink size={13} />
          </Button>
          {onToggleSleep ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              title={sleepMode ? t('companion.wake') : t('companion.sleepPeek')}
              aria-label={sleepMode ? t('companion.wake') : t('companion.sleepPeek')}
              onClick={onToggleSleep}
            >
              {sleepMode ? <Sun size={13} /> : <Moon size={13} />}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            title={t('companion.openSettings')}
            aria-label={t('companion.openSettings')}
            onClick={onOpenSettings}
          >
            <Settings2 size={13} />
          </Button>
        </div>
      </div>
    </div>
  );
}
