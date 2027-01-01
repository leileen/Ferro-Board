use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use chrono::Local;
use ferro_core::{Priority, ProjectStore, TaskItem, TaskStatus};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::commands::map_err;
use crate::notifications;
use crate::state::AppState;
use crate::util::{emit_state_changed, now_millis, read_json_or_default, write_json_atomic};

pub const MAX_DEPTH: u8 = 3;
const MAX_LOG_ENTRIES: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AutomationTrigger {
    AllSubtasksDone,
    TaskMovedToLane {
        #[serde(default, rename = "laneId")]
        lane_id: Option<String>,
        #[serde(default)]
        status: Option<TaskStatus>,
    },
    TaskCreatedInLane {
        #[serde(default, rename = "laneId")]
        lane_id: Option<String>,
        #[serde(default)]
        status: Option<TaskStatus>,
    },
    PriorityOrLabelChanged {
        #[serde(default)]
        priority: Option<Priority>,
        #[serde(default, rename = "labelId")]
        label_id: Option<String>,
    },
    GitBranchCheckedOut {
        #[serde(default, rename = "branchPattern")]
        branch_pattern: Option<String>,
    },
    GitCommitMentioned {
        #[serde(default, rename = "branchPattern")]
        branch_pattern: Option<String>,
    },
    GitBranchMerged {
        #[serde(default, rename = "targetBranch")]
        target_branch: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AutomationAction {
    MoveToLane {
        #[serde(default, rename = "targetLaneId")]
        target_lane_id: Option<String>,
        #[serde(default, rename = "targetStatus")]
        target_status: Option<TaskStatus>,
    },
    StopActiveTimer,
    AssignActiveCycle,
    SetPriority {
        priority: Priority,
    },
    AddLabel {
        #[serde(rename = "labelId")]
        label_id: String,
    },
    SendNotification {
        message: String,
    },
    AppendTaskLog {
        template: String,
    },
    RunCliHook {
        program: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        cwd: Option<String>,
        #[serde(default = "default_cli_timeout", rename = "timeoutSecs")]
        timeout_secs: u64,
    },
    SendWebhook {
        preset: crate::webhook::WebhookPreset,
        #[serde(rename = "secretId")]
        secret_id: String,
        #[serde(default, rename = "chatId")]
        chat_id: Option<String>,
        #[serde(rename = "messageTemplate")]
        message_template: String,
        #[serde(default, rename = "customJsonTemplate")]
        custom_json_template: Option<String>,
    },
}

fn default_cli_timeout() -> u64 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    #[serde(default)]
    pub project_id: Option<String>,
    pub trigger: AutomationTrigger,
    pub action: AutomationAction,
    #[serde(default)]
    pub last_run_at: Option<i64>,
    #[serde(default)]
    pub run_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationLogEntry {
    pub id: String,
    pub rule_id: String,
    pub rule_name: String,
    pub task_id: String,
    pub task_title: String,
    pub action_summary: String,
    pub executed_at: i64,
    pub depth: u8,
    pub status: String,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub output_log: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AutomationStoreData {
    pub rules: Vec<AutomationRule>,
    pub logs: Vec<AutomationLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AutomationUndoHint {
    MoveToLane {
        #[serde(rename = "taskId")]
        task_id: String,
        #[serde(rename = "laneId")]
        lane_id: String,
    },
    SetPriority {
        #[serde(rename = "taskId")]
        task_id: String,
        priority: Priority,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationExecutedEvent {
    pub rule_id: String,
    pub rule_name: String,
    pub task_id: String,
    pub task_title: String,
    pub action_summary: String,
    pub undo_action: Option<AutomationUndoHint>,
}

#[derive(Debug, Clone)]
pub enum AutomationEvent {
    AllSubtasksDone {
        task: TaskItem,
    },
    TaskMovedToLane {
        task: TaskItem,
    },
    TaskCreatedInLane {
        task: TaskItem,
    },
    PriorityChanged {
        task: TaskItem,
        new_priority: Priority,
    },
    LabelAdded {
        task: TaskItem,
        label_id: String,
    },
    GitBranchCheckedOut {
        task: TaskItem,
        branch: String,
    },
    GitCommitMentioned {
        task: TaskItem,
        sha: String,
        message: String,
        branch: String,
    },
    GitBranchMerged {
        task: TaskItem,
        branch: String,
        target_branch: String,
        sha: String,
    },
}

impl AutomationEvent {
    fn task(&self) -> &TaskItem {
        match self {
            AutomationEvent::AllSubtasksDone { task }
            | AutomationEvent::TaskMovedToLane { task }
            | AutomationEvent::TaskCreatedInLane { task }
            | AutomationEvent::PriorityChanged { task, .. }
            | AutomationEvent::LabelAdded { task, .. }
            | AutomationEvent::GitBranchCheckedOut { task, .. }
            | AutomationEvent::GitCommitMentioned { task, .. }
            | AutomationEvent::GitBranchMerged { task, .. } => task,
        }
    }

    pub fn git_branch(&self) -> Option<&str> {
        match self {
            AutomationEvent::GitBranchCheckedOut { branch, .. }
            | AutomationEvent::GitCommitMentioned { branch, .. }
            | AutomationEvent::GitBranchMerged { branch, .. } => Some(branch.as_str()),
            _ => None,
        }
    }

    pub fn git_sha(&self) -> Option<&str> {
        match self {
            AutomationEvent::GitCommitMentioned { sha, .. }
            | AutomationEvent::GitBranchMerged { sha, .. } => Some(sha.as_str()),
            _ => None,
        }
    }

    pub fn git_message(&self) -> Option<&str> {
        match self {
            AutomationEvent::GitCommitMentioned { message, .. } => Some(message.as_str()),
            _ => None,
        }
    }
}

pub fn load_automations(path: &Path) -> Result<AutomationStoreData, String> {
    read_json_or_default(path)
}

pub fn save_automations(path: &Path, data: &AutomationStoreData) -> Result<(), String> {
    write_json_atomic(path, data)
}

fn trigger_matches(trigger: &AutomationTrigger, event: &AutomationEvent) -> bool {
    match (trigger, event) {
        (AutomationTrigger::AllSubtasksDone, AutomationEvent::AllSubtasksDone { .. }) => true,
        (
            AutomationTrigger::TaskMovedToLane { lane_id, status },
            AutomationEvent::TaskMovedToLane { task },
        ) => {
            if let Some(target_lane) = lane_id.as_deref()
                && !target_lane.is_empty()
                && task.lane_id != target_lane
            {
                return false;
            }
            if let Some(target_status) = status
                && task.status != *target_status
            {
                return false;
            }
            lane_id.as_deref().is_some_and(|s| !s.is_empty()) || status.is_some()
        }
        (
            AutomationTrigger::TaskCreatedInLane { lane_id, status },
            AutomationEvent::TaskCreatedInLane { task },
        ) => {
            if let Some(target_lane) = lane_id.as_deref()
                && !target_lane.is_empty()
                && task.lane_id != target_lane
            {
                return false;
            }
            if let Some(target_status) = status
                && task.status != *target_status
            {
                return false;
            }
            lane_id.as_deref().is_some_and(|s| !s.is_empty()) || status.is_some()
        }
        (
            AutomationTrigger::PriorityOrLabelChanged { priority, label_id },
            AutomationEvent::PriorityChanged { new_priority, .. },
        ) => {
            let prio_ok = priority.as_ref().is_some_and(|p| p == new_priority);
            prio_ok && (label_id.as_deref().is_none_or(str::is_empty))
        }
        (
            AutomationTrigger::PriorityOrLabelChanged { label_id, .. },
            AutomationEvent::LabelAdded {
                label_id: added_id, ..
            },
        ) => label_id.as_deref().is_some_and(|l| !l.is_empty() && l == added_id),
        (
            AutomationTrigger::GitBranchCheckedOut { branch_pattern },
            AutomationEvent::GitBranchCheckedOut { branch, .. },
        ) => match branch_pattern.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(pat) => branch.to_ascii_lowercase().contains(&pat.to_ascii_lowercase()),
            None => true,
        },
        (
            AutomationTrigger::GitCommitMentioned { branch_pattern },
            AutomationEvent::GitCommitMentioned { branch, .. },
        ) => match branch_pattern.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(pat) => branch.to_ascii_lowercase().contains(&pat.to_ascii_lowercase()),
            None => true,
        },
        (
            AutomationTrigger::GitBranchMerged { target_branch },
            AutomationEvent::GitBranchMerged { target_branch: actual, .. },
        ) => match target_branch.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(expected) => expected
                .split(',')
                .any(|e| e.trim().eq_ignore_ascii_case(actual)),
            None => true,
        },
        _ => false,
    }
}

fn push_log(data: &mut AutomationStoreData, entry: AutomationLogEntry) {
    data.logs.insert(0, entry);
    if data.logs.len() > MAX_LOG_ENTRIES {
        data.logs.truncate(MAX_LOG_ENTRIES);
    }
}

fn format_priority(priority: Priority) -> &'static str {
    match priority {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}

fn format_status(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

struct ExecOutcome {
    summary: String,
    undo: Option<AutomationUndoHint>,
    follow_ups: Vec<AutomationEvent>,
    output_log: Option<String>,
}

fn execute_action(
    store: &ProjectStore,
    task: &TaskItem,
    event: &AutomationEvent,
    action: &AutomationAction,
    notifier: Option<&dyn Fn(&str, &str)>,
) -> Result<Option<ExecOutcome>, String> {
    let fresh = store
        .task(task.id.clone())
        .map_err(map_err)?
        .unwrap_or_else(|| task.clone());

    match action {
        AutomationAction::MoveToLane {
            target_lane_id,
            target_status,
        } => {
            let lanes = store.lanes(fresh.project_id.clone()).map_err(map_err)?;
            let target_lane = if let Some(lane_id) = target_lane_id.as_deref().filter(|s| !s.is_empty())
            {
                lanes.into_iter().find(|l| l.id == lane_id)
            } else if let Some(status) = target_status {
                lanes.into_iter().find(|l| l.status == *status)
            } else {
                None
            };
            let Some(lane) = target_lane else {
                return Ok(None);
            };
            if fresh.lane_id == lane.id {
                return Ok(None);
            }
            let prev_lane_id = fresh.lane_id.clone();
            let lane_name = lane.name.clone();
            let lane_status = lane.status;
            let moved = store
                .move_task(fresh.id.clone(), lane.id, 0)
                .map_err(map_err)?;
            let mut follow_ups = vec![AutomationEvent::TaskMovedToLane {
                task: moved.clone(),
            }];
            if lane_status == TaskStatus::Done
                && let Some(parent_id) = moved.parent_id.clone()
                && let Ok(siblings) = store.subtasks(parent_id.clone())
                && !siblings.is_empty()
                && siblings.iter().all(|s| s.status == TaskStatus::Done)
                && let Ok(Some(parent)) = store.task(parent_id)
            {
                follow_ups.push(AutomationEvent::AllSubtasksDone { task: parent });
            }
            Ok(Some(ExecOutcome {
                summary: format!("Moved to {lane_name}"),
                undo: Some(AutomationUndoHint::MoveToLane {
                    task_id: fresh.id,
                    lane_id: prev_lane_id,
                }),
                follow_ups,
                output_log: None,
            }))
        }
        AutomationAction::StopActiveTimer => {
            if let Some(entry) = store.stop_timer(fresh.id.clone()).map_err(map_err)? {
                return Ok(Some(ExecOutcome {
                    summary: format!("Stopped timer ({}s logged)", entry.seconds),
                    undo: None,
                    follow_ups: Vec::new(),
                    output_log: None,
                }));
            }
            // ferro-core auto-stops running timers inside move_task when entering Done;
            // recognize a timer that was just ended by this transition so the rule logs accurately.
            let now = now_millis() as i64;
            if let Ok(entries) = store.time_entries(fresh.id)
                && let Some(recent) = entries
                    .into_iter()
                    .find(|e| e.ended_at.is_some_and(|end| now.saturating_sub(end) <= 5_000))
            {
                return Ok(Some(ExecOutcome {
                    summary: format!("Stopped timer ({}s logged)", recent.seconds),
                    undo: None,
                    follow_ups: Vec::new(),
                    output_log: None,
                }));
            }
            Ok(None)
        }
        AutomationAction::AssignActiveCycle => {
            let cycles = store.cycles(fresh.project_id.clone()).map_err(map_err)?;
            if cycles.is_empty() {
                return Ok(None);
            }
            let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
            let active = cycles
                .iter()
                .find(|c| c.start_date <= today && today <= c.end_date)
                .or_else(|| cycles.last())
                .cloned();
            let Some(cycle) = active else {
                return Ok(None);
            };
            if fresh.cycle_id.as_deref() == Some(cycle.id.as_str()) {
                return Ok(None);
            }
            let mut updated = fresh;
            updated.cycle_id = Some(cycle.id);
            store.update_task(updated).map_err(map_err)?;
            Ok(Some(ExecOutcome {
                summary: format!("Assigned to cycle '{}'", cycle.name),
                undo: None,
                follow_ups: Vec::new(),
                output_log: None,
            }))
        }
        AutomationAction::SetPriority { priority } => {
            if fresh.priority == *priority {
                return Ok(None);
            }
            let prev = fresh.priority;
            let mut updated = fresh.clone();
            updated.priority = *priority;
            let saved = store.update_task(updated).map_err(map_err)?;
            Ok(Some(ExecOutcome {
                summary: format!("Set priority to {}", format_priority(*priority)),
                undo: Some(AutomationUndoHint::SetPriority {
                    task_id: fresh.id,
                    priority: prev,
                }),
                follow_ups: vec![AutomationEvent::PriorityChanged {
                    task: saved,
                    new_priority: *priority,
                }],
                output_log: None,
            }))
        }
        AutomationAction::AddLabel { label_id } => {
            if label_id.is_empty() || fresh.label_ids.contains(label_id) {
                return Ok(None);
            }
            let labels = store.labels(fresh.project_id.clone()).map_err(map_err)?;
            if !labels.iter().any(|l| l.id == *label_id) {
                return Ok(None);
            }
            let mut next_labels = fresh.label_ids.clone();
            next_labels.push(label_id.clone());
            let saved = store
                .set_task_labels(fresh.id.clone(), next_labels)
                .map_err(map_err)?;
            Ok(Some(ExecOutcome {
                summary: "Added label".to_string(),
                undo: None,
                follow_ups: vec![AutomationEvent::LabelAdded {
                    task: saved,
                    label_id: label_id.clone(),
                }],
                output_log: None,
            }))
        }
        AutomationAction::SendNotification { message } => {
            let rendered = message.replace("{title}", &fresh.title);
            let body = if rendered.trim().is_empty() {
                format!(
                    "{} ({})",
                    fresh.title,
                    format_status(fresh.status)
                )
            } else {
                rendered
            };
            if let Some(send) = notifier {
                send("Ferro Board · Automation", &body);
            }
            Ok(Some(ExecOutcome {
                summary: format!("Notification: {body}"),
                undo: None,
                follow_ups: Vec::new(),
                output_log: None,
            }))
        }
        AutomationAction::AppendTaskLog { template } => {
            let sha = event.git_sha().unwrap_or("");
            let short_sha = &sha[..sha.len().min(7)];
            let branch = event.git_branch().unwrap_or("");
            let msg = event.git_message().unwrap_or("");
            if !short_sha.is_empty() && fresh.notes.contains(short_sha) {
                return Ok(None);
            }
            let rendered = template
                .replace("{sha}", short_sha)
                .replace("{branch}", branch)
                .replace("{message}", msg)
                .replace("{title}", &fresh.title);
            let line = format!("- Git [{short_sha}]: {}", rendered.trim());
            let mut updated = fresh;
            if updated.notes.trim().is_empty() {
                updated.notes = line.clone();
            } else {
                updated.notes = format!("{}\n{line}", updated.notes.trim_end());
            }
            store.update_task(updated).map_err(map_err)?;
            Ok(Some(ExecOutcome {
                summary: format!("Appended Git log ({short_sha})"),
                undo: None,
                follow_ups: Vec::new(),
                output_log: Some(line),
            }))
        }
        AutomationAction::RunCliHook {
            program,
            args,
            cwd,
            timeout_secs,
        } => {
            let spec = crate::safe_cli::CliHookSpec {
                program: program.clone(),
                args: args.clone(),
                cwd: cwd.clone(),
                timeout_secs: *timeout_secs,
            };
            let proj_key = store
                .projects(true)
                .unwrap_or_default()
                .into_iter()
                .find(|p| p.id == fresh.project_id)
                .map(|p| p.key)
                .unwrap_or_default();
            let task_code = format!("{proj_key}-{}", fresh.number);
            let branch = event.git_branch().unwrap_or("");
            let status_s = format_status(fresh.status);
            let vault_id = std::env::var("FERRO_ACTIVE_VAULT_ID").unwrap_or_else(|_| "default".to_string());
            let env_vars = [
                ("FERRO_TASK_ID", fresh.id.as_str()),
                ("FERRO_TASK_CODE", task_code.as_str()),
                ("FERRO_TASK_TITLE", fresh.title.as_str()),
                ("FERRO_VAULT_ID", vault_id.as_str()),
                ("FERRO_PROJECT_KEY", proj_key.as_str()),
                ("FERRO_BRANCH", branch),
                ("FERRO_STATUS", status_s),
            ];
            let trust_path = crate::safe_cli::local_trust_store_path();
            match crate::safe_cli::execute_cli_hook(&spec, &env_vars, &trust_path, None) {
                Ok(res) => Ok(Some(ExecOutcome {
                    summary: if res.timed_out {
                        format!("CLI hook timed out ({timeout_secs}s)")
                    } else {
                        format!("CLI hook exit {}", res.exit_code.unwrap_or(-1))
                    },
                    undo: None,
                    follow_ups: Vec::new(),
                    output_log: if res.combined_redacted.is_empty() {
                        None
                    } else {
                        Some(res.combined_redacted)
                    },
                })),
                Err(err) => Err(err),
            }
        }
        AutomationAction::SendWebhook {
            preset,
            secret_id,
            chat_id,
            message_template,
            custom_json_template,
        } => {
            let branch = event.git_branch().unwrap_or("");
            let rendered = message_template
                .replace("{title}", &fresh.title)
                .replace("{status}", format_status(fresh.status))
                .replace("{branch}", branch);
            let preset_copy = *preset;
            let secret_copy = secret_id.clone();
            let chat_copy = chat_id.clone();
            let tpl_copy = custom_json_template.clone();
            std::thread::spawn(move || {
                let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else {
                    return;
                };
                if let Err(err) = rt.block_on(crate::webhook::dispatch_webhook(
                    preset_copy,
                    &secret_copy,
                    chat_copy.as_deref(),
                    &rendered,
                    tpl_copy.as_deref(),
                )) {
                    eprintln!("[webhook] dispatch error: {err}");
                }
            });
            Ok(Some(ExecOutcome {
                summary: format!("Dispatched webhook ({secret_id})"),
                undo: None,
                follow_ups: Vec::new(),
                output_log: None,
            }))
        }
    }
}

/// Evaluates local workflow automations with strict anti-recursion protection
/// (`MAX_DEPTH = 3`, `visited_rule_ids`) and sync-suppression (`is_syncing`).
pub fn evaluate_event(
    store: &ProjectStore,
    automations_path: &Path,
    is_syncing: &AtomicBool,
    event: AutomationEvent,
    notifier: Option<&dyn Fn(&str, &str)>,
) -> Result<Vec<AutomationExecutedEvent>, String> {
    if is_syncing.load(Ordering::SeqCst) {
        return Ok(Vec::new());
    }

    let mut data = load_automations(automations_path)?;
    if data.rules.is_empty() {
        return Ok(Vec::new());
    }

    let mut visited: HashSet<String> = HashSet::new();
    let mut executed: Vec<AutomationExecutedEvent> = Vec::new();
    let mut dirty = false;

    evaluate_recursive(
        store,
        &mut data,
        &mut dirty,
        event,
        0,
        &mut visited,
        &mut executed,
        notifier,
    );

    if dirty {
        save_automations(automations_path, &data)?;
    }
    Ok(executed)
}

#[allow(clippy::too_many_arguments)]
fn evaluate_recursive(
    store: &ProjectStore,
    data: &mut AutomationStoreData,
    dirty: &mut bool,
    event: AutomationEvent,
    depth: u8,
    visited_rule_ids: &mut HashSet<String>,
    executed: &mut Vec<AutomationExecutedEvent>,
    notifier: Option<&dyn Fn(&str, &str)>,
) {
    let task = event.task().clone();
    let candidate_indices: Vec<usize> = data
        .rules
        .iter()
        .enumerate()
        .filter(|(_, rule)| {
            rule.enabled
                && rule
                    .project_id
                    .as_deref()
                    .is_none_or(|pid| pid.is_empty() || pid == task.project_id)
                && trigger_matches(&rule.trigger, &event)
        })
        .map(|(idx, _)| idx)
        .collect();

    for idx in candidate_indices {
        let rule_id = data.rules[idx].id.clone();
        let rule_name = data.rules[idx].name.clone();
        let action = data.rules[idx].action.clone();
        let now = now_millis() as i64;

        if depth >= MAX_DEPTH {
            eprintln!(
                "[automation] MAX_DEPTH ({MAX_DEPTH}) reached, skipping rule '{rule_name}' ({rule_id})"
            );
            push_log(
                data,
                AutomationLogEntry {
                    id: Uuid::new_v4().to_string(),
                    rule_id,
                    rule_name,
                    task_id: task.id.clone(),
                    task_title: task.title.clone(),
                    action_summary: format!("Skipped (max depth {MAX_DEPTH} reached)"),
                    executed_at: now,
                    depth,
                    status: "skipped_depth".to_string(),
                    error: Some(format!("Exceeded MAX_DEPTH={MAX_DEPTH}")),
                    output_log: None,
                },
            );
            *dirty = true;
            continue;
        }

        if visited_rule_ids.contains(&rule_id) {
            eprintln!(
                "[automation] cycle guard triggered, skipping already-visited rule '{rule_name}' ({rule_id})"
            );
            push_log(
                data,
                AutomationLogEntry {
                    id: Uuid::new_v4().to_string(),
                    rule_id,
                    rule_name,
                    task_id: task.id.clone(),
                    task_title: task.title.clone(),
                    action_summary: "Skipped (recursion cycle prevented)".to_string(),
                    executed_at: now,
                    depth,
                    status: "skipped_cycle".to_string(),
                    error: Some("Rule already visited in this execution chain".to_string()),
                    output_log: None,
                },
            );
            *dirty = true;
            continue;
        }

        visited_rule_ids.insert(rule_id.clone());

        match execute_action(store, &task, &event, &action, notifier) {
            Ok(Some(outcome)) => {
                data.rules[idx].last_run_at = Some(now);
                data.rules[idx].run_count = data.rules[idx].run_count.saturating_add(1);
                push_log(
                    data,
                    AutomationLogEntry {
                        id: Uuid::new_v4().to_string(),
                        rule_id: rule_id.clone(),
                        rule_name: rule_name.clone(),
                        task_id: task.id.clone(),
                        task_title: task.title.clone(),
                        action_summary: outcome.summary.clone(),
                        executed_at: now,
                        depth,
                        status: "executed".to_string(),
                        error: None,
                        output_log: outcome.output_log,
                    },
                );
                *dirty = true;
                executed.push(AutomationExecutedEvent {
                    rule_id,
                    rule_name,
                    task_id: task.id.clone(),
                    task_title: task.title.clone(),
                    action_summary: outcome.summary,
                    undo_action: outcome.undo,
                });

                for follow_up in outcome.follow_ups {
                    evaluate_recursive(
                        store,
                        data,
                        dirty,
                        follow_up,
                        depth.saturating_add(1),
                        visited_rule_ids,
                        executed,
                        notifier,
                    );
                }
            }
            Ok(None) => {
                // No-op (e.g. no running timer, task already in target lane).
            }
            Err(err) => {
                let status = if err.starts_with("BLOCKED_UNTRUSTED") {
                    "blocked_untrusted"
                } else {
                    "error"
                };
                push_log(
                    data,
                    AutomationLogEntry {
                        id: Uuid::new_v4().to_string(),
                        rule_id,
                        rule_name,
                        task_id: task.id.clone(),
                        task_title: task.title.clone(),
                        action_summary: if status == "blocked_untrusted" {
                            "Blocked (Untrusted CLI hook)".to_string()
                        } else {
                            "Action failed".to_string()
                        },
                        executed_at: now,
                        depth,
                        status: status.to_string(),
                        error: Some(err),
                        output_log: None,
                    },
                );
                *dirty = true;
            }
        }
    }
}

pub fn dispatch_for_app(app: &AppHandle, state: &AppState, event: AutomationEvent) {
    if state.background_paused.load(Ordering::SeqCst)
        || state.is_importing.load(Ordering::SeqCst)
    {
        return;
    }
    let app_clone = app.clone();
    let notifier = move |title: &str, body: &str| {
        let _ = notifications::send_notification(&app_clone, title, body);
    };

    if let Ok(executed) = evaluate_event(
        &state.store(),
        &state.automations_path(),
        &state.is_syncing,
        event,
        Some(&notifier),
    ) && !executed.is_empty()
    {
        for evt in &executed {
            let _ = app.emit("automation:executed", evt);
        }
        emit_state_changed(app, &state.store(), "automation", "rule_executed");
    }
}

pub fn check_and_dispatch_parent_subtasks_done(
    app: &AppHandle,
    state: &AppState,
    task: &TaskItem,
) {
    if task.status != TaskStatus::Done {
        return;
    }
    let Some(parent_id) = task.parent_id.clone() else {
        return;
    };
    if let Ok(siblings) = state.store().subtasks(parent_id.clone())
        && !siblings.is_empty()
        && siblings.iter().all(|s| s.status == TaskStatus::Done)
        && let Ok(Some(parent)) = state.store().task(parent_id)
    {
        dispatch_for_app(app, state, AutomationEvent::AllSubtasksDone { task: parent });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_env() -> (std::path::PathBuf, std::sync::Arc<ProjectStore>, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("ferro-auto-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("FerroBoard.sqlite");
        let auto_path = dir.join("automations.json");
        let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        store.set_actor("auto-test");
        (dir, store, auto_path)
    }

    #[test]
    fn anti_recursion_blocks_ping_pong_cycle_via_visited_rule_ids() {
        let (dir, store, auto_path) = temp_env();
        let proj = store.create_project("Auto".into()).unwrap();
        let lanes = store.lanes(proj.id.clone()).unwrap();
        let todo_lane = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store
            .create_task(todo_lane.id.clone(), "Ping Pong".into(), false)
            .unwrap();

        let data = AutomationStoreData {
            rules: vec![
                AutomationRule {
                    id: "rule-a".into(),
                    name: "Doing -> Done".into(),
                    enabled: true,
                    project_id: None,
                    trigger: AutomationTrigger::TaskMovedToLane {
                        lane_id: None,
                        status: Some(TaskStatus::Doing),
                    },
                    action: AutomationAction::MoveToLane {
                        target_lane_id: None,
                        target_status: Some(TaskStatus::Done),
                    },
                    last_run_at: None,
                    run_count: 0,
                },
                AutomationRule {
                    id: "rule-b".into(),
                    name: "Done -> Doing".into(),
                    enabled: true,
                    project_id: None,
                    trigger: AutomationTrigger::TaskMovedToLane {
                        lane_id: None,
                        status: Some(TaskStatus::Done),
                    },
                    action: AutomationAction::MoveToLane {
                        target_lane_id: None,
                        target_status: Some(TaskStatus::Doing),
                    },
                    last_run_at: None,
                    run_count: 0,
                },
            ],
            logs: Vec::new(),
        };
        save_automations(&auto_path, &data).unwrap();

        let moved = store
            .set_task_status(task.id.clone(), TaskStatus::Doing)
            .unwrap();
        let is_syncing = AtomicBool::new(false);
        let executed = evaluate_event(
            &store,
            &auto_path,
            &is_syncing,
            AutomationEvent::TaskMovedToLane { task: moved },
            None,
        )
        .unwrap();

        assert_eq!(executed.len(), 2);
        let reloaded = load_automations(&auto_path).unwrap();
        assert!(
            reloaded.logs.iter().any(|l| l.status == "skipped_cycle"),
            "expected cycle guard log entry, got {:?}",
            reloaded.logs
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn anti_recursion_enforces_max_depth_limit() {
        let (dir, store, auto_path) = temp_env();
        let proj = store.create_project("Depth".into()).unwrap();
        let lanes = store.lanes(proj.id.clone()).unwrap();
        let todo_lane = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store
            .create_task(todo_lane.id.clone(), "Chain".into(), false)
            .unwrap();

        // 4-step chain: Low -> Medium -> High -> Urgent -> Low
        // MAX_DEPTH = 3 allows depths 0, 1, 2 (3 executions) and blocks depth 3.
        let rules = vec![
            ("r1", Priority::Low, Priority::Medium),
            ("r2", Priority::Medium, Priority::High),
            ("r3", Priority::High, Priority::Urgent),
            ("r4", Priority::Urgent, Priority::Low),
        ]
        .into_iter()
        .map(|(id, from, to)| AutomationRule {
            id: id.into(),
            name: id.into(),
            enabled: true,
            project_id: None,
            trigger: AutomationTrigger::PriorityOrLabelChanged {
                priority: Some(from),
                label_id: None,
            },
            action: AutomationAction::SetPriority { priority: to },
            last_run_at: None,
            run_count: 0,
        })
        .collect();

        save_automations(
            &auto_path,
            &AutomationStoreData {
                rules,
                logs: Vec::new(),
            },
        )
        .unwrap();

        let is_syncing = AtomicBool::new(false);
        let executed = evaluate_event(
            &store,
            &auto_path,
            &is_syncing,
            AutomationEvent::PriorityChanged {
                task,
                new_priority: Priority::Low,
            },
            None,
        )
        .unwrap();

        assert_eq!(executed.len(), MAX_DEPTH as usize);
        let reloaded = load_automations(&auto_path).unwrap();
        assert!(
            reloaded.logs.iter().any(|l| l.status == "skipped_depth"),
            "expected max depth log entry, got {:?}",
            reloaded.logs
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_guard_suppresses_all_automations_while_syncing() {
        let (dir, store, auto_path) = temp_env();
        let proj = store.create_project("SyncGuard".into()).unwrap();
        let lanes = store.lanes(proj.id.clone()).unwrap();
        let todo_lane = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store
            .create_task(todo_lane.id.clone(), "Synced task".into(), false)
            .unwrap();

        save_automations(
            &auto_path,
            &AutomationStoreData {
                rules: vec![AutomationRule {
                    id: "r-sync".into(),
                    name: "Stop Timer".into(),
                    enabled: true,
                    project_id: None,
                    trigger: AutomationTrigger::TaskMovedToLane {
                        lane_id: None,
                        status: Some(TaskStatus::Done),
                    },
                    action: AutomationAction::StopActiveTimer,
                    last_run_at: None,
                    run_count: 0,
                }],
                logs: Vec::new(),
            },
        )
        .unwrap();

        let timer = store.start_timer(task.id.clone(), "work".into()).unwrap();
        assert!(timer.ended_at.is_none());

        let is_syncing = AtomicBool::new(true);
        let executed = evaluate_event(
            &store,
            &auto_path,
            &is_syncing,
            AutomationEvent::TaskMovedToLane {
                task: TaskItem {
                    status: TaskStatus::Done,
                    ..task.clone()
                },
            },
            None,
        )
        .unwrap();

        assert!(executed.is_empty());
        let entries = store.time_entries(task.id).unwrap();
        assert!(entries[0].ended_at.is_none(), "timer must remain running when is_syncing=true");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn done_trigger_stops_active_timer_and_all_subtasks_done_moves_parent() {
        let (dir, store, auto_path) = temp_env();
        let proj = store.create_project("Flow".into()).unwrap();
        let lanes = store.lanes(proj.id.clone()).unwrap();
        let todo_lane = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let parent = store
            .create_task(todo_lane.id.clone(), "Parent".into(), false)
            .unwrap();
        let sub = store
            .create_task_with_parent(
                todo_lane.id.clone(),
                "Sub 1".into(),
                false,
                Some(parent.id.clone()),
            )
            .unwrap();

        store.start_timer(parent.id.clone(), "focus".into()).unwrap();

        save_automations(
            &auto_path,
            &AutomationStoreData {
                rules: vec![
                    AutomationRule {
                        id: "r-sub".into(),
                        name: "Subtasks -> Done".into(),
                        enabled: true,
                        project_id: None,
                        trigger: AutomationTrigger::AllSubtasksDone,
                        action: AutomationAction::MoveToLane {
                            target_lane_id: None,
                            target_status: Some(TaskStatus::Done),
                        },
                        last_run_at: None,
                        run_count: 0,
                    },
                    AutomationRule {
                        id: "r-stop".into(),
                        name: "Done -> Stop Timer".into(),
                        enabled: true,
                        project_id: None,
                        trigger: AutomationTrigger::TaskMovedToLane {
                            lane_id: None,
                            status: Some(TaskStatus::Done),
                        },
                        action: AutomationAction::StopActiveTimer,
                        last_run_at: None,
                        run_count: 0,
                    },
                ],
                logs: Vec::new(),
            },
        )
        .unwrap();

        store.set_task_status(sub.id, TaskStatus::Done).unwrap();
        let is_syncing = AtomicBool::new(false);
        let executed = evaluate_event(
            &store,
            &auto_path,
            &is_syncing,
            AutomationEvent::AllSubtasksDone {
                task: parent.clone(),
            },
            None,
        )
        .unwrap();

        assert_eq!(executed.len(), 2);
        let updated_parent = store.task(parent.id.clone()).unwrap().unwrap();
        assert_eq!(updated_parent.status, TaskStatus::Done);
        let entries = store.time_entries(parent.id).unwrap();
        assert!(entries[0].ended_at.is_some());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
