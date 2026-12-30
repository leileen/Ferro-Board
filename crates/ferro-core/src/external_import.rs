//! Offline import from Jira CSV, Linear CSV, and GitHub issues JSON (`gh issue list --json`).
//! Zero network calls and zero extra dependencies.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CoreError;
use crate::model::{Priority, TaskKind, TaskStatus, validate_date};
use crate::store::ProjectStore;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExternalImportFormat {
    #[default]
    Auto,
    JiraCsv,
    LinearCsv,
    GithubJson,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalImportPreviewRow {
    pub title: String,
    pub status: String,
    pub priority: String,
    pub kind: String,
    pub due_date: Option<String>,
    pub labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalImportPreview {
    pub detected_format: String,
    pub total_items: usize,
    pub skipped_rows: usize,
    pub unique_labels: Vec<String>,
    pub status_counts: HashMap<String, usize>,
    pub preview_rows: Vec<ExternalImportPreviewRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalImportResult {
    pub project_id: String,
    pub project_name: String,
    pub imported_count: usize,
    pub skipped_rows: usize,
    pub created_labels: usize,
    pub detected_format: String,
}

#[derive(Debug, Clone)]
pub struct ImportedItem {
    pub title: String,
    pub notes: String,
    pub status: TaskStatus,
    pub priority: Priority,
    pub kind: TaskKind,
    pub due_date: Option<String>,
    pub labels: Vec<String>,
}

fn status_key(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

fn priority_key(priority: Priority) -> &'static str {
    match priority {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}

fn kind_key(kind: TaskKind) -> &'static str {
    match kind {
        TaskKind::Task => "task",
        TaskKind::Bug => "bug",
        TaskKind::Feature => "feature",
        TaskKind::Improvement => "improvement",
    }
}

fn parse_external_with_stats(
    content: &str,
    format: ExternalImportFormat,
) -> Result<(String, Vec<ImportedItem>, usize), CoreError> {
    let trimmed = content.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(CoreError::invalid("Import file is empty."));
    }

    let (detected_format, items, skipped_rows) = match format {
        ExternalImportFormat::GithubJson => {
            if !trimmed.starts_with('[') {
                return Err(CoreError::invalid("GitHub Issues JSON must be a JSON array starting with '['."));
            }
            let (items, skipped) = parse_github_json_with_stats(trimmed)?;
            ("github-json".to_string(), items, skipped)
        }
        ExternalImportFormat::JiraCsv | ExternalImportFormat::LinearCsv => {
            if trimmed.starts_with('[') {
                return Err(CoreError::invalid("Selected CSV format, but file looks like JSON."));
            }
            let (detected, items, skipped) = parse_csv_export_with_stats(trimmed)?;
            let label = match format {
                ExternalImportFormat::JiraCsv => "jira-csv".to_string(),
                ExternalImportFormat::LinearCsv => "linear-csv".to_string(),
                _ => detected,
            };
            (label, items, skipped)
        }
        ExternalImportFormat::Auto => {
            if trimmed.starts_with('[') {
                let (items, skipped) = parse_github_json_with_stats(trimmed)?;
                ("github-json".to_string(), items, skipped)
            } else {
                parse_csv_export_with_stats(trimmed)?
            }
        }
    };

    if items.is_empty() {
        return Err(CoreError::invalid("No work items found in import file."));
    }

    Ok((detected_format, items, skipped_rows))
}

/// Parses Jira CSV, Linear CSV, or GitHub issues JSON and returns a preview without mutating the DB.
pub fn preview_external_import(
    content: &str,
    format: ExternalImportFormat,
) -> Result<ExternalImportPreview, CoreError> {
    let (detected_format, items, skipped_rows) = parse_external_with_stats(content, format)?;

    let mut status_counts: HashMap<String, usize> = HashMap::new();
    let mut seen_labels: HashSet<String> = HashSet::new();
    let mut unique_labels: Vec<String> = Vec::new();

    for item in &items {
        *status_counts.entry(status_key(item.status).to_string()).or_insert(0) += 1;
        for raw_label in &item.labels {
            let clean = raw_label.trim();
            if clean.is_empty() {
                continue;
            }
            let key = clean.to_lowercase();
            if seen_labels.insert(key) {
                unique_labels.push(clean.to_string());
            }
        }
    }

    let preview_rows = items
        .iter()
        .take(10)
        .map(|item| ExternalImportPreviewRow {
            title: item.title.clone(),
            status: status_key(item.status).to_string(),
            priority: priority_key(item.priority).to_string(),
            kind: kind_key(item.kind).to_string(),
            due_date: item.due_date.as_deref().filter(|d| validate_date(d).is_ok()).map(str::to_string),
            labels: item.labels.clone(),
        })
        .collect();

    Ok(ExternalImportPreview {
        detected_format,
        total_items: items.len(),
        skipped_rows,
        unique_labels,
        status_counts,
        preview_rows,
    })
}

/// Detects Jira CSV, Linear CSV, or GitHub issues JSON (or honors explicit `format`) and imports into `project_id`.
pub fn execute_external_import(
    store: &ProjectStore,
    project_id: &str,
    content: &str,
    format: ExternalImportFormat,
) -> Result<ExternalImportResult, CoreError> {
    let (detected_format, items, skipped_rows) = parse_external_with_stats(content, format)?;

    let project = store
        .projects(true)?
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| CoreError::not_found("Target project not found."))?;
    let lanes = store.lanes(project_id.to_string())?;
    let mut existing_labels: HashMap<String, String> =
        store.labels(project_id.to_string())?.into_iter().map(|label| (label.name.to_lowercase(), label.id)).collect();

    let mut imported_count = 0_usize;
    let mut created_labels = 0_usize;

    for item in items {
        let lane = lanes
            .iter()
            .find(|lane| lane.status == item.status)
            .or_else(|| lanes.iter().find(|lane| lane.status == TaskStatus::Todo))
            .or_else(|| lanes.first())
            .ok_or_else(|| CoreError::not_found("Project has no lanes."))?;
        let mut task = store.create_task(lane.id.clone(), item.title, false)?;
        task.notes = item.notes;
        task.priority = item.priority;
        task.kind = item.kind;
        task.due_date = item.due_date.filter(|d| validate_date(d).is_ok());
        store.update_task(task.clone())?;

        if !item.labels.is_empty() {
            let mut ids = Vec::new();
            for label_name in item.labels {
                let clean = label_name.trim();
                if clean.is_empty() {
                    continue;
                }
                let key = clean.to_lowercase();
                let id = if let Some(existing) = existing_labels.get(&key) {
                    existing.clone()
                } else {
                    let created = store.create_label(project_id.to_string(), clean.to_string(), "blue".to_string())?;
                    existing_labels.insert(key, created.id.clone());
                    created_labels += 1;
                    created.id
                };
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            if !ids.is_empty() {
                store.set_task_labels(task.id, ids)?;
            }
        }
        imported_count += 1;
    }

    Ok(ExternalImportResult {
        project_id: project.id,
        project_name: project.name,
        imported_count,
        skipped_rows,
        created_labels,
        detected_format,
    })
}

/// Detects Jira CSV, Linear CSV, or GitHub issues JSON and imports all items into `project_id`.
pub fn import_external(store: &ProjectStore, project_id: &str, content: &str) -> Result<i64, CoreError> {
    let result = execute_external_import(store, project_id, content, ExternalImportFormat::Auto)?;
    Ok(result.imported_count as i64)
}

fn parse_github_json_with_stats(text: &str) -> Result<(Vec<ImportedItem>, usize), CoreError> {
    let list: Vec<Value> =
        serde_json::from_str(text).map_err(|err| CoreError::invalid(format!("Invalid GitHub JSON export: {err}")))?;
    let mut items = Vec::new();
    let mut skipped = 0_usize;
    for entry in list {
        let Some(title) = entry.get("title").and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()) else {
            skipped += 1;
            continue;
        };
        let notes = entry.get("body").and_then(Value::as_str).unwrap_or("").trim().to_string();
        let state = entry.get("state").and_then(Value::as_str).unwrap_or("OPEN");
        let status = if state.eq_ignore_ascii_case("closed") { TaskStatus::Done } else { TaskStatus::Todo };
        let labels: Vec<String> = entry
            .get("labels")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|label| {
                        label
                            .as_str()
                            .or_else(|| label.get("name").and_then(Value::as_str))
                            .map(|name| name.trim().to_string())
                            .filter(|name| !name.is_empty())
                    })
                    .collect()
            })
            .unwrap_or_default();
        let kind = if labels.iter().any(|l| l.eq_ignore_ascii_case("bug")) {
            TaskKind::Bug
        } else if labels.iter().any(|l| l.eq_ignore_ascii_case("enhancement") || l.eq_ignore_ascii_case("feature")) {
            TaskKind::Feature
        } else {
            TaskKind::Task
        };
        items.push(ImportedItem {
            title: title.to_string(),
            notes,
            status,
            priority: Priority::NoPriority,
            kind,
            due_date: None,
            labels,
        });
    }
    Ok((items, skipped))
}

