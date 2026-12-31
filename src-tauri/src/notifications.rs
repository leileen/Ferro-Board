use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;

use chrono::{Local, NaiveDate};
use ferro_core::{ProjectStore, TaskStatus};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

use crate::settings::{AppSettings, NotificationSettings};

const INITIAL_DELAY: Duration = Duration::from_secs(8);
const CHECK_INTERVAL: Duration = Duration::from_secs(60);
const MAX_INDIVIDUAL_DUE_NOTICES: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ReminderKind {
    DueDate,
    LongTimer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReminderNotice {
    pub keys: Vec<(String, ReminderKind, String)>,
    pub title: String,
    pub body: String,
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

pub fn evaluate_reminders(
    store: &ProjectStore,
    settings: &NotificationSettings,
    locale: &str,
    today: NaiveDate,
    now_ms: i64,
    sent: &HashSet<(String, ReminderKind, String)>,
) -> Vec<ReminderNotice> {
    if !settings.enabled {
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

    let mut due_candidates: Vec<(NaiveDate, (String, ReminderKind, String), String, String)> =
        Vec::new();
    let mut timer_notices: Vec<ReminderNotice> = Vec::new();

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
                && let Ok(due) = NaiveDate::parse_from_str(due_raw.trim(), "%Y-%m-%d")
                && (due - today).num_days() <= lead_days
            {
                let key = (task.id.clone(), ReminderKind::DueDate, date_bucket.clone());
                if !sent.contains(&key) {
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
                    due_candidates.push((due, key, title, body));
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
                    if sent.contains(&key) {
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
                    });
                }
            }
        }
    }

    due_candidates.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.2.cmp(&b.2)));

    let mut notices = Vec::new();
    if due_candidates.len() > MAX_INDIVIDUAL_DUE_NOTICES {
        let overflow_count = due_candidates.len() - MAX_INDIVIDUAL_DUE_NOTICES;
        let mut overflow_keys = Vec::with_capacity(overflow_count);
        for (idx, (_, key, title, body)) in due_candidates.into_iter().enumerate() {
            if idx < MAX_INDIVIDUAL_DUE_NOTICES {
                notices.push(ReminderNotice {
                    keys: vec![key],
                    title,
                    body,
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
        });
    } else {
        for (_, key, title, body) in due_candidates {
            notices.push(ReminderNotice {
                keys: vec![key],
                title,
                body,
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

pub fn spawn_notification_scheduler(
    app_handle: AppHandle,
    store: Arc<ProjectStore>,
    settings: Arc<RwLock<AppSettings>>,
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

            loop {
                let now_local = Local::now();
                let today = now_local.date_naive();
                let now_ms = now_local.timestamp_millis();

                if last_day != Some(today) {
                    sent.clear();
                    last_day = Some(today);
                }

                let (notif_settings, locale) = match settings.read() {
                    Ok(guard) => (guard.notifications.clone(), guard.locale.clone()),
                    Err(_) => (NotificationSettings::default(), "en".to_string()),
                };

                let notices = evaluate_reminders(
                    &store,
                    &notif_settings,
                    &locale,
                    today,
                    now_ms,
                    &sent,
                );

                for notice in notices {
                    let has_timer = notice
                        .keys
                        .iter()
                        .any(|(_, k, _)| *k == ReminderKind::LongTimer);
                    for key in notice.keys {
                        sent.insert(key);
                    }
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

        // Lead 0h -> only overdue and today
        let settings_0h = NotificationSettings {
            enabled: true,
            due_date_reminder: true,
            due_date_lead_hours: 0,
            timer_reminder: false,
            timer_threshold_minutes: 120,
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

        // Re-running same day with same lead -> deduplicated (0 notices)
        assert!(evaluate_reminders(&store, &settings_0h, "en", today, 0, &sent).is_empty());

        // Expanding lead to 24h surfaces tomorrow only (already sent are skipped)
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
        };

        // 119 minutes -> no notice
        let before = entry.started_at + 119 * 60_000;
        assert!(evaluate_reminders(&store, &settings, "en", today, before, &sent).is_empty());

        // 125 minutes -> 1 notice
        let after = entry.started_at + 125 * 60_000;
        let notices = evaluate_reminders(&store, &settings, "en", today, after, &sent);
        assert_eq!(notices.len(), 1);
        assert!(notices[0].title.contains("Timer still running"));
        assert!(notices[0].body.contains("2h 5m"));

        for k in &notices[0].keys {
            sent.insert(k.clone());
        }
        assert!(evaluate_reminders(&store, &settings, "en", today, after, &sent).is_empty());

        // Master toggle off suppresses everything
        let disabled = NotificationSettings {
            enabled: false,
            ..settings
        };
        assert!(evaluate_reminders(&store, &disabled, "en", today, after, &HashSet::new()).is_empty());
    }
}
