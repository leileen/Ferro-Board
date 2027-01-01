use std::collections::HashMap;

use chrono::{DateTime, Duration, FixedOffset, Local, NaiveDate, Utc};
use ferro_core::{ProjectStore, TaskStatus};
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

/// Converts a UTC epoch-millisecond timestamp into the user's local calendar date
/// using the supplied `utc_offset_minutes` (positive east of UTC, e.g. `+420` for UTC+7).
pub fn local_date_from_utc_millis(ms: i64, utc_offset_minutes: i32) -> Option<NaiveDate> {
    let clamped_offset_secs = utc_offset_minutes.clamp(-14 * 60, 14 * 60) * 60;
    let offset = FixedOffset::east_opt(clamped_offset_secs)?;
    let utc_dt = DateTime::<Utc>::from_timestamp_millis(ms)?;
    Some(utc_dt.with_timezone(&offset).date_naive())
}

fn resolve_offset(utc_offset_minutes: Option<i32>) -> i32 {
    utc_offset_minutes.unwrap_or_else(|| Local::now().offset().local_minus_utc() / 60)
}

fn local_today(utc_offset_minutes: i32) -> NaiveDate {
    local_date_from_utc_millis(Utc::now().timestamp_millis(), utc_offset_minutes)
        .unwrap_or_else(|| Local::now().date_naive())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BurndownPoint {
    pub date: String,
    pub ideal_remaining: f64,
    pub actual_remaining: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CycleBurndownReport {
    pub cycle_id: String,
    pub cycle_name: String,
    pub start_date: String,
    pub end_date: String,
    pub total_tasks: u32,
    pub completed_tasks: u32,
    pub completion_rate: f64,
    pub points: Vec<BurndownPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTimeSlice {
    pub project_id: String,
    pub project_name: String,
    pub project_key: String,
    pub color: String,
    pub seconds: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTimeSlice {
    pub label_id: String,
    pub label_name: String,
    pub color: String,
    pub seconds: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeAnalyticsReport {
    pub range_days: u32,
    pub total_seconds: i64,
    pub pomodoro_sessions: u32,
    pub completed_this_week: u32,
    pub by_project: Vec<ProjectTimeSlice>,
    pub by_label: Vec<LabelTimeSlice>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatmapDay {
    pub date: String,
    pub tasks_completed: u32,
    pub minutes_logged: u32,
    pub level: u8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityHeatmapReport {
    pub days: Vec<HeatmapDay>,
    pub current_streak: u32,
    pub longest_streak: u32,
    pub total_completed: u32,
    pub total_minutes: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsBundle {
    pub time_report: TimeAnalyticsReport,
    pub heatmap: ActivityHeatmapReport,
    pub burndown: Option<CycleBurndownReport>,
}

pub fn build_cycle_burndown(
    store: &ProjectStore,
    cycle_id: &str,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> Result<CycleBurndownReport, String> {
    let projects = store.projects(true).map_err(map_err)?;
    let mut found_cycle = None;
    for proj in &projects {
        if let Ok(cycles) = store.cycles(proj.id.clone())
            && let Some(c) = cycles.into_iter().find(|c| c.id == cycle_id)
        {
            found_cycle = Some(c);
            break;
        }
    }
    let cycle = found_cycle.ok_or_else(|| "Cycle not found.".to_string())?;
    let start = NaiveDate::parse_from_str(&cycle.start_date, "%Y-%m-%d")
        .map_err(|e| format!("Invalid cycle start_date: {e}"))?;
    let end = NaiveDate::parse_from_str(&cycle.end_date, "%Y-%m-%d")
        .map_err(|e| format!("Invalid cycle end_date: {e}"))?;
    if end < start {
        return Err("Cycle end_date is before start_date.".to_string());
    }

    let tasks: Vec<_> = store
        .tasks(cycle.project_id.clone())
        .map_err(map_err)?
        .into_iter()
        .filter(|t| t.archived_at.is_none() && t.cycle_id.as_deref() == Some(cycle_id))
        .collect();

    let total_tasks = tasks.len() as u32;
    let completed_tasks = tasks.iter().filter(|t| t.status == TaskStatus::Done).count() as u32;
    let completion_rate = if total_tasks == 0 {
        0.0
    } else {
        ((completed_tasks as f64 / total_tasks as f64) * 1000.0).round() / 10.0
    };

    let completion_dates: Vec<NaiveDate> = tasks
        .iter()
        .filter(|t| t.status == TaskStatus::Done)
        .filter_map(|t| {
            t.completed_at
                .and_then(|ms| local_date_from_utc_millis(ms, utc_offset_minutes))
                .or(Some(start))
        })
        .collect();

    let span_days = (end - start).num_days().max(0);
    let mut points = Vec::with_capacity((span_days + 1) as usize);

    for offset in 0..=span_days {
        let day = start + Duration::days(offset);
        let ideal = if span_days == 0 {
            0.0
        } else {
            let ratio = 1.0 - (offset as f64 / span_days as f64);
            ((total_tasks as f64 * ratio) * 100.0).round() / 100.0
        };
        let actual_remaining = if day <= today {
            let done_by_day = completion_dates.iter().filter(|&&d| d <= day).count() as u32;
            Some(total_tasks.saturating_sub(done_by_day))
        } else {
            None
        };
        points.push(BurndownPoint {
            date: day.format("%Y-%m-%d").to_string(),
            ideal_remaining: ideal.max(0.0),
            actual_remaining,
        });
    }

    Ok(CycleBurndownReport {
        cycle_id: cycle.id,
        cycle_name: cycle.name,
        start_date: cycle.start_date,
        end_date: cycle.end_date,
        total_tasks,
        completed_tasks,
        completion_rate,
        points,
    })
}

pub fn build_time_analytics(
    store: &ProjectStore,
    project_id: Option<&str>,
    range_days: u32,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> Result<TimeAnalyticsReport, String> {
    let tasks = store.all_tasks().map_err(map_err)?;
    let entries = store.all_time_entries().map_err(map_err)?;
    build_time_analytics_from_snapshot(
        store,
        &tasks,
        &entries,
        project_id,
        range_days,
        utc_offset_minutes,
        today,
    )
}

fn build_time_analytics_from_snapshot(
    store: &ProjectStore,
    tasks: &[ferro_core::TaskItem],
    entries: &[ferro_core::TimeEntry],
    project_id: Option<&str>,
    range_days: u32,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> Result<TimeAnalyticsReport, String> {
    let clamped_range = match range_days {
        7 | 30 | 90 => range_days,
        _ => 30,
    };
    let start_day = today - Duration::days((clamped_range - 1) as i64);
    let week_start = today - Duration::days(6);

    let projects = store.projects(true).map_err(map_err)?;
    let proj_map: HashMap<String, _> = projects
        .into_iter()
        .map(|p| (p.id.clone(), p))
        .collect();

    let task_map: HashMap<&str, &ferro_core::TaskItem> = tasks
        .iter()
        .map(|t| (t.id.as_str(), t))
        .collect();

    let mut label_meta: HashMap<String, (String, String)> = HashMap::new();
    for pid in proj_map.keys() {
        if let Ok(lbls) = store.labels(pid.clone()) {
            for lbl in lbls {
                label_meta.insert(lbl.id, (lbl.name, lbl.color));
            }
        }
    }

    let completed_this_week = task_map
        .values()
        .filter(|t| {
            t.archived_at.is_none()
                && t.status == TaskStatus::Done
                && project_id.is_none_or(|pid| t.project_id == pid)
        })
        .filter(|t| {
            t.completed_at
                .and_then(|ms| local_date_from_utc_millis(ms, utc_offset_minutes))
                .is_some_and(|d| d >= week_start && d <= today)
        })
        .count() as u32;

    let mut total_seconds = 0i64;
    let mut pomodoro_sessions = 0u32;
    let mut by_project_map: HashMap<String, i64> = HashMap::new();
    let mut by_label_map: HashMap<String, i64> = HashMap::new();

    for entry in entries {
        if entry.ended_at.is_none() || entry.seconds <= 0 {
            continue;
        }
        let Some(task) = task_map.get(entry.task_id.as_str()) else {
            continue;
        };
        if let Some(pid) = project_id
            && task.project_id != pid
        {
            continue;
        }
        let entry_date = entry
            .ended_at
            .and_then(|ms| local_date_from_utc_millis(ms, utc_offset_minutes));
        if let Some(d) = entry_date
            && (d < start_day || d > today)
        {
            continue;
        }

        total_seconds += entry.seconds;
        if entry.note.to_ascii_lowercase().contains("pomodoro") {
            pomodoro_sessions += 1;
        }
        *by_project_map.entry(task.project_id.clone()).or_insert(0) += entry.seconds;
        for lid in &task.label_ids {
            *by_label_map.entry(lid.clone()).or_insert(0) += entry.seconds;
        }
    }

    let mut by_project: Vec<ProjectTimeSlice> = by_project_map
        .into_iter()
        .filter_map(|(pid, seconds)| {
            let p = proj_map.get(&pid)?;
            Some(ProjectTimeSlice {
                project_id: pid,
                project_name: p.name.clone(),
                project_key: p.key.clone(),
                color: p.theme_colors.first().cloned().unwrap_or_else(|| p.color.clone()),
                seconds,
            })
        })
        .collect();
    by_project.sort_by(|a, b| b.seconds.cmp(&a.seconds));

    let mut by_label: Vec<LabelTimeSlice> = by_label_map
        .into_iter()
        .filter_map(|(lid, seconds)| {
            let (name, color) = label_meta.get(&lid)?;
            Some(LabelTimeSlice {
                label_id: lid,
                label_name: name.clone(),
                color: color.clone(),
                seconds,
            })
        })
        .collect();
    by_label.sort_by(|a, b| b.seconds.cmp(&a.seconds));

    Ok(TimeAnalyticsReport {
        range_days: clamped_range,
        total_seconds,
        pomodoro_sessions,
        completed_this_week,
        by_project,
        by_label,
    })
}

pub fn build_activity_heatmap(
    store: &ProjectStore,
    days: u32,
    project_id: Option<&str>,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> Result<ActivityHeatmapReport, String> {
    let tasks = store.all_tasks().map_err(map_err)?;
    let entries = store.all_time_entries().map_err(map_err)?;
    Ok(build_activity_heatmap_from_snapshot(
        &tasks,
        &entries,
        days,
        project_id,
        utc_offset_minutes,
        today,
    ))
}

fn build_activity_heatmap_from_snapshot(
    tasks: &[ferro_core::TaskItem],
    entries: &[ferro_core::TimeEntry],
    days: u32,
    project_id: Option<&str>,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> ActivityHeatmapReport {
    let span = days.clamp(30, 366);
    let start_day = today - Duration::days((span - 1) as i64);

    let task_project: HashMap<&str, &str> = tasks
        .iter()
        .map(|t| (t.id.as_str(), t.project_id.as_str()))
        .collect();

    let mut completed_per_day: HashMap<NaiveDate, u32> = HashMap::new();
    for task in tasks {
        if task.archived_at.is_some() || task.status != TaskStatus::Done {
            continue;
        }
        if let Some(pid) = project_id
            && task.project_id != pid
        {
            continue;
        }
        if let Some(done_ms) = task.completed_at
            && let Some(local_day) = local_date_from_utc_millis(done_ms, utc_offset_minutes)
            && local_day >= start_day
            && local_day <= today
        {
            *completed_per_day.entry(local_day).or_insert(0) += 1;
        }
    }

    let mut seconds_per_day: HashMap<NaiveDate, i64> = HashMap::new();
    for entry in entries {
        if entry.ended_at.is_none() || entry.seconds <= 0 {
            continue;
        }
        if let Some(pid) = project_id
            && task_project.get(entry.task_id.as_str()).copied() != Some(pid)
        {
            continue;
        }
        if let Some(end_ms) = entry.ended_at
            && let Some(local_day) = local_date_from_utc_millis(end_ms, utc_offset_minutes)
            && local_day >= start_day
            && local_day <= today
        {
            *seconds_per_day.entry(local_day).or_insert(0) += entry.seconds;
        }
    }

    let mut out_days = Vec::with_capacity(span as usize);
    let mut total_completed = 0u32;
    let mut total_minutes = 0u32;
    let mut max_score = 0u32;

    let mut scores = Vec::with_capacity(span as usize);
    for offset in 0..span {
        let day = start_day + Duration::days(offset as i64);
        let done = completed_per_day.get(&day).copied().unwrap_or(0);
        let mins = (seconds_per_day.get(&day).copied().unwrap_or(0) / 60) as u32;
        // Weight completed tasks heavily, plus 1 point per 30 mins of focused work
        let score = done * 2 + (mins / 30);
        max_score = max_score.max(score);
        scores.push((day, done, mins, score));
        total_completed += done;
        total_minutes += mins;
    }

    let mut longest_streak = 0u32;
    let mut running_streak = 0u32;
    for (day, done, mins, score) in scores {
        let level = if score == 0 {
            0
        } else if max_score <= 4 {
            score.min(4) as u8
        } else {
            let ratio = score as f64 / max_score as f64;
            if ratio >= 0.75 {
                4
            } else if ratio >= 0.5 {
                3
            } else if ratio >= 0.25 {
                2
            } else {
                1
            }
        };

        if score > 0 {
            running_streak += 1;
            longest_streak = longest_streak.max(running_streak);
        } else {
            running_streak = 0;
        }

        out_days.push(HeatmapDay {
            date: day.format("%Y-%m-%d").to_string(),
            tasks_completed: done,
            minutes_logged: mins,
            level,
        });
    }

    // Current streak counts backwards from today (allowing today to be 0 if yesterday was active).
    let mut current_streak = 0u32;
    for (idx, item) in out_days.iter().rev().enumerate() {
        if item.level > 0 {
            current_streak += 1;
        } else if idx == 0 {
            continue;
        } else {
            break;
        }
    }

    ActivityHeatmapReport {
        days: out_days,
        current_streak,
        longest_streak,
        total_completed,
        total_minutes,
    }
}

pub fn build_insights_bundle(
    store: &ProjectStore,
    project_id: Option<&str>,
    range_days: u32,
    heatmap_days: u32,
    cycle_id: Option<&str>,
    utc_offset_minutes: i32,
    today: NaiveDate,
) -> Result<InsightsBundle, String> {
    // Load tasks & time entries once for both time analytics and heatmap.
    let tasks = store.all_tasks().map_err(map_err)?;
    let entries = store.all_time_entries().map_err(map_err)?;
    let time_report = build_time_analytics_from_snapshot(
        store,
        &tasks,
        &entries,
        project_id,
        range_days,
        utc_offset_minutes,
        today,
    )?;
    let heatmap = build_activity_heatmap_from_snapshot(
        &tasks,
        &entries,
        heatmap_days,
        project_id,
        utc_offset_minutes,
        today,
    );
    let burndown = match cycle_id.map(str::trim).filter(|s| !s.is_empty()) {
        Some(cid) => build_cycle_burndown(store, cid, utc_offset_minutes, today).ok(),
        None => None,
    };
    Ok(InsightsBundle {
        time_report,
        heatmap,
        burndown,
    })
}

#[tauri::command]
pub fn get_cycle_burndown(
    state: State<'_, AppState>,
    cycle_id: String,
    utc_offset_minutes: Option<i32>,
) -> Result<CycleBurndownReport, String> {
    let offset = resolve_offset(utc_offset_minutes);
    let today = local_today(offset);
    build_cycle_burndown(&state.store(), &cycle_id, offset, today)
}

#[tauri::command]
pub fn get_time_analytics(
    state: State<'_, AppState>,
    project_id: Option<String>,
    range_days: Option<u32>,
    utc_offset_minutes: Option<i32>,
) -> Result<TimeAnalyticsReport, String> {
    let offset = resolve_offset(utc_offset_minutes);
    let today = local_today(offset);
    build_time_analytics(
        &state.store(),
        project_id.as_deref(),
        range_days.unwrap_or(30),
        offset,
        today,
    )
}

#[tauri::command]
pub fn get_activity_heatmap(
    state: State<'_, AppState>,
    days: Option<u32>,
    project_id: Option<String>,
    utc_offset_minutes: Option<i32>,
) -> Result<ActivityHeatmapReport, String> {
    let offset = resolve_offset(utc_offset_minutes);
    let today = local_today(offset);
    build_activity_heatmap(
        &state.store(),
        days.unwrap_or(180),
        project_id.as_deref(),
        offset,
        today,
    )
}

#[tauri::command]
pub fn get_insights_bundle(
    state: State<'_, AppState>,
    project_id: Option<String>,
    range_days: Option<u32>,
    heatmap_days: Option<u32>,
    cycle_id: Option<String>,
    utc_offset_minutes: Option<i32>,
) -> Result<InsightsBundle, String> {
    let offset = resolve_offset(utc_offset_minutes);
    let today = local_today(offset);
    build_insights_bundle(
        &state.store(),
        project_id.as_deref(),
        range_days.unwrap_or(30),
        heatmap_days.unwrap_or(180),
        cycle_id.as_deref(),
        offset,
        today,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_utc_timestamps_to_local_timezone_dates_accurately() {
        // 2026-12-30T18:30:00Z
        let dt = DateTime::parse_from_rfc3339("2026-12-30T18:30:00Z").unwrap();
        let ms = dt.timestamp_millis();

        // At UTC+7 (+420 min) it is already 2026-12-31 01:30
        assert_eq!(
            local_date_from_utc_millis(ms, 420),
            NaiveDate::from_ymd_opt(2026, 12, 31)
        );
        // At UTC-5 (-300 min) it is still 2026-12-30 13:30
        assert_eq!(
            local_date_from_utc_millis(ms, -300),
            NaiveDate::from_ymd_opt(2026, 12, 30)
        );
    }

    #[test]
    fn computes_burndown_heatmap_streaks_and_pomodoro_count() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Metrics".into()).unwrap();
        let lbl = store.create_label(proj.id.clone(), "Backend".into(), "blue".into()).unwrap();
        let cycle = store
            .create_cycle(proj.id.clone(), "Sprint 1".into(), "2026-12-25".into(), "2026-12-31".into())
            .unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        let mut t1 = store.create_task(todo.id.clone(), "API".into(), false).unwrap();
        t1.cycle_id = Some(cycle.id.clone());
        t1 = store.update_task(t1).unwrap();
        store.set_task_labels(t1.id.clone(), vec![lbl.id]).unwrap();

        let mut t2 = store.create_task(todo.id, "UI".into(), false).unwrap();
        t2.cycle_id = Some(cycle.id.clone());
        store.update_task(t2).unwrap();

        store.set_task_status(t1.id.clone(), TaskStatus::Done).unwrap();
        store.log_time(t1.id, 1500, "Pomodoro Focus Session".into()).unwrap();

        let offset = 420; // UTC+7
        let today = local_today(offset);
        let burn = build_cycle_burndown(&store, &cycle.id, offset, today).unwrap();
        assert_eq!(burn.total_tasks, 2);
        assert_eq!(burn.completed_tasks, 1);
        assert_eq!(burn.points.len(), 7);
        assert!((burn.points[0].ideal_remaining - 2.0).abs() < 0.01);
        assert!((burn.points[6].ideal_remaining - 0.0).abs() < 0.01);

        let analytics = build_time_analytics(&store, Some(&proj.id), 30, offset, today).unwrap();
        assert_eq!(analytics.pomodoro_sessions, 1);
        assert_eq!(analytics.total_seconds, 1500);
        assert_eq!(analytics.completed_this_week, 1);
        assert_eq!(analytics.by_project.len(), 1);
        assert_eq!(analytics.by_label.len(), 1);

        let heatmap = build_activity_heatmap(&store, 180, Some(&proj.id), offset, today).unwrap();
        assert_eq!(heatmap.days.len(), 180);
        assert!(heatmap.current_streak >= 1);
        assert_eq!(heatmap.total_completed, 1);

        let bundle = build_insights_bundle(
            &store,
            Some(&proj.id),
            30,
            365,
            Some(&cycle.id),
            offset,
            today,
        )
        .unwrap();
        assert_eq!(bundle.time_report.total_seconds, 1500);
        assert_eq!(bundle.heatmap.days.len(), 365);
        assert_eq!(bundle.burndown.as_ref().unwrap().total_tasks, 2);
    }
}