fn parse_csv_export_with_stats(text: &str) -> Result<(String, Vec<ImportedItem>, usize), CoreError> {
    let rows = parse_csv(text);
    let Some((header, data)) = rows.split_first() else {
        return Err(CoreError::invalid("CSV file has no header row."));
    };
    let cols: Vec<String> = header.iter().map(|h| h.trim().to_lowercase()).collect();
    let title_col = cols
        .iter()
        .position(|h| h == "summary" || h == "title")
        .ok_or_else(|| CoreError::invalid("CSV header must include a 'Summary' (Jira) or 'Title' (Linear) column."))?;
    let is_jira = cols.iter().any(|h| h == "summary" || h == "issue type" || h == "issue key");
    let detected = if is_jira { "jira-csv" } else { "linear-csv" }.to_string();

    let desc_col = cols.iter().position(|h| h == "description" || h == "notes");
    let status_col = cols.iter().position(|h| h == "status" || h == "state");
    let priority_col = cols.iter().position(|h| h == "priority");
    let type_col = cols.iter().position(|h| h == "issue type" || h == "type");
    let due_col = cols.iter().position(|h| h == "due date" || h == "due");
    let label_cols: Vec<usize> =
        cols.iter().enumerate().filter_map(|(i, h)| (h == "labels" || h == "label").then_some(i)).collect();

    let mut items = Vec::new();
    let mut skipped = 0_usize;
    for row in data {
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let title = row.get(title_col).map(|s| s.trim()).unwrap_or("");
        if title.is_empty() {
            skipped += 1;
            continue;
        }
        let notes = desc_col.and_then(|i| row.get(i)).map(|s| s.trim().to_string()).unwrap_or_default();
        let status = status_col.and_then(|i| row.get(i)).map(|s| map_status(s)).unwrap_or(TaskStatus::Todo);
        let priority = priority_col.and_then(|i| row.get(i)).map(|s| map_priority(s)).unwrap_or(Priority::NoPriority);
        let kind = type_col.and_then(|i| row.get(i)).map(|s| map_kind(s)).unwrap_or(TaskKind::Task);
        let due_date = due_col.and_then(|i| row.get(i)).map(|s| s.trim()).and_then(|s| s.get(..10)).map(str::to_string);
        let mut labels = Vec::new();
        for &col in &label_cols {
            if let Some(cell) = row.get(col) {
                for part in cell.split([',', ';']) {
                    let clean = part.trim();
                    if !clean.is_empty() {
                        labels.push(clean.to_string());
                    }
                }
            }
        }
        items.push(ImportedItem { title: title.to_string(), notes, status, priority, kind, due_date, labels });
    }
    Ok((detected, items, skipped))
}

