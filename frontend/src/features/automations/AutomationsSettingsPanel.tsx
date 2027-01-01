import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Workflow,
  Zap,
} from 'lucide-react';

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
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  AutomationAction,
  AutomationLogEntry,
  AutomationRule,
  AutomationTrigger,
  Priority,
  TaskStatus,
  WebhookPreset,
} from '@/lib/types';
import { useToastStore } from '@/stores/useToastStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

type TriggerKind = AutomationTrigger['kind'];
type ActionKind = AutomationAction['kind'];

interface PresetDef {
  id: string;
  titleKey: 'automations.preset.subtasksTitle' | 'automations.preset.doneStopTimerTitle' | 'automations.preset.urgentNotifyTitle' | 'automations.preset.doingCycleTitle';
  descKey: 'automations.preset.subtasksDesc' | 'automations.preset.doneStopTimerDesc' | 'automations.preset.urgentNotifyDesc' | 'automations.preset.doingCycleDesc';
  buildRule: () => Omit<AutomationRule, 'lastRunAt' | 'runCount'>;
}

const PRESETS: PresetDef[] = [
  {
    id: 'preset-subtasks-done',
    titleKey: 'automations.preset.subtasksTitle',
    descKey: 'automations.preset.subtasksDesc',
    buildRule: () => ({
      id: 'preset-subtasks-done',
      name: 'All subtasks done -> Move to Done',
      enabled: true,
      projectId: null,
      trigger: { kind: 'all_subtasks_done' },
      action: { kind: 'move_to_lane', targetStatus: 'done' },
    }),
  },
  {
    id: 'preset-done-stop-timer',
    titleKey: 'automations.preset.doneStopTimerTitle',
    descKey: 'automations.preset.doneStopTimerDesc',
    buildRule: () => ({
      id: 'preset-done-stop-timer',
      name: 'Moved to Done -> Stop active timer',
      enabled: true,
      projectId: null,
      trigger: { kind: 'task_moved_to_lane', status: 'done' },
      action: { kind: 'stop_active_timer' },
    }),
  },
  {
    id: 'preset-urgent-notify',
    titleKey: 'automations.preset.urgentNotifyTitle',
    descKey: 'automations.preset.urgentNotifyDesc',
    buildRule: () => ({
      id: 'preset-urgent-notify',
      name: 'Priority Urgent -> Desktop notification',
      enabled: true,
      projectId: null,
      trigger: { kind: 'priority_or_label_changed', priority: 'urgent' },
      action: {
        kind: 'send_notification',
        message: 'Urgent task flagged: {title}',
      },
    }),
  },
  {
    id: 'preset-doing-cycle',
    titleKey: 'automations.preset.doingCycleTitle',
    descKey: 'automations.preset.doingCycleDesc',
    buildRule: () => ({
      id: 'preset-doing-cycle',
      name: 'Created in In Progress -> Assign active cycle',
      enabled: true,
      projectId: null,
      trigger: { kind: 'task_created_in_lane', status: 'doing' },
      action: { kind: 'assign_active_cycle' },
    }),
  },
];

const GIT_PRESETS: Array<{
  id: string;
  title: string;
  desc: string;
  buildRule: () => Omit<AutomationRule, 'lastRunAt' | 'runCount'>;
}> = [
  {
    id: 'preset-git-checkout-doing',
    title: 'Git Checkout feat/fb-XX → In Progress',
    desc: 'Auto-moves matching task to Doing when switching to its branch.',
    buildRule: () => ({
      id: 'preset-git-checkout-doing',
      name: 'Git Checkout branch → In Progress',
      enabled: true,
      projectId: null,
      trigger: { kind: 'git_branch_checked_out', branchPattern: null },
      action: { kind: 'move_to_lane', targetStatus: 'doing' },
    }),
  },
  {
    id: 'preset-git-commit-log',
    title: 'Git Commit mentions code → Append Log',
    desc: 'Appends commit SHA & message into task notes (idempotent).',
    buildRule: () => ({
      id: 'preset-git-commit-log',
      name: 'Git Commit → Append task log',
      enabled: true,
      projectId: null,
      trigger: { kind: 'git_commit_mentioned', branchPattern: null },
      action: { kind: 'append_task_log', template: '{message} ({branch})' },
    }),
  },
  {
    id: 'preset-git-merge-done',
    title: 'Git Merge into main → Done',
    desc: 'Moves task to Done when merged into main/master (anti-pull-storm).',
    buildRule: () => ({
      id: 'preset-git-merge-done',
      name: 'Git Merge main → Done',
      enabled: true,
      projectId: null,
      trigger: { kind: 'git_branch_merged', targetBranch: 'main,master' },
      action: { kind: 'move_to_lane', targetStatus: 'done' },
    }),
  },
];

