use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{Datelike, Duration, Local, NaiveDate, Utc};
use ferro_core::{ProjectStore, TaskStatus};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RecurrenceFrequency {
    Daily,
    Weekly,
    Monthly,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecurrenceRule {
    pub task_id: String,
    pub frequency: RecurrenceFrequency,
    pub interval: u32,
    #[serde(default)]
    pub anchor_day: Option<u32>,
    #[serde(default)]
    pub next_due_date: Option<String>,
    #[serde(default)]
    pub last_generated_for_completion_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpawnRecord {
    pub spawned_from_task_id: String,
    pub spawned_task_id: String,
    pub spawned_at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RecurrenceStoreData {
    pub rules: HashMap<String, RecurrenceRule>,
    pub spawns: Vec<SpawnRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringSpawnResult {
    pub spawned_from_task_id: String,
    pub spawned_task_id: String,
    pub spawned_task_title: String,
    pub next_due_date: String,
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 30,
    }
}

/// Computes the next recurring due date, safely clamping days 29/30/31 across short months & leap years.
pub fn compute_next_due_date(
    base: NaiveDate,
    frequency: RecurrenceFrequency,
    interval: u32,
    anchor_day: Option<u32>,
) -> NaiveDate {
    let step = interval.max(1);
    match frequency {
        RecurrenceFrequency::Daily => base + Duration::days(step as i64),
        RecurrenceFrequency::Weekly => base + Duration::days((step * 7) as i64),
        RecurrenceFrequency::Monthly => {
            let total_months = (base.year() * 12) + (base.month() as i32 - 1) + step as i32;
            let new_year = total_months.div_euclid(12);
            let new_month = (total_months.rem_euclid(12) + 1) as u32;
            let target_day = anchor_day.unwrap_or(base.day()).max(1);
            let clamped_day = target_day.min(days_in_month(new_year, new_month));
            NaiveDate::from_ymd_opt(new_year, new_month, clamped_day).unwrap_or(base)
        }
    }
}

pub fn load_recurrence_data(path: &Path) -> Result<RecurrenceStoreData, String> {
    if !path.exists() {
        return Ok(RecurrenceStoreData::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read recurrence file {}: {e}", path.display()))?;
    let clean = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<RecurrenceStoreData>(clean)
        .map_err(|e| format!("Failed to parse recurrence file {}: {e}", path.display()))
}

pub fn save_recurrence_data(path: &Path, data: &RecurrenceStoreData) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create recurrence directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Failed to serialize recurrence data: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary recurrence file: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|_| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit recurrence file {}: {err}", path.display())
        })?;
    }
    Ok(())
}

/// Idempotent recurring task trigger when a task transitions to `Done`.
/// Checks `spawned_from_task_id` ledger AND `last_generated_for_completion_at` to prevent duplicates.
pub fn handle_task_completed(
    store: &ProjectStore,
    recurrence_path: &Path,
    task_id: &str,
) -> Result<Option<RecurringSpawnResult>, String> {
    let mut data = load_recurrence_data(recurrence_path)?;
    let Some(rule) = data.rules.get(task_id).cloned() else {
        return Ok(None);
    };

    // Duplicate prevention: verify whether we already spawned a live successor from this task id.
    if let Some(existing) = data
        .spawns
        .iter()
        .find(|s| s.spawned_from_task_id == task_id)
        && store
            .task(existing.spawned_task_id.clone())
            .ok()
            .flatten()
            .is_some()
    {
        return Ok(None);
    }

    let Some(task) = store.task(task_id.to_string()).map_err(map_err)? else {
        return Ok(None);
    };

    let completion_at = task.completed_at.unwrap_or_else(|| Utc::now().timestamp_millis());
    if rule.last_generated_for_completion_at == Some(completion_at) {
        return Ok(None);
    }

    let today = Local::now().date_naive();
    let base_date = task
        .due_date
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s.get(..10).unwrap_or(s), "%Y-%m-%d").ok())
        .unwrap_or(today);
    let anchor_day = rule.anchor_day.or(Some(base_date.day()));
    let next_due = compute_next_due_date(base_date, rule.frequency, rule.interval, anchor_day);
    let next_due_str = next_due.format("%Y-%m-%d").to_string();

    let lanes = store.lanes(task.project_id.clone()).map_err(map_err)?;
    let target_lane = lanes
        .iter()
        .find(|l| l.status == TaskStatus::Todo)
        .or_else(|| lanes.iter().find(|l| l.status == TaskStatus::Backlog))
        .or_else(|| lanes.first())
        .ok_or_else(|| "Project has no lanes to spawn recurring task.".to_string())?;

    let mut spawned = store
        .create_task(target_lane.id.clone(), task.title.clone(), false)
        .map_err(map_err)?;
    spawned.notes = task.notes.clone();
    spawned.priority = task.priority;
    spawned.kind = task.kind;
    spawned.module_id = task.module_id.clone();
    spawned.due_date = Some(next_due_str.clone());
    spawned = store.update_task(spawned).map_err(map_err)?;

    if !task.label_ids.is_empty() {
        spawned = store
            .set_task_labels(spawned.id.clone(), task.label_ids.clone())
            .map_err(map_err)?;
    }

    // Clone direct subtasks as fresh open items
    if let Ok(subs) = store.subtasks(task.id.clone()) {
        for sub in subs {
            let _ = store.create_task_with_parent(
                target_lane.id.clone(),
                sub.title,
                false,
                Some(spawned.id.clone()),
            );
        }
    }

    // Move recurrence rule onto the newly spawned task & record spawn lineage
    let mut completed_rule = rule.clone();
    completed_rule.last_generated_for_completion_at = Some(completion_at);
    data.rules.remove(task_id);

    let next_rule = RecurrenceRule {
        task_id: spawned.id.clone(),
        frequency: rule.frequency,
        interval: rule.interval.max(1),
        anchor_day,
        next_due_date: Some(next_due_str.clone()),
        last_generated_for_completion_at: None,
    };
    data.rules.insert(spawned.id.clone(), next_rule);
    data.spawns.push(SpawnRecord {
        spawned_from_task_id: task_id.to_string(),
        spawned_task_id: spawned.id.clone(),
        spawned_at: Utc::now().timestamp_millis(),
    });
    save_recurrence_data(recurrence_path, &data)?;

    Ok(Some(RecurringSpawnResult {
        spawned_from_task_id: task_id.to_string(),
        spawned_task_id: spawned.id,
        spawned_task_title: spawned.title,
        next_due_date: next_due_str,
    }))
}

