use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::state::AppState;
use crate::util::{read_json_or_default, write_json_atomic};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum SavedViewDuePreset {
    #[default]
    All,
    Today,
    Overdue,
    Next7Days,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedViewFilters {
    pub search: String,
    pub priority: String,
    pub label_id: String,
    pub module_id: String,
    pub cycle_id: String,
    pub agent: String,
    pub due_preset: SavedViewDuePreset,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedView {
    pub id: String,
    pub name: String,
    #[serde(default = "default_icon")]
    pub icon: String,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub layout: Option<String>,
    #[serde(default)]
    pub filters: SavedViewFilters,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

fn default_icon() -> String {
    "bookmark".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedViewsFile {
    pub views: Vec<SavedView>,
}

pub fn load_saved_views(path: &Path) -> Result<Vec<SavedView>, String> {
    let data: SavedViewsFile = read_json_or_default(path)?;
    Ok(data.views)
}

pub fn upsert_saved_view_file(path: &Path, mut view: SavedView) -> Result<SavedView, String> {
    let name = view.name.trim().to_string();
    if name.is_empty() {
        return Err("Saved view name cannot be empty.".to_string());
    }
    let now = Utc::now().timestamp_millis();
    view.name = name;
    if view.icon.trim().is_empty() {
        view.icon = default_icon();
    }
    if view.id.trim().is_empty() {
        view.id = Uuid::new_v4().to_string();
    }
    view.updated_at = now;

    let mut data: SavedViewsFile = read_json_or_default(path)?;
    if let Some(existing) = data.views.iter_mut().find(|v| v.id == view.id) {
        view.created_at = if existing.created_at > 0 {
            existing.created_at
        } else {
            now
        };
        *existing = view.clone();
    } else {
        view.created_at = now;
        data.views.push(view.clone());
    }

    write_json_atomic(path, &data)?;
    Ok(view)
}

pub fn delete_saved_view_file(path: &Path, id: &str) -> Result<(), String> {
    let mut data: SavedViewsFile = read_json_or_default(path)?;
    data.views.retain(|v| v.id != id);
    write_json_atomic(path, &data)
}

#[tauri::command]
pub fn list_saved_views(state: State<'_, AppState>) -> Result<Vec<SavedView>, String> {
    load_saved_views(&state.saved_views_path())
}

#[tauri::command]
pub fn upsert_saved_view(
    state: State<'_, AppState>,
    view: SavedView,
) -> Result<SavedView, String> {
    upsert_saved_view_file(&state.saved_views_path(), view)
}

#[tauri::command]
pub fn delete_saved_view(state: State<'_, AppState>, id: String) -> Result<(), String> {
    delete_saved_view_file(&state.saved_views_path(), &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_views_crud_and_relative_presets_persist_atomically() {
        let dir = std::env::temp_dir().join(format!("ferro-saved-views-{}", Uuid::new_v4()));
        let path = dir.join("saved-views.json");

        assert!(load_saved_views(&path).unwrap().is_empty());

        let created = upsert_saved_view_file(
            &path,
            SavedView {
                id: String::new(),
                name: "Today Urgent".into(),
                icon: "flame".into(),
                project_id: Some("p1".into()),
                layout: Some("kanban".into()),
                filters: SavedViewFilters {
                    search: String::new(),
                    priority: "urgent".into(),
                    label_id: "lbl-1".into(),
                    module_id: String::new(),
                    cycle_id: String::new(),
                    agent: "all".into(),
                    due_preset: SavedViewDuePreset::Today,
                },
                created_at: 0,
                updated_at: 0,
            },
        )
        .unwrap();

        assert!(!created.id.is_empty());
        assert_eq!(created.filters.due_preset, SavedViewDuePreset::Today);

        let updated = upsert_saved_view_file(
            &path,
            SavedView {
                name: "Overdue Focus".into(),
                filters: SavedViewFilters {
                    due_preset: SavedViewDuePreset::Overdue,
                    ..created.filters.clone()
                },
                ..created.clone()
            },
        )
        .unwrap();

        assert_eq!(updated.id, created.id);
        assert_eq!(updated.created_at, created.created_at);
        let listed = load_saved_views(&path).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "Overdue Focus");
        assert_eq!(listed[0].filters.due_preset, SavedViewDuePreset::Overdue);

        delete_saved_view_file(&path, &created.id).unwrap();
        assert!(load_saved_views(&path).unwrap().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn saved_views_rejects_empty_name() {
        let dir = std::env::temp_dir().join(format!("ferro-saved-views-err-{}", Uuid::new_v4()));
        let path = dir.join("saved-views.json");
        let err = upsert_saved_view_file(
            &path,
            SavedView {
                id: String::new(),
                name: "   ".into(),
                icon: "bookmark".into(),
                project_id: None,
                layout: None,
                filters: SavedViewFilters::default(),
                created_at: 0,
                updated_at: 0,
            },
        )
        .unwrap_err();
        assert!(err.contains("empty"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
