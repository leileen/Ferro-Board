import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Plus,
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

  const loadData = useCallback(async () => {
    try {
      const [nextRules, nextLogs] = await Promise.all([
        api.listAutomationRules(),
        api.listAutomationLogs(),
      ]);
      setRules(nextRules);
      setLogs(nextLogs);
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
    }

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
    }

    try {
      await api.upsertAutomationRule({
        id: '',
        name: ruleName,
        enabled: true,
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
    }
  };

  return (
    <div className="flex flex-col gap-3">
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
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                  style={{
                    background: 'var(--fb-surface-container-low)',
                    borderRadius: '8px',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                      {entry.ruleName}
                    </span>
                    <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                      {' '}· {entry.taskTitle} — {entry.actionSummary}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge
                      variant={
                        entry.status === 'executed'
                          ? 'success'
                          : entry.status === 'error'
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
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
