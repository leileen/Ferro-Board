use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use chrono::{Local, NaiveDate, TimeZone};
use ferro_core::ProjectStore;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::commands::map_err;
use crate::state::AppState;
use crate::util::{emit_state_changed, read_json_or_default, write_json_atomic};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TimeBlock {
    pub id: String,
    pub task_id: String,
    pub date: String,
    pub start_minute: u16,
    pub duration_minutes: u16,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TimeBlocksFile {
    pub blocks: Vec<TimeBlock>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DailyPlannedVsActual {
    pub date: String,
    pub planned_minutes: i64,
    pub actual_minutes: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlannedVsActualSummary {
    pub start_date: String,
    pub end_date: String,
    pub planned_minutes: i64,
    pub actual_minutes: i64,
    pub block_count: usize,
    pub by_date: Vec<DailyPlannedVsActual>,
}

fn validate_iso_date(raw: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
        .map_err(|_| format!("Invalid date '{raw}'. Expected YYYY-MM-DD."))
}

pub fn snap_15(value: u16) -> u16 {
    ((value as f64 / 15.0).round() as u16) * 15
}

pub fn normalize_block(mut block: TimeBlock) -> Result<TimeBlock, String> {
    let parsed_date = validate_iso_date(&block.date)?;
    if block.task_id.trim().is_empty() {
        return Err("Time block requires a taskId.".to_string());
    }
    if block.id.trim().is_empty() {
        block.id = Uuid::new_v4().to_string();
    }
    block.date = parsed_date.format("%Y-%m-%d").to_string();
    block.start_minute = snap_15(block.start_minute).min(1425);
    let dur = if block.duration_minutes == 0 {
        60
    } else {
        block.duration_minutes
    };
    block.duration_minutes = snap_15(dur).clamp(15, 720);
    Ok(block)
}

pub fn load_time_blocks(path: &Path) -> Result<TimeBlocksFile, String> {
    read_json_or_default(path)
}

pub fn save_time_blocks(path: &Path, data: &TimeBlocksFile) -> Result<(), String> {
    write_json_atomic(path, data)
}

pub fn upsert_time_block_file(path: &Path, block: TimeBlock) -> Result<TimeBlock, String> {
    let normalized = normalize_block(block)?;
    let mut data = load_time_blocks(path)?;
    if let Some(existing) = data.blocks.iter_mut().find(|b| b.id == normalized.id) {
        *existing = normalized.clone();
    } else {
        data.blocks.push(normalized.clone());
    }
    save_time_blocks(path, &data)?;
    Ok(normalized)
}

pub fn delete_time_block_file(path: &Path, id: &str) -> Result<(), String> {
    let mut data = load_time_blocks(path)?;
    data.blocks.retain(|b| b.id != id);
    save_time_blocks(path, &data)
}

pub fn list_time_blocks_range(
    path: &Path,
    start_date: &str,
    end_date: &str,
) -> Result<Vec<TimeBlock>, String> {
    let start = validate_iso_date(start_date)?.format("%Y-%m-%d").to_string();
    let end = validate_iso_date(end_date)?.format("%Y-%m-%d").to_string();
    let data = load_time_blocks(path)?;
    let mut filtered: Vec<TimeBlock> = data
        .blocks
        .into_iter()
        .filter(|b| b.date >= start && b.date <= end)
        .collect();
    filtered.sort_by(|a, b| a.date.cmp(&b.date).then(a.start_minute.cmp(&b.start_minute)));
    Ok(filtered)
}

pub fn compute_planned_vs_actual(
    store: &ProjectStore,
    path: &Path,
    start_date: &str,
    end_date: &str,
    project_id: Option<&str>,
) -> Result<PlannedVsActualSummary, String> {
    let start = validate_iso_date(start_date)?;
    let end = validate_iso_date(end_date)?;
    let start_s = start.format("%Y-%m-%d").to_string();
    let end_s = end.format("%Y-%m-%d").to_string();

    let allowed_tasks: Option<HashSet<String>> = match project_id.filter(|s| !s.is_empty()) {
        Some(pid) => Some(
            store
                .tasks(pid.to_string())
                .map_err(map_err)?
                .into_iter()
                .map(|t| t.id)
                .collect(),
        ),
        None => None,
    };

    let blocks = list_time_blocks_range(path, &start_s, &end_s)?;
    let mut planned_by_date: BTreeMap<String, i64> = BTreeMap::new();
    let mut actual_seconds_by_date: BTreeMap<String, i64> = BTreeMap::new();
    let mut block_count = 0usize;

    for block in blocks {
        if let Some(ref set) = allowed_tasks
            && !set.contains(&block.task_id)
        {
            continue;
        }
        *planned_by_date.entry(block.date).or_insert(0) += block.duration_minutes as i64;
        block_count += 1;
    }

    let entries = store.all_time_entries().map_err(map_err)?;
    for entry in entries {
        if entry.ended_at.is_none() || entry.seconds <= 0 {
            continue;
        }
        if let Some(ref set) = allowed_tasks
            && !set.contains(&entry.task_id)
        {
            continue;
        }
        if let Some(dt) = Local.timestamp_millis_opt(entry.started_at).single() {
            let date_str = dt.date_naive().format("%Y-%m-%d").to_string();
            if date_str >= start_s && date_str <= end_s {
                *actual_seconds_by_date.entry(date_str).or_insert(0) += entry.seconds;
            }
        }
    }

    let mut all_dates: BTreeMap<String, DailyPlannedVsActual> = BTreeMap::new();
    let mut curr = start;
    while curr <= end {
        let key = curr.format("%Y-%m-%d").to_string();
        let planned = planned_by_date.get(&key).copied().unwrap_or(0);
        let actual_secs = actual_seconds_by_date.get(&key).copied().unwrap_or(0);
        let actual_mins = (actual_secs + 30) / 60;
        all_dates.insert(
            key.clone(),
            DailyPlannedVsActual {
                date: key,
                planned_minutes: planned,
                actual_minutes: actual_mins,
            },
        );
        match curr.succ_opt() {
            Some(next) => curr = next,
            None => break,
        }
    }

    let planned_minutes: i64 = all_dates.values().map(|d| d.planned_minutes).sum();
    let actual_minutes: i64 = all_dates.values().map(|d| d.actual_minutes).sum();

    Ok(PlannedVsActualSummary {
        start_date: start_s,
        end_date: end_s,
        planned_minutes,
        actual_minutes,
        block_count,
        by_date: all_dates.into_values().collect(),
    })
}

#[tauri::command]
pub fn list_time_blocks(
    state: State<'_, AppState>,
    start_date: String,
    end_date: String,
) -> Result<Vec<TimeBlock>, String> {
    list_time_blocks_range(&state.timeblocks_path(), &start_date, &end_date)
}

#[tauri::command]
pub fn upsert_time_block(
    app: AppHandle,
    state: State<'_, AppState>,
    block: TimeBlock,
) -> Result<TimeBlock, String> {
    let saved = upsert_time_block_file(&state.timeblocks_path(), block)?;
    emit_state_changed(&app, &state.store(), "main", "timeblock_updated");
    Ok(saved)
}

#[tauri::command]
pub fn delete_time_block(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    delete_time_block_file(&state.timeblocks_path(), &id)?;
    emit_state_changed(&app, &state.store(), "main", "timeblock_deleted");
    Ok(())
}

#[tauri::command]
pub fn get_planned_vs_actual(
    state: State<'_, AppState>,
    start_date: String,
    end_date: String,
    project_id: Option<String>,
) -> Result<PlannedVsActualSummary, String> {
    compute_planned_vs_actual(
        &state.store(),
        &state.timeblocks_path(),
        &start_date,
        &end_date,
        project_id.as_deref(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::TaskStatus;

    #[test]
    fn time_blocks_snap_to_15m_filter_range_and_delete() {
        let dir = std::env::temp_dir().join(format!("ferro-tb-test-{}", Uuid::new_v4()));
        let path = dir.join("timeblocks.json");

        let saved = upsert_time_block_file(
            &path,
            TimeBlock {
                id: String::new(),
                task_id: "t1".into(),
                date: "2026-12-31".into(),
                start_minute: 547,      // snaps to 540 (09:00)
                duration_minutes: 83,   // snaps to 90 (1h30)
            },
        )
        .unwrap();
        assert_eq!(saved.start_minute, 540);
        assert_eq!(saved.duration_minutes, 90);

        upsert_time_block_file(
            &path,
            TimeBlock {
                id: "b2".into(),
                task_id: "t2".into(),
                date: "2027-01-05".into(),
                start_minute: 600,
                duration_minutes: 60,
            },
        )
        .unwrap();

        let range = list_time_blocks_range(&path, "2026-12-30", "2027-01-01").unwrap();
        assert_eq!(range.len(), 1);
        assert_eq!(range[0].id, saved.id);

        delete_time_block_file(&path, &saved.id).unwrap();
        let after = list_time_blocks_range(&path, "2026-12-30", "2027-01-10").unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, "b2");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn planned_vs_actual_compares_blocks_with_logged_time_entries() {
        let dir = std::env::temp_dir().join(format!("ferro-pva-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("FerroBoard.sqlite");
        let tb_path = dir.join("timeblocks.json");
        let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        store.set_actor("tb-test");

        let proj = store.create_project("TimeProj".into()).unwrap();
        let lanes = store.lanes(proj.id.clone()).unwrap();
        let todo = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store.create_task(todo.id.clone(), "Deep Work".into(), false).unwrap();

        let today_str = Local::now().date_naive().format("%Y-%m-%d").to_string();
        upsert_time_block_file(
            &tb_path,
            TimeBlock {
                id: "b1".into(),
                task_id: task.id.clone(),
                date: today_str.clone(),
                start_minute: 540,
                duration_minutes: 90,
            },
        )
        .unwrap();
        store.log_time(task.id, 3600, "actual focus".into()).unwrap(); // 60 minutes

        let summary =
            compute_planned_vs_actual(&store, &tb_path, &today_str, &today_str, Some(&proj.id))
                .unwrap();
        assert_eq!(summary.planned_minutes, 90);
        assert_eq!(summary.actual_minutes, 60);
        assert_eq!(summary.block_count, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