pub fn undo_recurring_spawn_in_store(
    store: &ProjectStore,
    recurrence_path: &Path,
    spawned_task_id: &str,
) -> Result<(), String> {
    let mut data = load_recurrence_data(recurrence_path)?;
    let Some(pos) = data
        .spawns
        .iter()
        .position(|s| s.spawned_task_id == spawned_task_id)
    else {
        return Err("No recurring spawn record found for this task.".to_string());
    };
    let record = data.spawns.remove(pos);
    let moved_rule = data.rules.remove(spawned_task_id);

    if let Some(rule) = moved_rule {
        data.rules.insert(
            record.spawned_from_task_id.clone(),
            RecurrenceRule {
                task_id: record.spawned_from_task_id,
                frequency: rule.frequency,
                interval: rule.interval,
                anchor_day: rule.anchor_day,
                next_due_date: None,
                last_generated_for_completion_at: None,
            },
        );
    }
    save_recurrence_data(recurrence_path, &data)?;
    let _ = store.delete_task(spawned_task_id.to_string());
    Ok(())
}

#[tauri::command]
pub fn list_recurrence_rules(state: State<'_, AppState>) -> Result<Vec<RecurrenceRule>, String> {
    let data = load_recurrence_data(&state.recurrence_path())?;
    Ok(data.rules.into_values().collect())
}