function formatClock(ms: number | null | undefined): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AutomationsSettingsPanel() {
  const t = useT();
  const pushToast = useToastStore((s) => s.pushToast);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const projects = useWorkspaceStore((s) => s.projects);
  const labels = useWorkspaceStore((s) => s.labels);

  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [logs, setLogs] = useState<AutomationLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Builder state
  const [name, setName] = useState('');
  const [scopeProject, setScopeProject] = useState<string>('all');
  const [triggerKind, setTriggerKind] = useState<TriggerKind>('task_moved_to_lane');
  const [triggerStatus, setTriggerStatus] = useState<TaskStatus>('done');
  const [triggerPriority, setTriggerPriority] = useState<Priority>('urgent');
  const [triggerLabelId, setTriggerLabelId] = useState('');

  const [actionKind, setActionKind] = useState<ActionKind>('stop_active_timer');
  const [actionStatus, setActionStatus] = useState<TaskStatus>('done');
  const [actionPriority, setActionPriority] = useState<Priority>('high');
  const [actionLabelId, setActionLabelId] = useState('');
  const [actionMessage, setActionMessage] = useState('Automation triggered: {title}');
  const [logTemplate, setLogTemplate] = useState('{message} ({branch})');
  const [gitPattern, setGitPattern] = useState('');
  const [cliProgram, setCliProgram] = useState('');
  const [cliArgs, setCliArgs] = useState('');
  const [cliCwd, setCliCwd] = useState('');
  const [cliTimeout, setCliTimeout] = useState('30');
  const [webhookPreset, setWebhookPreset] = useState<WebhookPreset>('telegram');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [webhookChatId, setWebhookChatId] = useState('');
  const [webhookMsg, setWebhookMsg] = useState('Task {title} -> {status}');
  const [trustMap, setTrustMap] = useState<Record<string, boolean>>({});
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [nextRules, nextLogs, trustList] = await Promise.all([
        api.listAutomationRules(),
        api.listAutomationLogs(),
        api.getCliHookTrustStatuses(),
      ]);
      setRules(nextRules);
      setLogs(nextLogs);
      const tmap: Record<string, boolean> = {};
      for (const item of trustList) tmap[item.ruleId] = item.trusted;
      setTrustMap(tmap);
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const ruleMap = useMemo(() => {
    const map = new Map<string, AutomationRule>();
    for (const r of rules) map.set(r.id, r);
    return map;
  }, [rules]);

  const handleTogglePreset = async (preset: PresetDef) => {
    try {
      const existing = ruleMap.get(preset.id);
      if (existing) {
        await api.toggleAutomationRule(existing.id, !existing.enabled);
      } else {
        await api.upsertAutomationRule(preset.buildRule());
      }
      await loadData();
      pushToast({
        tone: 'success',
        message: t('automations.presetUpdated'),
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCreateRule = async (event: React.FormEvent) => {
    event.preventDefault();
    const ruleName =
      name.trim() || `${triggerKind.replace(/_/g, ' ')} -> ${actionKind.replace(/_/g, ' ')}`;

    let trigger: AutomationTrigger;
    switch (triggerKind) {
      case 'all_subtasks_done':
        trigger = { kind: 'all_subtasks_done' };
        break;
      case 'task_moved_to_lane':
        trigger = { kind: 'task_moved_to_lane', status: triggerStatus };
        break;
      case 'task_created_in_lane':
        trigger = { kind: 'task_created_in_lane', status: triggerStatus };
        break;
      case 'priority_or_label_changed':
        trigger = triggerLabelId
          ? { kind: 'priority_or_label_changed', labelId: triggerLabelId }
          : { kind: 'priority_or_label_changed', priority: triggerPriority };
        break;
      case 'git_branch_checked_out':
        trigger = { kind: 'git_branch_checked_out', branchPattern: gitPattern.trim() || null };
        break;
      case 'git_commit_mentioned':
        trigger = { kind: 'git_commit_mentioned', branchPattern: gitPattern.trim() || null };
        break;
      case 'git_branch_merged':
        trigger = { kind: 'git_branch_merged', targetBranch: gitPattern.trim() || 'main,master' };
        break;
    }

    const secretId = `webhook-${Date.now()}`;
    let action: AutomationAction;
    switch (actionKind) {
      case 'move_to_lane':
        action = { kind: 'move_to_lane', targetStatus: actionStatus };
        break;
      case 'stop_active_timer':
        action = { kind: 'stop_active_timer' };
        break;
      case 'assign_active_cycle':
        action = { kind: 'assign_active_cycle' };
        break;
      case 'set_priority':
        action = { kind: 'set_priority', priority: actionPriority };
        break;
      case 'add_label':
        if (!actionLabelId) {
          pushToast({ tone: 'error', message: t('automations.pickLabelError') });
          return;
        }
        action = { kind: 'add_label', labelId: actionLabelId };
        break;
      case 'send_notification':
        action = {
          kind: 'send_notification',
          message: actionMessage.trim() || 'Task updated: {title}',
        };
        break;
      case 'append_task_log':
        action = {
          kind: 'append_task_log',
          template: logTemplate.trim() || '{message} ({branch})',
        };
        break;
      case 'run_cli_hook':
        if (!cliProgram.trim()) {
          pushToast({ tone: 'error', message: 'Executable path is required.' });
          return;
        }
        action = {
          kind: 'run_cli_hook',
          program: cliProgram.trim(),
          args: cliArgs
            .split(/\r?\n/)
            .map((a) => a.trim())
            .filter(Boolean),
          cwd: cliCwd.trim() || null,
          timeoutSecs: Math.min(120, Math.max(1, Number.parseInt(cliTimeout, 10) || 30)),
        };
        break;
      case 'send_webhook':
        if (!webhookSecret.trim()) {
          pushToast({ tone: 'error', message: 'Webhook URL or Telegram Bot Token is required.' });
          return;
        }
        await api.saveWebhookSecret(secretId, webhookSecret.trim());
        action = {
          kind: 'send_webhook',
          preset: webhookPreset,
          secretId,
          chatId: webhookChatId.trim() || null,
          messageTemplate: webhookMsg.trim() || 'Task {title} -> {status}',
          customJsonTemplate: null,
        };
        break;
    }

    try {
      await api.upsertAutomationRule({
        id: '',
        name: ruleName,
        enabled: action.kind !== 'run_cli_hook', // Safe default: untrusted CLI hooks start disabled.
        projectId:
          scopeProject === 'current'
            ? activeProjectId
            : scopeProject === 'all'
              ? null
              : scopeProject,
        trigger,
        action,
      });
      setName('');
      setWebhookSecret('');
      await loadData();
      pushToast({ tone: 'success', message: t('automations.ruleCreated') });
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleToggleRule = async (rule: AutomationRule, enabled: boolean) => {
    try {
      await api.toggleAutomationRule(rule.id, enabled);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      await api.deleteAutomationRule(ruleId);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleClearLogs = async () => {
    try {
      await api.clearAutomationLogs();
      setLogs([]);
    } catch (err) {
      pushToast({
        tone: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const describeTrigger = (trigger: AutomationTrigger): string => {
    switch (trigger.kind) {
      case 'all_subtasks_done':
        return t('automations.trigger.allSubtasksDone');
      case 'task_moved_to_lane':
        return `${t('automations.trigger.taskMoved')} (${trigger.status ?? 'lane'})`;
      case 'task_created_in_lane':
        return `${t('automations.trigger.taskCreated')} (${trigger.status ?? 'lane'})`;
      case 'priority_or_label_changed':
        return trigger.labelId
          ? `${t('automations.trigger.labelAdded')}`
          : `${t('automations.trigger.priorityChanged')} (${trigger.priority ?? 'urgent'})`;
      case 'git_branch_checked_out':
        return `Git checkout (${trigger.branchPattern || 'any'})`;
      case 'git_commit_mentioned':
        return `Git commit mentions code (${trigger.branchPattern || 'any'})`;
      case 'git_branch_merged':
        return `Git merge → ${trigger.targetBranch || 'main,master'}`;
    }
  };

  const describeAction = (action: AutomationAction): string => {
    switch (action.kind) {
      case 'move_to_lane':
        return `${t('automations.action.moveToLane')} (${action.targetStatus ?? 'lane'})`;
      case 'stop_active_timer':
        return t('automations.action.stopTimer');
      case 'assign_active_cycle':
        return t('automations.action.assignCycle');
      case 'set_priority':
        return `${t('automations.action.setPriority')} (${action.priority})`;
      case 'add_label':
        return t('automations.action.addLabel');
      case 'send_notification':
        return t('automations.action.sendNotification');
      case 'append_task_log':
        return 'Append Git log to notes';
      case 'run_cli_hook':
        return `CLI Hook: ${action.program}`;
      case 'send_webhook':
        return `Webhook (${action.preset.toUpperCase()})`;
    }
  };

  return (
    <div className="flex flex-col gap-3" data-tour-id="settings.automations">
      {/* 1-Click Presets */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Zap size={15} style={{ color: 'var(--fb-primary)' }} />
            <CardTitle>{t('automations.presetsTitle')}</CardTitle>
          </div>
          <CardDescription>{t('automations.presetsDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PRESETS.map((preset) => {
            const existing = ruleMap.get(preset.id);
            const isOn = Boolean(existing?.enabled);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void handleTogglePreset(preset)}
                className="fb-card fb-card-interactive flex cursor-pointer items-start justify-between gap-2 p-3 text-left"
                style={{
                  borderColor: isOn ? 'var(--fb-primary)' : undefined,
                  background: isOn ? 'var(--fb-primary-container)' : undefined,
                }}
              >
                <div className="min-w-0">
                  <div
                    className="text-xs font-semibold"
                    style={{
                      color: isOn
                        ? 'var(--fb-on-primary-container)'
                        : 'var(--fb-on-surface)',
                    }}
                  >
                    {t(preset.titleKey)}
                  </div>
                  <div
                    className="mt-0.5 text-[11px]"
                    style={{
                      color: isOn
                        ? 'var(--fb-on-primary-container)'
                        : 'var(--fb-on-surface-variant)',
                      opacity: isOn ? 0.85 : 1,
                    }}
                  >
                    {t(preset.descKey)}
                  </div>
                </div>
                <Badge variant={isOn ? 'accent' : 'outline'}>
                  {isOn ? t('common.on') : t('common.off')}
                </Badge>
              </button>
            );
          })}
          {GIT_PRESETS.map((preset) => {
            const existing = ruleMap.get(preset.id);
            const isOn = Boolean(existing?.enabled);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void handleTogglePreset({ ...preset, titleKey: 'automations.preset.subtasksTitle', descKey: 'automations.preset.subtasksDesc' })}
                className="fb-card fb-card-interactive flex cursor-pointer items-start justify-between gap-2 p-3 text-left"
                style={{
                  borderColor: isOn ? 'var(--fb-primary)' : undefined,
                  background: isOn ? 'var(--fb-primary-container)' : undefined,
                }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{preset.title}</div>
                  <div className="mt-0.5 text-[11px] opacity-80">{preset.desc}</div>
                </div>
                <Badge variant={isOn ? 'accent' : 'outline'}>
                  {isOn ? t('common.on') : t('common.off')}
                </Badge>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {/* Natural-language Rule Builder */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Workflow size={15} style={{ color: 'var(--fb-primary)' }} />
            <CardTitle>{t('automations.builderTitle')}</CardTitle>
          </div>
          <CardDescription>{t('automations.builderDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleCreateRule(e)} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  label={t('automations.ruleName')}
                  placeholder={t('automations.ruleNamePlaceholder')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('automations.scope')}
                </span>
                <select
                  className="fb-input h-9 px-2.5 text-xs"
                  value={scopeProject}
                  onChange={(e) => setScopeProject(e.target.value)}
                >
                  <option value="all">{t('insights.scopeAll')}</option>
                  {activeProjectId ? (
                    <option value="current">{t('insights.scopeProject')}</option>
                  ) : null}
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Sentence builder: When [...] -> Then [...] */}
            <div
              className="flex flex-wrap items-end gap-2 p-3"
              style={{
                background: 'var(--fb-surface-container-low)',
                borderRadius: 'var(--fb-radius-control)',
                border: '1px solid var(--fb-outline-variant)',
              }}
            >
              <div className="flex min-w-[170px] flex-1 flex-col gap-1">
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: 'var(--fb-primary)' }}
                >
                  {t('automations.whenLabel')}
                </span>
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={triggerKind}
                  onChange={(e) => setTriggerKind(e.target.value as TriggerKind)}
                  aria-label={t('automations.whenLabel')}
                >
                  <option value="task_moved_to_lane">
                    {t('automations.trigger.taskMoved')}
                  </option>
                  <option value="task_created_in_lane">
                    {t('automations.trigger.taskCreated')}
                  </option>
                  <option value="all_subtasks_done">
                    {t('automations.trigger.allSubtasksDone')}
                  </option>
                  <option value="priority_or_label_changed">
                    {t('automations.trigger.priorityChanged')}
                  </option>
                  <option value="git_branch_checked_out">
                    Git: Branch Checked Out
                  </option>
                  <option value="git_commit_mentioned">
                    Git: Commit Mentions Task Code
                  </option>
                  <option value="git_branch_merged">
                    Git: Branch Merged to Main
                  </option>
                </select>
              </div>

              {(triggerKind === 'task_moved_to_lane' ||
                triggerKind === 'task_created_in_lane') ? (
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={triggerStatus}
                  onChange={(e) => setTriggerStatus(e.target.value as TaskStatus)}
                  aria-label="Trigger status"
                >
                  <option value="backlog">{t('status.backlog')}</option>
                  <option value="todo">{t('status.todo')}</option>
                  <option value="doing">{t('status.doing')}</option>
                  <option value="done">{t('status.done')}</option>
                </select>
              ) : null}

              {triggerKind === 'priority_or_label_changed' ? (
                <div className="flex items-center gap-1.5">
                  <select
                    className="fb-input h-8 px-2 text-xs"
                    value={triggerPriority}
                    onChange={(e) => {
                      setTriggerLabelId('');
                      setTriggerPriority(e.target.value as Priority);
                    }}
                    aria-label="Trigger priority"
                  >
                    <option value="urgent">{t('priority.urgent')}</option>
                    <option value="high">{t('priority.high')}</option>
                    <option value="medium">{t('priority.medium')}</option>
                    <option value="low">{t('priority.low')}</option>
                  </select>
                </div>
              ) : null}

              <ArrowRight
                size={15}
                className="mb-1.5 shrink-0"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              />

              <div className="flex min-w-[170px] flex-1 flex-col gap-1">
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: 'var(--fb-primary)' }}
                >
                  {t('automations.thenLabel')}
                </span>
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={actionKind}
                  onChange={(e) => setActionKind(e.target.value as ActionKind)}
                  aria-label={t('automations.thenLabel')}
                >
                  <option value="stop_active_timer">
                    {t('automations.action.stopTimer')}
                  </option>
                  <option value="move_to_lane">
                    {t('automations.action.moveToLane')}
                  </option>
                  <option value="assign_active_cycle">
                    {t('automations.action.assignCycle')}
                  </option>
                  <option value="set_priority">
                    {t('automations.action.setPriority')}
                  </option>
                  <option value="add_label">
                    {t('automations.action.addLabel')}
                  </option>
                  <option value="send_notification">
                    {t('automations.action.sendNotification')}
                  </option>
                  <option value="append_task_log">
                    Git: Append Commit Log
                  </option>
                  <option value="run_cli_hook">
                    Safe CLI Hook (Trust-Gated)
                  </option>
                  <option value="send_webhook">
                    Webhook (Telegram / Discord / Slack)
                  </option>
                </select>
              </div>

              {actionKind === 'move_to_lane' ? (
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={actionStatus}
                  onChange={(e) => setActionStatus(e.target.value as TaskStatus)}
                  aria-label="Target status"
                >
                  <option value="backlog">{t('status.backlog')}</option>
                  <option value="todo">{t('status.todo')}</option>
                  <option value="doing">{t('status.doing')}</option>
                  <option value="done">{t('status.done')}</option>
                </select>
              ) : null}

              {actionKind === 'set_priority' ? (
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={actionPriority}
                  onChange={(e) => setActionPriority(e.target.value as Priority)}
                  aria-label="Target priority"
                >
                  <option value="urgent">{t('priority.urgent')}</option>
                  <option value="high">{t('priority.high')}</option>
                  <option value="medium">{t('priority.medium')}</option>
                  <option value="low">{t('priority.low')}</option>
                </select>
              ) : null}

              {actionKind === 'add_label' ? (
                <select
                  className="fb-input h-8 px-2 text-xs"
                  value={actionLabelId}
                  onChange={(e) => setActionLabelId(e.target.value)}
                  aria-label="Target label"
                >
                  <option value="">{t('common.none')}</option>
                  {labels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {actionKind === 'send_notification' ? (
              <Input
                label={t('automations.notificationMessage')}
                value={actionMessage}
                onChange={(e) => setActionMessage(e.target.value)}
                placeholder="Urgent task: {title}"
              />
            ) : null}

            {(triggerKind === 'git_branch_checked_out' ||
              triggerKind === 'git_commit_mentioned' ||
              triggerKind === 'git_branch_merged') ? (
              <Input
                label={triggerKind === 'git_branch_merged' ? 'Target branch (comma-separated)' : 'Branch pattern filter (optional)'}
                value={gitPattern}
                onChange={(e) => setGitPattern(e.target.value)}
                placeholder={triggerKind === 'git_branch_merged' ? 'main,master' : 'feat/'}
              />
            ) : null}

            {actionKind === 'append_task_log' ? (
              <Input
                label="Git Log Template"
                value={logTemplate}
                onChange={(e) => setLogTemplate(e.target.value)}
                placeholder="{message} ({branch})"
              />
            ) : null}

            {actionKind === 'run_cli_hook' ? (
              <div className="flex flex-col gap-2 rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)', border: '1px solid var(--fb-card-border)' }}>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Terminal size={13} />
                  Safe Local CLI Hook (Env-Var Isolated · No Shell Injection)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Input label="Executable Path" value={cliProgram} onChange={(e) => setCliProgram(e.target.value)} placeholder="C:\\Tools\\notify.exe" />
                  </div>
                  <Input label="Timeout (s)" type="number" min={1} max={120} value={cliTimeout} onChange={(e) => setCliTimeout(e.target.value)} />
                </div>
                <Input label="Working Directory (optional)" value={cliCwd} onChange={(e) => setCliCwd(e.target.value)} placeholder="D:\\Project\\MyRepo" />
                <textarea
                  value={cliArgs}
                  onChange={(e) => setCliArgs(e.target.value)}
                  rows={2}
                  placeholder="Fixed args (one per line). Dynamic data passed via FERRO_TASK_ID, FERRO_TASK_TITLE, FERRO_BRANCH..."
                  className="fb-input w-full rounded-lg p-2 font-mono text-[11px]"
                />
              </div>
            ) : null}

            {actionKind === 'send_webhook' ? (
              <div className="flex flex-col gap-2 rounded-xl p-3" style={{ background: 'var(--fb-surface-container-low)', border: '1px solid var(--fb-card-border)' }}>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Send size={13} />
                  Webhook Action (Secret sealed in OS Keyring)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['telegram', 'discord', 'slack', 'custom_json'] as WebhookPreset[]).map((p) => (
                    <Button key={p} variant={webhookPreset === p ? 'primary' : 'secondary'} size="sm" onClick={() => setWebhookPreset(p)}>
                      {p === 'custom_json' ? 'Custom JSON' : p.toUpperCase()}
                    </Button>
                  ))}
                </div>
                <Input
                  label={webhookPreset === 'telegram' ? 'Telegram Bot Token (Keyring)' : 'Webhook URL (Keyring)'}
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder={webhookPreset === 'telegram' ? '123456:AAH...' : 'https://...'}
                />
                {webhookPreset === 'telegram' ? (
                  <Input label="Telegram Chat ID" value={webhookChatId} onChange={(e) => setWebhookChatId(e.target.value)} placeholder="-1001234567890" />
                ) : null}
                <Input label="Message Template" value={webhookMsg} onChange={(e) => setWebhookMsg(e.target.value)} placeholder="Task {title} -> {status}" />
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('automations.guardNote')}
              </span>
              <Button variant="primary" size="sm" type="submit">
                <Plus size={14} />
                {t('automations.createRule')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Active Rules List */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>{t('automations.rulesListTitle')}</CardTitle>
            <Badge variant="default" className="tabular-nums">
              {rules.length}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {loading ? (
            <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('common.loading')}
            </p>
          ) : rules.length === 0 ? (
            <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('automations.noRules')}
            </p>
          ) : (
            rules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5"
                style={{
                  border: '1px solid var(--fb-outline-variant)',
                  borderRadius: 'var(--fb-radius-control)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="truncate text-xs font-semibold"
                      style={{ color: 'var(--fb-on-surface)' }}
                    >
                      {rule.name}
                    </span>
                    <Badge variant="outline" className="tabular-nums text-[10px]">
                      {rule.runCount ?? 0} runs
                    </Badge>
                    {rule.lastRunAt ? (
                      <span
                        className="tabular-nums text-[10px]"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        {formatClock(rule.lastRunAt)}
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    <span>{describeTrigger(rule.trigger)}</span>
                    <ArrowRight size={11} />
                    <span>{describeAction(rule.action)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {rule.action.kind === 'run_cli_hook' ? (
                    trustMap[rule.id] ? (
                      <Badge variant="success" className="text-[10px]">
                        <ShieldCheck size={10} className="mr-1" />
                        Trusted
                      </Badge>
                    ) : (
                      <Button
                        variant="tonal"
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          void api.trustCliHookRule(rule.id).then(() => loadData()).then(() => {
                            pushToast({ tone: 'success', message: 'CLI Hook trusted on this machine.' });
                          });
                        }}
                      >
                        <ShieldAlert size={11} />
                        Trust &amp; Enable
                      </Button>
                    )
                  ) : null}
                  {rule.action.kind === 'send_webhook' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      onClick={() => {
                        const act = rule.action;
                        if (act.kind !== 'send_webhook') return;
                        void api
                          .testWebhookAction({
                            preset: act.preset,
                            secretId: act.secretId,
                            chatId: act.chatId,
                            messageTemplate: 'Ferro Board v1.3.0 webhook test OK!',
                          })
                          .then((res) => pushToast({ tone: 'success', message: res }))
                          .catch((err) => pushToast({ tone: 'error', message: String(err) }));
                      }}
                    >
                      <Send size={11} />
                      Test
                    </Button>
                  ) : null}
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={(checked) => void handleToggleRule(rule, checked)}
                    aria-label={rule.name}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={t('common.delete')}
                    onClick={() => void handleDeleteRule(rule.id)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Execution History Log */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity size={15} style={{ color: 'var(--fb-primary)' }} />
              <CardTitle>{t('automations.logsTitle')}</CardTitle>
            </div>
            {logs.length > 0 ? (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void handleClearLogs()}>
                {t('automations.clearLogs')}
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('automations.noLogs')}
            </p>
          ) : (
            <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1 px-2.5 py-1.5 text-[11px]"
                  style={{
                    background: 'var(--fb-surface-container-low)',
                    borderRadius: '8px',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                        {entry.ruleName}
                      </span>
                      <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                        {' '}· {entry.taskTitle} — {entry.actionSummary}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {entry.outputLog ? (
                        <button
                          type="button"
                          onClick={() => setExpandedLogId((prev) => (prev === entry.id ? null : entry.id))}
                          className="cursor-pointer border-0 bg-transparent text-[10px] underline opacity-80"
                          style={{ color: 'var(--fb-primary)' }}
                        >
                          {expandedLogId === entry.id ? 'Hide log' : 'stdout/stderr'}
                        </button>
                      ) : null}
                      <Badge
                        variant={
                          entry.status === 'executed'
                            ? 'success'
                            : entry.status === 'error' || entry.status === 'blocked_untrusted'
                              ? 'danger'
                              : 'warning'
                        }
                        className="text-[9px]"
                      >
                        {entry.status}
                      </Badge>
                      <span
                        className="tabular-nums text-[10px]"
                        style={{ color: 'var(--fb-on-surface-variant)' }}
                      >
                        d{entry.depth} · {formatClock(entry.executedAt)}
                      </span>
                    </div>
                  </div>
                  {expandedLogId === entry.id && entry.outputLog ? (
                    <pre className="m-0 max-h-32 overflow-auto rounded p-2 font-mono text-[10px]" style={{ background: 'var(--fb-surface-container)', color: 'var(--fb-on-surface)' }}>
                      {entry.outputLog}
                    </pre>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
