use std::collections::{HashMap, HashSet};

use ferro_core::{
    CustomFieldDef, CustomFieldValue, FerroDomainEvent, LinkKind, ProjectStore, TaskItem,
    TaskSchedule,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::map_err;
use crate::gantt_cascade::{CascadePreview, GanttTaskDates, compute_auto_cascade};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GanttEdgeDto {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGanttData {
    pub tasks: Vec<TaskItem>,
    pub schedules: Vec<TaskSchedule>,
    pub blocks_edges: Vec<GanttEdgeDto>,
    pub custom_field_defs: Vec<CustomFieldDef>,
    pub custom_field_values: HashMap<String, Vec<CustomFieldValue>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CascadeApplyItem {
    pub task_id: String,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
}

fn build_gantt_dates(
    store: &ProjectStore,
    project_id: &str,
) -> Result<(Vec<GanttTaskDates>, Vec<(String, String)>), String> {
    let tasks: Vec<TaskItem> = store
        .tasks(project_id.to_string())
        .map_err(map_err)?
        .into_iter()
        .filter(|t| t.archived_at.is_none())
        .collect();
    let schedules = store
        .list_task_schedules_for_project(project_id)
        .map_err(map_err)?;
    let sched_map: HashMap<&str, &TaskSchedule> = schedules
        .iter()
        .map(|s| (s.task_id.as_str(), s))
        .collect();
    let task_ids: HashSet<String> = tasks.iter().map(|t| t.id.clone()).collect();

    let today = chrono::Local::now().date_naive().format("%Y-%m-%d").to_string();
    let gantt_tasks: Vec<GanttTaskDates> = tasks
        .iter()
        .map(|t| {
            let sched = sched_map.get(t.id.as_str());
            let due = t
                .due_date
                .clone()
                .or_else(|| sched.and_then(|s| s.end_date.clone()))
                .unwrap_or_else(|| today.clone());
            let start = sched
                .and_then(|s| s.start_date.clone())
                .unwrap_or_else(|| due.clone());
            GanttTaskDates {
                task_id: t.id.clone(),
                start_date: start,
                due_date: due,
            }
        })
        .collect();

    let edges: Vec<(String, String)> = store
        .item_links(None)
        .map_err(map_err)?
        .into_iter()
        .filter(|l| l.kind == LinkKind::Blocks)
        .filter_map(|l| {
            let target = l.target_item?;
            if task_ids.contains(&l.source_item) && task_ids.contains(&target) {
                Some((l.source_item, target))
            } else {
                None
            }
        })
        .collect();

    Ok((gantt_tasks, edges))
}

#[tauri::command]
pub fn get_project_gantt_data(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<ProjectGanttData, String> {
    let store = state.vault_store();
    let tasks: Vec<TaskItem> = store
        .tasks(project_id.clone())
        .map_err(map_err)?
        .into_iter()
        .filter(|t| t.archived_at.is_none())
        .collect();
    let task_ids: Vec<String> = tasks.iter().map(|t| t.id.clone()).collect();
    let task_id_set: HashSet<&str> = task_ids.iter().map(String::as_str).collect();

    let schedules = store
        .list_task_schedules_for_project(&project_id)
        .map_err(map_err)?;
    let custom_field_defs = store.list_custom_field_defs(&project_id).map_err(map_err)?;
    let custom_field_values = store
        .get_custom_fields_for_tasks(&task_ids)
        .map_err(map_err)?;

    let blocks_edges: Vec<GanttEdgeDto> = store
        .item_links(None)
        .map_err(map_err)?
        .into_iter()
        .filter(|l| l.kind == LinkKind::Blocks)
        .filter_map(|l| {
            let target = l.target_item?;
            if task_id_set.contains(l.source_item.as_str()) && task_id_set.contains(target.as_str())
            {
                Some(GanttEdgeDto {
                    id: l.id,
                    source_id: l.source_item,
                    target_id: target,
                })
            } else {
                None
            }
        })
        .collect();

    Ok(ProjectGanttData {
        tasks,
        schedules,
        blocks_edges,
        custom_field_defs,
        custom_field_values,
    })
}

#[tauri::command]
pub fn list_task_schedules(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<TaskSchedule>, String> {
    let store = state.vault_store();
    store
        .list_task_schedules_for_project(&project_id)
        .map_err(map_err)
}

#[tauri::command]
pub fn upsert_task_schedule(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<TaskSchedule, String> {
    let store = state.vault_store();
    let sched = store
        .upsert_task_schedule(&task_id, start_date.as_deref(), end_date.as_deref())
        .map_err(map_err)?;
    state.event_bus.publish(FerroDomainEvent::TaskUpdated {
        task_id,
        fields: vec!["schedule".to_string()],
    });
    crate::util::emit_state_changed(&app, &store, "main", "schedule_updated");
    Ok(sched)
}

#[tauri::command]
pub fn preview_gantt_cascade(
    state: State<'_, AppState>,
    project_id: String,
    root_task_id: String,
    new_due_date: String,
    skip_weekends: Option<bool>,
) -> Result<CascadePreview, String> {
    let store = state.vault_store();
    let (tasks, edges) = build_gantt_dates(&store, &project_id)?;
    Ok(compute_auto_cascade(
        &root_task_id,
        &new_due_date,
        &tasks,
        &edges,
        skip_weekends.unwrap_or(false),
    ))
}

#[tauri::command]
pub fn apply_gantt_cascade(
    app: AppHandle,
    state: State<'_, AppState>,
    shifts: Vec<CascadeApplyItem>,
) -> Result<(), String> {
    let store = state.vault_store();
    let batch: Vec<(String, Option<String>, Option<String>)> = shifts
        .iter()
        .map(|s| (s.task_id.clone(), s.start_date.clone(), s.due_date.clone()))
        .collect();
    store.apply_schedule_batch(&batch).map_err(map_err)?;
    for s in &shifts {
        state.event_bus.publish(FerroDomainEvent::TaskUpdated {
            task_id: s.task_id.clone(),
            fields: vec!["start_date".to_string(), "due_date".to_string()],
        });
    }
    crate::util::emit_state_changed(&app, &store, "main", "gantt_cascade_applied");
    Ok(())
}