#[tauri::command]
pub fn get_task_recurrence(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Option<RecurrenceRule>, String> {
    let data = load_recurrence_data(&state.recurrence_path())?;
    Ok(data.rules.get(&task_id).cloned())
}

#[tauri::command]
pub fn set_task_recurrence(
    state: State<'_, AppState>,
    task_id: String,
    frequency: Option<RecurrenceFrequency>,
    interval: Option<u32>,
) -> Result<Option<RecurrenceRule>, String> {
    let path = state.recurrence_path();
    let mut data = load_recurrence_data(&path)?;

    let Some(freq) = frequency else {
        data.rules.remove(&task_id);
        save_recurrence_data(&path, &data)?;
        return Ok(None);
    };

    let task = state
        .store()
        .task(task_id.clone())
        .map_err(map_err)?
        .ok_or_else(|| "Task not found.".to_string())?;
    let step = interval.unwrap_or(1).max(1);
    let base_date = task
        .due_date
        .as_deref()
        .and_then(|s| NaiveDate::parse_from_str(s.get(..10).unwrap_or(s), "%Y-%m-%d").ok())
        .unwrap_or_else(|| Local::now().date_naive());
    let anchor_day = Some(base_date.day());
    let next_due = compute_next_due_date(base_date, freq, step, anchor_day);

    let rule = RecurrenceRule {
        task_id: task_id.clone(),
        frequency: freq,
        interval: step,
        anchor_day,
        next_due_date: Some(next_due.format("%Y-%m-%d").to_string()),
        last_generated_for_completion_at: None,
    };
    data.rules.insert(task_id, rule.clone());
    save_recurrence_data(&path, &data)?;
    Ok(Some(rule))
}

#[tauri::command]
pub fn undo_recurring_spawn(
    state: State<'_, AppState>,
    spawned_task_id: String,
) -> Result<(), String> {
    undo_recurring_spawn_in_store(&state.store(), &state.recurrence_path(), &spawned_task_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ferro-recurrence-test-{name}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn monthly_recurrence_clamps_days_29_30_31_and_preserves_anchor() {
        let d = |y, m, day| NaiveDate::from_ymd_opt(y, m, day).unwrap();

        // Non-leap year: Jan 31 -> Feb 28 -> Mar 31
        let feb = compute_next_due_date(d(2026, 1, 31), RecurrenceFrequency::Monthly, 1, Some(31));
        assert_eq!(feb, d(2026, 2, 28));
        let mar = compute_next_due_date(feb, RecurrenceFrequency::Monthly, 1, Some(31));
        assert_eq!(mar, d(2026, 3, 31));

        // Leap year: Jan 31 -> Feb 29 -> Mar 31
        let leap_feb =
            compute_next_due_date(d(2028, 1, 31), RecurrenceFrequency::Monthly, 1, Some(31));
        assert_eq!(leap_feb, d(2028, 2, 29));
        let leap_mar =
            compute_next_due_date(leap_feb, RecurrenceFrequency::Monthly, 1, Some(31));
        assert_eq!(leap_mar, d(2028, 3, 31));

        // Day 30 -> Feb 28, Mar 31 -> Apr 30, Dec 31 -> Jan 31 next year
        assert_eq!(
            compute_next_due_date(d(2026, 1, 30), RecurrenceFrequency::Monthly, 1, Some(30)),
            d(2026, 2, 28)
        );
        assert_eq!(
            compute_next_due_date(d(2026, 3, 31), RecurrenceFrequency::Monthly, 1, Some(31)),
            d(2026, 4, 30)
        );
        assert_eq!(
            compute_next_due_date(d(2026, 12, 31), RecurrenceFrequency::Monthly, 1, Some(31)),
            d(2027, 1, 31)
        );
        // Weekly
        assert_eq!(
            compute_next_due_date(d(2026, 12, 31), RecurrenceFrequency::Weekly, 1, None),
            d(2027, 1, 7)
        );
    }

    #[test]
    fn done_undo_done_is_idempotent_and_undo_spawn_restores_rule() {
        let dir = temp_dir("idempotent");
        let rec_path = dir.join("recurrence.json");
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Rec".into()).unwrap();
        let todo = store
            .lanes(proj.id)
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        let mut task = store.create_task(todo.id, "Weekly Review".into(), false).unwrap();
        task.due_date = Some("2026-12-31".into());
        task = store.update_task(task).unwrap();
        store
            .create_task_with_parent(task.lane_id.clone(), "Check KPIs".into(), false, Some(task.id.clone()))
            .unwrap();

        // Save weekly rule on task
        let mut data = RecurrenceStoreData::default();
        data.rules.insert(
            task.id.clone(),
            RecurrenceRule {
                task_id: task.id.clone(),
                frequency: RecurrenceFrequency::Weekly,
                interval: 1,
                anchor_day: Some(31),
                next_due_date: Some("2027-01-07".into()),
                last_generated_for_completion_at: None,
            },
        );
        save_recurrence_data(&rec_path, &data).unwrap();

        // First completion spawns 1 successor
        store.set_task_status(task.id.clone(), TaskStatus::Done).unwrap();
        let spawned = handle_task_completed(&store, &rec_path, &task.id)
            .unwrap()
            .expect("should spawn successor");
        assert_eq!(spawned.next_due_date, "2027-01-07");
        assert_eq!(store.subtasks(spawned.spawned_task_id.clone()).unwrap().len(), 1);

        // Toggle back to Todo and mark Done again -> MUST NOT duplicate!
        store.set_task_status(task.id.clone(), TaskStatus::Todo).unwrap();
        store.set_task_status(task.id.clone(), TaskStatus::Done).unwrap();
        let duplicate = handle_task_completed(&store, &rec_path, &task.id).unwrap();
        assert!(duplicate.is_none());

        // Undo spawn deletes successor and puts rule back on source task
        undo_recurring_spawn_in_store(&store, &rec_path, &spawned.spawned_task_id).unwrap();
        assert!(store.task(spawned.spawned_task_id).unwrap().is_none());
        let after_undo = load_recurrence_data(&rec_path).unwrap();
        assert!(after_undo.rules.contains_key(&task.id));
        assert!(after_undo.spawns.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }
}