fn map_status(raw: &str) -> TaskStatus {
    match raw.trim().to_lowercase().as_str() {
        "done" | "closed" | "resolved" | "completed" | "canceled" | "cancelled" => TaskStatus::Done,
        "in progress" | "doing" | "in review" | "review" | "started" => TaskStatus::Doing,
        "backlog" | "triage" | "icebox" => TaskStatus::Backlog,
        _ => TaskStatus::Todo,
    }
}

fn map_priority(raw: &str) -> Priority {
    match raw.trim().to_lowercase().as_str() {
        "urgent" | "highest" | "blocker" | "critical" | "p0" => Priority::Urgent,
        "high" | "p1" => Priority::High,
        "medium" | "normal" | "p2" => Priority::Medium,
        "low" | "lowest" | "minor" | "p3" => Priority::Low,
        _ => Priority::NoPriority,
    }
}

fn map_kind(raw: &str) -> TaskKind {
    match raw.trim().to_lowercase().as_str() {
        "bug" | "defect" => TaskKind::Bug,
        "feature" | "story" | "epic" | "new feature" => TaskKind::Feature,
        "improvement" | "enhancement" => TaskKind::Improvement,
        _ => TaskKind::Task,
    }
}

/// RFC-4180 CSV parser supporting quoted fields, escaped quotes, and multiline values.
fn parse_csv(input: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(ch);
            }
        } else {
            match ch {
                '"' if field.is_empty() => in_quotes = true,
                ',' => {
                    row.push(std::mem::take(&mut field));
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut row));
                }
                '\n' => {
                    row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut row));
                }
                other => field.push(other),
            }
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_jira_csv_with_quoted_fields_and_multiple_label_columns() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("Jira".into()).unwrap();
        let csv = "Summary,Description,Status,Priority,Issue Type,Labels,Labels,Due date\n\
                   \"Fix login, retry\",\"Line 1\nLine 2\",In Progress,Highest,Bug,auth,urgent,2026-08-15\n\
                   Add export,CSV support,Done,Low,Story,data,,\n";
        let imported = import_external(&store, &project.id, csv).unwrap();
        assert_eq!(imported, 2);
        let tasks = store.tasks(project.id).unwrap();
        assert_eq!(tasks.len(), 2);
        let login = tasks.iter().find(|t| t.title == "Fix login, retry").unwrap();
        assert_eq!(login.notes, "Line 1\nLine 2");
        assert_eq!(login.status, TaskStatus::Doing);
        assert_eq!(login.priority, Priority::Urgent);
        assert_eq!(login.kind, TaskKind::Bug);
        assert_eq!(login.due_date.as_deref(), Some("2026-08-15"));
        assert_eq!(login.label_ids.len(), 2);
    }

    #[test]
    fn imports_linear_csv() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("Linear".into()).unwrap();
        let csv = "Title,Description,Status,Priority,Labels,Due Date\n\
                   Ship dark mode,Contrast pass,Backlog,High,\"ui, design\",2026-09-01\n";
        let imported = import_external(&store, &project.id, csv).unwrap();
        assert_eq!(imported, 1);
        let tasks = store.tasks(project.id).unwrap();
        assert_eq!(tasks[0].status, TaskStatus::Backlog);
        assert_eq!(tasks[0].priority, Priority::High);
        assert_eq!(tasks[0].label_ids.len(), 2);
    }

    #[test]
    fn imports_github_issues_json() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("GitHub".into()).unwrap();
        let json = r#"[
            {"number":1,"title":"Crash on paste","body":"Steps to repro","state":"OPEN","labels":[{"name":"bug"},{"name":"windows"}]},
            {"number":2,"title":"Add CLI","body":"","state":"CLOSED","labels":[{"name":"enhancement"}]}
        ]"#;
        let imported = import_external(&store, &project.id, json).unwrap();
        assert_eq!(imported, 2);
        let tasks = store.tasks(project.id).unwrap();
        let crash = tasks.iter().find(|t| t.title == "Crash on paste").unwrap();
        assert_eq!(crash.kind, TaskKind::Bug);
        assert_eq!(crash.status, TaskStatus::Todo);
        let cli = tasks.iter().find(|t| t.title == "Add CLI").unwrap();
        assert_eq!(cli.kind, TaskKind::Feature);
        assert_eq!(cli.status, TaskStatus::Done);
    }

    #[test]
    fn skips_non_ascii_and_invalid_due_dates_without_panicking() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("Dates".into()).unwrap();
        let csv = "Title,Due Date\n\
                   Japanese date,2026年08月15日\n\
                   Impossible date,2026-02-30\n\
                   Valid date,2026-08-15T12:00:00Z\n";
        let imported = import_external(&store, &project.id, csv).unwrap();
        assert_eq!(imported, 3);
        let tasks = store.tasks(project.id).unwrap();
        assert_eq!(tasks.iter().find(|t| t.title == "Japanese date").unwrap().due_date, None);
        assert_eq!(tasks.iter().find(|t| t.title == "Impossible date").unwrap().due_date, None);
        assert_eq!(tasks.iter().find(|t| t.title == "Valid date").unwrap().due_date.as_deref(), Some("2026-08-15"));
    }

    #[test]
    fn previews_and_executes_external_import_with_stats() {
        let csv = "Summary,Description,Status,Priority,Issue Type,Labels,Due date\n\
                   First task,Notes A,In Progress,High,Bug,\"auth, api\",2026-12-30\n\
                   ,Should be skipped,To Do,Low,Task,,\n\
                   Second task,Notes B,Done,Medium,Story,api,2026-12-31\n";

        let preview = preview_external_import(csv, ExternalImportFormat::Auto).unwrap();
        assert_eq!(preview.detected_format, "jira-csv");
        assert_eq!(preview.total_items, 2);
        assert_eq!(preview.skipped_rows, 1);
        assert_eq!(preview.unique_labels, vec!["auth", "api"]);
        assert_eq!(preview.status_counts.get("doing"), Some(&1));
        assert_eq!(preview.status_counts.get("done"), Some(&1));
        assert_eq!(preview.preview_rows.len(), 2);
        assert_eq!(preview.preview_rows[0].priority, "high");
        assert_eq!(preview.preview_rows[0].kind, "bug");

        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("Imported".into()).unwrap();
        let result = execute_external_import(&store, &project.id, csv, ExternalImportFormat::JiraCsv).unwrap();
        assert_eq!(result.project_id, project.id);
        assert_eq!(result.project_name, "Imported");
        assert_eq!(result.imported_count, 2);
        assert_eq!(result.skipped_rows, 1);
        assert_eq!(result.created_labels, 2);
        assert_eq!(result.detected_format, "jira-csv");
    }

    #[test]
    fn previews_github_json_and_rejects_mismatched_format() {
        let json = r#"[
            {"title":"Issue one","body":"Body","state":"OPEN","labels":[{"name":"bug"}]},
            {"title":"   ","body":"No title","state":"OPEN"}
        ]"#;
        let preview = preview_external_import(json, ExternalImportFormat::GithubJson).unwrap();
        assert_eq!(preview.detected_format, "github-json");
        assert_eq!(preview.total_items, 1);
        assert_eq!(preview.skipped_rows, 1);
        assert_eq!(preview.preview_rows[0].kind, "bug");

        assert!(preview_external_import(json, ExternalImportFormat::JiraCsv).is_err());
        assert!(preview_external_import("Title\nOnly CSV", ExternalImportFormat::GithubJson).is_err());
    }
}
