use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;

use chrono::{Local, NaiveDate, Timelike};
use ferro_core::{ProjectStore, TaskStatus};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

use crate::commands::timeblocks::load_time_blocks;
use crate::settings::{AppSettings, NotificationSettings};
use crate::util::{now_millis, read_json_or_default, write_json_atomic};

const INITIAL_DELAY: Duration = Duration::from_secs(8);
const CHECK_INTERVAL: Duration = Duration::from_secs(60);
const MAX_INDIVIDUAL_DUE_NOTICES: usize = 3;
const MAX_INBOX_ITEMS: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ReminderKind {
    DueDate,
    LongTimer,
    TimeBlock,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InboxNotification {
    pub id: String,
    pub kind: String, // "due" | "timer" | "timeblock" | "info"
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub task_id: Option<String>,
    #[serde(default)]
    pub dedup_key: String,
    pub created_at: u64,
    #[serde(default)]
    pub read: bool,
    #[serde(default)]
    pub snoozed_until: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct NotificationsStateFile {
    pub items: Vec<InboxNotification>,
    pub snoozed_until: HashMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReminderNotice {
    pub keys: Vec<(String, ReminderKind, String)>,
    pub title: String,
    pub body: String,
    pub task_id: Option<String>,
    pub kind_tag: String,
}

pub fn load_notifications_state(path: &Path) -> NotificationsStateFile {
    read_json_or_default(path).unwrap_or_default()
}

pub fn save_notifications_state(path: &Path, data: &NotificationsStateFile) -> Result<(), String> {
    write_json_atomic(path, data)
}

pub fn record_inbox_notification(
    path: &Path,
    kind: &str,
    title: &str,
    body: &str,
    task_id: Option<String>,
    dedup_key: String,
) -> Option<InboxNotification> {
    let mut data = load_notifications_state(path);
    if !dedup_key.is_empty() && data.items.iter().any(|x| x.dedup_key == dedup_key) {
        return None;
    }
    let item = InboxNotification {
        id: format!("ntf-{}", Uuid::new_v4().simple()),
        kind: kind.to_string(),
        title: title.to_string(),
        body: body.to_string(),
        task_id,
        dedup_key,
        created_at: now_millis(),
        read: false,
        snoozed_until: None,
    };
    data.items.insert(0, item.clone());
    if data.items.len() > MAX_INBOX_ITEMS {
        data.items.truncate(MAX_INBOX_ITEMS);
    }
    let _ = save_notifications_state(path, &data);
    Some(item)
}

pub fn snooze_notification_in_file(
    path: &Path,
    id: &str,
    minutes: i64,
    now_ms: i64,
) -> Result<Vec<InboxNotification>, String> {
    let mut data = load_notifications_state(path);
    let until = now_ms + minutes.max(1) * 60_000;
    if let Some(item) = data.items.iter_mut().find(|x| x.id == id) {
        item.snoozed_until = Some(until);
        item.read = true;
        if !item.dedup_key.is_empty() {
            data.snoozed_until.insert(item.dedup_key.clone(), until);
        }
    }
    save_notifications_state(path, &data)?;
    Ok(data.items)
}

fn format_elapsed(elapsed_ms: i64, locale: &str) -> String {
    let total_minutes = (elapsed_ms / 60_000).max(0);
    let hours = total_minutes / 60;
    let minutes = total_minutes % 60;
    if locale == "vi" {
        if hours > 0 && minutes > 0 {
            format!("{hours} giờ {minutes} phút")
        } else if hours > 0 {
            format!("{hours} giờ")
        } else {
            format!("{minutes} phút")
        }
    } else if hours > 0 && minutes > 0 {
        format!("{hours}h {minutes}m")
    } else if hours > 0 {
        format!("{hours}h")
    } else {
        format!("{minutes}m")
    }
}

fn lead_hours_to_days(hours: u32) -> i64 {
    match hours {
        0 => 0,
        1..=24 => 1,
        h => (h as i64 + 23) / 24,
    }
}

fn format_task_code(project_keys: &HashMap<String, String>, project_id: &str, number: i64) -> String {
    let key = project_keys
        .get(project_id)
        .map(String::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("TASK");
    format!("{key}-{number}")
}

fn dedup_string(key: &(String, ReminderKind, String)) -> String {
    let kind_str = match key.1 {
        ReminderKind::DueDate => "due",
        ReminderKind::LongTimer => "timer",
        ReminderKind::TimeBlock => "timeblock",
    };
    format!("{kind_str}:{}:{}", key.0, key.2)
}

pub fn evaluate_reminders(
    store: &ProjectStore,
    settings: &NotificationSettings,
    locale: &str,
    today: NaiveDate,
    now_ms: i64,
    sent: &HashSet<(String, ReminderKind, String)>,
) -> Vec<ReminderNotice> {
    evaluate_reminders_full(
        store,
        settings,
        locale,
        today,
        now_ms,
        0,
        None,
        &HashMap::new(),
        false,
        sent,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn evaluate_reminders_full(
    store: &ProjectStore,
    settings: &NotificationSettings,
    locale: &str,
    today: NaiveDate,
    now_ms: i64,
    now_minute: u16,
    timeblocks_path: Option<&Path>,
    snoozed_until: &HashMap<String, i64>,
    focus_dnd_active: bool,
    sent: &HashSet<(String, ReminderKind, String)>,
) -> Vec<ReminderNotice> {
    if !settings.enabled || (settings.dnd_during_focus && focus_dnd_active) {
        return Vec::new();
    }

    let Ok(projects) = store.projects(false) else {
        return Vec::new();
    };

    let mut project_keys = HashMap::with_capacity(projects.len());
    for p in &projects {
        project_keys.insert(p.id.clone(), p.key.clone());
    }

    let date_bucket = today.format("%Y-%m-%d").to_string();
    let lead_days = lead_hours_to_days(settings.due_date_lead_hours);
    let threshold_ms = (settings.timer_threshold_minutes.max(1) as i64) * 60_000;

    let mut due_candidates: Vec<(NaiveDate, (String, ReminderKind, String), String, String, String)> =
        Vec::new();
    let mut timer_notices: Vec<ReminderNotice> = Vec::new();
    let mut timeblock_notices: Vec<ReminderNotice> = Vec::new();

    // 1. Time-Block upcoming alert (default 5 min before block starts)
    if settings.time_block_reminder
        && let Some(tb_path) = timeblocks_path
        && let Ok(tb_file) = load_time_blocks(tb_path)
    {
        let lead = settings.time_block_lead_minutes as i32;
        for block in tb_file.blocks {
            if block.date != date_bucket {
                continue;
            }
            let diff = block.start_minute as i32 - now_minute as i32;
            if diff >= 0 && diff <= lead {
                let key = (
                    block.id.clone(),
                    ReminderKind::TimeBlock,
                    format!("{date_bucket}:{}", block.start_minute),
                );
                let dk = dedup_string(&key);
                if sent.contains(&key) || snoozed_until.get(&dk).is_some_and(|u| *u > now_ms) {
                    continue;
                }
                let task_title = store
                    .task(block.task_id.clone())
                    .ok()
                    .flatten()
                    .map(|t| t.title)
                    .unwrap_or_else(|| "Time-Block".to_string());
                let hh = block.start_minute / 60;
                let mm = block.start_minute % 60;
                let (title, body) = if locale == "vi" {
                    (
                        format!("Sắp đến khung giờ · {hh:02}:{mm:02}"),
                        format!("\"{task_title}\" bắt đầu trong {diff} phút."),
                    )
                } else {
                    (
                        format!("Time-block starting · {hh:02}:{mm:02}"),
                        format!("\"{task_title}\" starts in {diff} min."),
                    )
                };
                timeblock_notices.push(ReminderNotice {
                    keys: vec![key],
                    title,
                    body,
                    task_id: Some(block.task_id),
                    kind_tag: "timeblock".to_string(),
                });
            }
        }
    }

    // 2. Due date & long-running timer checks
    for project in &projects {
        let Ok(tasks) = store.tasks(project.id.clone()) else {
            continue;
        };

        for task in tasks {
            if task.archived_at.is_some() {
                continue;
            }
            let code = format_task_code(&project_keys, &task.project_id, task.number);

            if settings.due_date_reminder
                && task.status != TaskStatus::Done
                && let Some(due_raw) = task.due_date.as_deref()
                && let Some(date_part) = due_raw.trim().get(..10)
                && let Ok(due) = NaiveDate::parse_from_str(date_part, "%Y-%m-%d")
                && (due - today).num_days() <= lead_days
            {
                let key = (task.id.clone(), ReminderKind::DueDate, date_bucket.clone());
                let dk = dedup_string(&key);
                if !sent.contains(&key) && !snoozed_until.get(&dk).is_some_and(|u| *u > now_ms) {
                    let is_overdue = due < today;
                    let is_today = due == today;
                    let (title, body) = if locale == "vi" {
                        let t = if is_overdue {
                            format!("Công việc quá hạn · {code}")
                        } else if is_today {
                            format!("Đến hạn hôm nay · {code}")
                        } else {
                            format!("Sắp đến hạn · {code}")
                        };
                        (t, format!("{} (Hạn: {due_raw})", task.title))
                    } else {
                        let t = if is_overdue {
                            format!("Overdue task · {code}")
                        } else if is_today {
                            format!("Due today · {code}")
                        } else {
                            format!("Upcoming deadline · {code}")
                        };
                        (t, format!("{} (Due: {due_raw})", task.title))
                    };
                    due_candidates.push((due, key, title, body, task.id.clone()));
                }
            }

            if settings.timer_reminder
                && let Ok(entries) = store.time_entries(task.id.clone())
            {
                for entry in entries {
                    if entry.ended_at.is_some() {
                        continue;
                    }
                    let elapsed_ms = now_ms - entry.started_at;
                    if elapsed_ms < threshold_ms {
                        continue;
                    }
                    let bucket = format!("{date_bucket}:{}", entry.id);
                    let key = (task.id.clone(), ReminderKind::LongTimer, bucket);
                    let dk = dedup_string(&key);
                    if sent.contains(&key) || snoozed_until.get(&dk).is_some_and(|u| *u > now_ms) {
                        continue;
                    }
                    let elapsed_text = format_elapsed(elapsed_ms, locale);
                    let (title, body) = if locale == "vi" {
                        (
                            format!("Bộ đếm giờ đang chạy · {code}"),
                            format!(
                                "{} đã chạy {elapsed_text}. Kiểm tra hoặc dừng nếu bạn quên tắt.",
                                task.title
                            ),
                        )
                    } else {
                        (
                            format!("Timer still running · {code}"),
                            format!(
                                "{} has been running for {elapsed_text}. Check or stop it if forgotten.",
                                task.title
                            ),
                        )
                    };
                    timer_notices.push(ReminderNotice {
                        keys: vec![key],
                        title,
                        body,
                        task_id: Some(task.id.clone()),
                        kind_tag: "timer".to_string(),
                    });
                }
            }
        }
    }

    due_candidates.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.2.cmp(&b.2)));

    let mut notices = Vec::new();
    notices.extend(timeblock_notices);
    if due_candidates.len() > MAX_INDIVIDUAL_DUE_NOTICES {
        let overflow_count = due_candidates.len() - MAX_INDIVIDUAL_DUE_NOTICES;
        let mut overflow_keys = Vec::with_capacity(overflow_count);
        for (idx, (_, key, title, body, tid)) in due_candidates.into_iter().enumerate() {
            if idx < MAX_INDIVIDUAL_DUE_NOTICES {
                notices.push(ReminderNotice {
                    keys: vec![key],
                    title,
                    body,
                    task_id: Some(tid),
                    kind_tag: "due".to_string(),
                });
            } else {
                overflow_keys.push(key);
            }
        }
        let (title, body) = if locale == "vi" {
            (
                "Nhắc hạn công việc".to_string(),
                format!("Còn {overflow_count} công việc khác sắp đến hạn hoặc quá hạn."),
            )
        } else {
            (
                "Due date reminders".to_string(),
                format!("Plus {overflow_count} more task(s) due soon or overdue."),
            )
        };
        notices.push(ReminderNotice {
            keys: overflow_keys,
            title,
            body,
            task_id: None,
            kind_tag: "due".to_string(),
        });
    } else {
        for (_, key, title, body, tid) in due_candidates {
            notices.push(ReminderNotice {
                keys: vec![key],
                title,
                body,
                task_id: Some(tid),
                kind_tag: "due".to_string(),
            });
        }
    }

    notices.extend(timer_notices);
    notices
}

pub fn send_notification(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|err| format!("Failed to send desktop notification: {err}"))
}

fn sleep_interruptible(stop_flag: &AtomicBool, total: Duration) -> bool {
    let mut elapsed = Duration::ZERO;
    while elapsed < total {
        if stop_flag.load(Ordering::Relaxed) {
            return false;
        }
        let step = Duration::from_secs(1).min(total - elapsed);
        thread::sleep(step);
        elapsed += step;
    }
    !stop_flag.load(Ordering::Relaxed)
}

#[allow(clippy::too_many_arguments)]
pub fn spawn_notification_scheduler(
    app_handle: AppHandle,
    vault: crate::vault::VaultHandle,
    settings: Arc<RwLock<AppSettings>>,
    background_paused: Arc<AtomicBool>,
    is_importing: Arc<AtomicBool>,
    is_focus_active: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-notification-scheduler".into())
        .spawn(move || {
            if !sleep_interruptible(&stop_flag, INITIAL_DELAY) {
                return;
            }

            let mut sent: HashSet<(String, ReminderKind, String)> = HashSet::new();
            let mut last_day: Option<NaiveDate> = None;
            let mut last_vault_id = String::new();

            loop {
                if background_paused.load(Ordering::Relaxed)
                    || is_importing.load(Ordering::Relaxed)
                {
                    if !sleep_interruptible(&stop_flag, CHECK_INTERVAL) {
                        break;
                    }
                    continue;
                }
                let snap = crate::vault::snapshot_vault(&vault);
                if snap.vault_id != last_vault_id {
                    last_vault_id = snap.vault_id;
                    sent.clear();
                }
                let timeblocks_path = snap.root_dir.join("timeblocks.json");
                let notifications_path = snap.root_dir.join("notifications-state.json");
                let store = snap.store;
                let now_local = Local::now();
                let today = now_local.date_naive();
                let now_ms = now_local.timestamp_millis();
                let now_minute = (now_local.hour() * 60 + now_local.minute()) as u16;

                if last_day != Some(today) {
                    sent.clear();
                    last_day = Some(today);
                }

                let (notif_settings, locale) = match settings.read() {
                    Ok(guard) => (guard.notifications.clone(), guard.locale.clone()),
                    Err(_) => (NotificationSettings::default(), "en".to_string()),
                };

                let state_file = load_notifications_state(&notifications_path);
                let notices = evaluate_reminders_full(
                    &store,
                    &notif_settings,
                    &locale,
                    today,
                    now_ms,
                    now_minute,
                    Some(&timeblocks_path),
                    &state_file.snoozed_until,
                    is_focus_active.load(Ordering::Relaxed),
                    &sent,
                );

                for notice in notices {
                    let dk = notice.keys.first().map(dedup_string).unwrap_or_default();
                    let has_timer = notice.kind_tag == "timer";
                    for key in notice.keys {
                        sent.insert(key);
                    }
                    // Always record in In-App Notification Inbox (fallback for --no-bundle & history).
                    // Skip emitting/toasting when this dedup_key was already persisted (prevents duplicates on restart).
                    let Some(recorded) = record_inbox_notification(
                        &notifications_path,
                        &notice.kind_tag,
                        &notice.title,
                        &notice.body,
                        notice.task_id,
                        dk,
                    ) else {
                        continue;
                    };
                    let _ = app_handle.emit("ferro:notification", &recorded);

                    if crate::companion::is_companion_visible(&app_handle) {
                        let _ = app_handle.emit(
                            "companion:nudge",
                            crate::companion::CompanionNudgeEvent {
                                title: notice.title,
                                body: notice.body,
                                kind: if has_timer { "timer" } else { "overdue" }.to_string(),
                            },
                        );
                    } else {
                        let _ = send_notification(&app_handle, &notice.title, &notice.body);
                    }
                }

                if !sleep_interruptible(&stop_flag, CHECK_INTERVAL) {
                    break;
                }
            }
        });

    stop
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::timeblocks::{TimeBlock, TimeBlocksFile, save_time_blocks};

    fn open_memory_store() -> Arc<ProjectStore> {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        store.set_actor("notif-test");
        store
    }

    fn set_task_due(store: &ProjectStore, task_id: &str, due: Option<&str>) {
        let projects = store.projects(true).unwrap();
        for p in projects {
            for mut task in store.tasks(p.id).unwrap() {
                if task.id == task_id {
                    task.due_date = due.map(ToOwned::to_owned);
                    store.update_task(task).unwrap();
                    return;
                }
            }
        }
        panic!("task not found: {task_id}");
    }

    #[test]
    fn due_date_reminders_respect_lead_window_done_status_and_dedup() {
        let store = open_memory_store();
        let project = store.create_project("Onboarding".into()).unwrap();
        let lanes = store.lanes(project.id.clone()).unwrap();
        let todo_lane = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let done_lane = lanes.iter().find(|l| l.status == TaskStatus::Done).unwrap();

        let t_overdue = store.create_task(todo_lane.id.clone(), "Overdue item".into(), false).unwrap();
        let t_today = store.create_task(todo_lane.id.clone(), "Today item".into(), false).unwrap();
        let t_tomorrow = store.create_task(todo_lane.id.clone(), "Tomorrow item".into(), false).unwrap();
        let t_done = store.create_task(done_lane.id.clone(), "Finished item".into(), false).unwrap();

        set_task_due(&store, &t_overdue.id, Some("2026-12-29"));
        set_task_due(&store, &t_today.id, Some("2026-12-30"));
        set_task_due(&store, &t_tomorrow.id, Some("2026-12-31"));
        set_task_due(&store, &t_done.id, Some("2026-12-30"));

        let today = NaiveDate::from_ymd_opt(2026, 12, 30).unwrap();
        let mut sent = HashSet::new();

        let settings_0h = NotificationSettings {
            enabled: true,
            due_date_reminder: true,
            due_date_lead_hours: 0,
            timer_reminder: false,
            timer_threshold_minutes: 120,
            time_block_reminder: false,
            time_block_lead_minutes: 5,
            dnd_during_focus: true,
        };
        let first = evaluate_reminders(&store, &settings_0h, "en", today, 0, &sent);
        assert_eq!(first.len(), 2);
        assert!(first[0].title.contains("Overdue"));
        assert!(first[1].title.contains("Due today"));

        for n in &first {
            for k in &n.keys {
                sent.insert(k.clone());
            }
        }

        assert!(evaluate_reminders(&store, &settings_0h, "en", today, 0, &sent).is_empty());

        let settings_24h = NotificationSettings {
            due_date_lead_hours: 24,
            ..settings_0h.clone()
        };
        let second = evaluate_reminders(&store, &settings_24h, "vi", today, 0, &sent);
        assert_eq!(second.len(), 1);
        assert!(second[0].title.contains("Sắp đến hạn"));
        assert!(second[0].body.contains("Tomorrow item"));
    }

    #[test]
    fn long_running_timer_reminder_triggers_after_threshold_and_respects_toggles() {
        let store = open_memory_store();
        let project = store.create_project("Alpha".into()).unwrap();
        let lanes = store.lanes(project.id.clone()).unwrap();
        let doing_lane = lanes.iter().find(|l| l.status == TaskStatus::Doing).unwrap();
        let task = store.create_task(doing_lane.id.clone(), "Deep work".into(), false).unwrap();
        let entry = store.start_timer(task.id.clone(), "focus".into()).unwrap();

        let today = NaiveDate::from_ymd_opt(2026, 12, 30).unwrap();
        let mut sent = HashSet::new();
        let settings = NotificationSettings {
            enabled: true,
            due_date_reminder: false,
            due_date_lead_hours: 24,
            timer_reminder: true,
            timer_threshold_minutes: 120,
            time_block_reminder: false,
            time_block_lead_minutes: 5,
            dnd_during_focus: true,
        };

        let before = entry.started_at + 119 * 60_000;
        assert!(evaluate_reminders(&store, &settings, "en", today, before, &sent).is_empty());

        let after = entry.started_at + 125 * 60_000;
        let notices = evaluate_reminders(&store, &settings, "en", today, after, &sent);
        assert_eq!(notices.len(), 1);
        assert!(notices[0].title.contains("Timer still running"));
        assert!(notices[0].body.contains("2h 5m"));

        for k in &notices[0].keys {
            sent.insert(k.clone());
        }
        assert!(evaluate_reminders(&store, &settings, "en", today, after, &sent).is_empty());

        let disabled = NotificationSettings {
            enabled: false,
            ..settings
        };
        assert!(evaluate_reminders(&store, &disabled, "en", today, after, &HashSet::new()).is_empty());
    }

    #[test]
    fn timeblock_5min_reminder_snooze_persistence_and_dnd_suppression() {
        let dir = std::env::temp_dir().join(format!("ferro-tb-notif-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let tb_path = dir.join("timeblocks.json");
        let ntf_path = dir.join("notifications-state.json");

        let store = open_memory_store();
        let project = store.create_project("Focus".into()).unwrap();
        let todo = store.lanes(project.id).unwrap().into_iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store.create_task(todo.id, "Write v1.0.0 notes".into(), false).unwrap();

        save_time_blocks(
            &tb_path,
            &TimeBlocksFile {
                blocks: vec![TimeBlock {
                    id: "tb-1".into(),
                    task_id: task.id.clone(),
                    date: "2026-12-30".into(),
                    start_minute: 600, // 10:00
                    duration_minutes: 60,
                }],
            },
        )
        .unwrap();

        let today = NaiveDate::from_ymd_opt(2026, 12, 30).unwrap();
        let settings = NotificationSettings {
            enabled: true,
            due_date_reminder: false,
            timer_reminder: false,
            time_block_reminder: true,
            time_block_lead_minutes: 5,
            dnd_during_focus: true,
            ..NotificationSettings::default()
        };

        // 09:56 (4 min before 10:00) -> fires
        let hits = evaluate_reminders_full(
            &store,
            &settings,
            "vi",
            today,
            1_000_000,
            596,
            Some(&tb_path),
            &HashMap::new(),
            false,
            &HashSet::new(),
        );
        assert_eq!(hits.len(), 1);
        assert!(hits[0].title.contains("10:00"));

        // Focus DND suppresses it
        let dnd_hits = evaluate_reminders_full(
            &store,
            &settings,
            "vi",
            today,
            1_000_000,
            596,
            Some(&tb_path),
            &HashMap::new(),
            true,
            &HashSet::new(),
        );
        assert!(dnd_hits.is_empty());

        // Snooze persists across reloads
        let dk = dedup_string(&hits[0].keys[0]);
        let item = record_inbox_notification(&ntf_path, "timeblock", &hits[0].title, &hits[0].body, Some(task.id), dk).unwrap();
        snooze_notification_in_file(&ntf_path, &item.id, 15, 1_000_000).unwrap();
        let reloaded = load_notifications_state(&ntf_path);
        let snoozed_hits = evaluate_reminders_full(
            &store,
            &settings,
            "vi",
            today,
            1_000_000 + 60_000,
            597,
            Some(&tb_path),
            &reloaded.snoozed_until,
            false,
            &HashSet::new(),
        );
        assert!(snoozed_hits.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn inbox_notification_deduplicates_persisted_dedup_keys_across_restarts() {
        let dir = std::env::temp_dir().join(format!("ferro-ntf-dedup-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let ntf_path = dir.join("notifications-state.json");

        let first = record_inbox_notification(
            &ntf_path,
            "due",
            "Overdue task · FB-7",
            "Fix crash",
            Some("task-7".into()),
            "due:task-7:2027-01-01".into(),
        );
        assert!(first.is_some());

        // Second call with the same persisted dedup_key (simulating app restart) must be skipped.
        let dup = record_inbox_notification(
            &ntf_path,
            "due",
            "Overdue task · FB-7",
            "Fix crash",
            Some("task-7".into()),
            "due:task-7:2027-01-01".into(),
        );
        assert!(dup.is_none());

        // Different dedup_key records normally.
        let other = record_inbox_notification(
            &ntf_path,
            "due",
            "Overdue task · FB-8",
            "Another task",
            Some("task-8".into()),
            "due:task-8:2027-01-01".into(),
        );
        assert!(other.is_some());

        let loaded = load_notifications_state(&ntf_path);
        assert_eq!(loaded.items.len(), 2);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
