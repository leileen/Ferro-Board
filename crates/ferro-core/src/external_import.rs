//! Offline import from Trello JSON, Jira CSV, Linear CSV, Notion/Todoist/Generic CSV, and GitHub issues JSON.
//! Zero network calls, zero extra dependencies, wrapped in a single SQLite transaction.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db;
use crate::error::CoreError;
use crate::model::{Lane, Priority, TaskItem, TaskKind, TaskLabel, TaskStatus, validate_date};
use crate::store::ProjectStore;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExternalImportFormat {
    #[default]
    Auto,
    TrelloJson,
    GenericCsv,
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
    pub lane_count: usize,
    pub subtask_count: usize,
    pub unique_labels: Vec<String>,
    pub status_counts: HashMap<String, usize>,
    pub preview_rows: Vec<ExternalImportPreviewRow>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalImportResult {
    pub project_id: String,
    pub project_name: String,
    pub imported_count: usize,
    pub subtask_count: usize,
    pub created_lanes: usize,
    pub skipped_rows: usize,
    pub created_labels: usize,
    pub detected_format: String,
}

#[derive(Debug, Clone)]
pub struct ImportedSubtask {
    pub title: String,
    pub done: bool,
}

#[derive(Debug, Clone)]
pub struct ImportedItem {
    pub title: String,
    pub notes: String,
    pub status: TaskStatus,
    pub lane_name: Option<String>,
    pub priority: Priority,
    pub kind: TaskKind,
    pub due_date: Option<String>,
    pub labels: Vec<String>,
    pub subtasks: Vec<ImportedSubtask>,
}

struct ParsedExternal {
    detected_format: String,
    lanes: Vec<String>,
    items: Vec<ImportedItem>,
    skipped_rows: usize,
    warnings: Vec<String>,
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
) -> Result<ParsedExternal, CoreError> {
    let trimmed = content.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(CoreError::invalid("Import file is empty."));
    }

    let parsed = match format {
        ExternalImportFormat::TrelloJson => {
            if !trimmed.starts_with('{') {
                return Err(CoreError::invalid("Trello JSON must be a board JSON object starting with '{'."));
            }
            parse_trello_json(trimmed)?
        }
        ExternalImportFormat::GithubJson => {
            if !trimmed.starts_with('[') {
                return Err(CoreError::invalid("GitHub Issues JSON must be a JSON array starting with '['."));
            }
            parse_github_json_with_stats(trimmed)?
        }
        ExternalImportFormat::JiraCsv | ExternalImportFormat::LinearCsv | ExternalImportFormat::GenericCsv => {
            if trimmed.starts_with('[') || trimmed.starts_with('{') {
                return Err(CoreError::invalid("Selected CSV format, but file looks like JSON."));
            }
            let mut res = parse_csv_export_with_stats(trimmed)?;
            res.detected_format = match format {
                ExternalImportFormat::JiraCsv => "jira-csv".to_string(),
                ExternalImportFormat::LinearCsv => "linear-csv".to_string(),
                ExternalImportFormat::GenericCsv => "generic-csv".to_string(),
                _ => res.detected_format,
            };
            res
        }
        ExternalImportFormat::Auto => {
            if trimmed.starts_with('[') {
                parse_github_json_with_stats(trimmed)?
            } else if trimmed.starts_with('{') {
                parse_trello_json(trimmed)?
            } else {
                parse_csv_export_with_stats(trimmed)?
            }
        }
    };

    if parsed.items.is_empty() {
        return Err(CoreError::invalid("No work items found in import file."));
    }

    Ok(parsed)
}

/// Parses Trello JSON, Jira/Linear/Notion/Todoist/Generic CSV, or GitHub issues JSON without mutating DB.
pub fn preview_external_import(
    content: &str,
    format: ExternalImportFormat,
) -> Result<ExternalImportPreview, CoreError> {
    let parsed = parse_external_with_stats(content, format)?;

    let mut status_counts: HashMap<String, usize> = HashMap::new();
    let mut seen_labels: HashSet<String> = HashSet::new();
    let mut unique_labels: Vec<String> = Vec::new();
    let mut subtask_count = 0_usize;

    for item in &parsed.items {
        *status_counts.entry(status_key(item.status).to_string()).or_insert(0) += 1;
        subtask_count += item.subtasks.len();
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

    let preview_rows = parsed
        .items
        .iter()
        .take(10)
        .map(|item| ExternalImportPreviewRow {
            title: item.title.clone(),
            status: status_key(item.status).to_string(),
            priority: priority_key(item.priority).to_string(),
            kind: kind_key(item.kind).to_string(),
            due_date: item.due_date.clone(),
            labels: item.labels.clone(),
        })
        .collect();

    Ok(ExternalImportPreview {
        detected_format: parsed.detected_format,
        total_items: parsed.items.len(),
        skipped_rows: parsed.skipped_rows,
        lane_count: parsed.lanes.len(),
        subtask_count,
        unique_labels,
        status_counts,
        preview_rows,
        warnings: parsed.warnings,
    })
}

/// Imports parsed items into `project_id` inside **one single SQLite transaction** (atomic rollback on failure).
pub fn execute_external_import(
    store: &ProjectStore,
    project_id: &str,
    content: &str,
    format: ExternalImportFormat,
) -> Result<ExternalImportResult, CoreError> {
    let parsed = parse_external_with_stats(content, format)?;
    execute_parsed_in_single_transaction(store, project_id, parsed)
}

fn execute_parsed_in_single_transaction(
    store: &ProjectStore,
    project_id: &str,
    parsed: ParsedExternal,
) -> Result<ExternalImportResult, CoreError> {
    let mut connection = store.connection();
    let tx = db::write(&mut connection)?;

    let project = db::project(&tx, project_id)?;
    let mut lanes = db::lanes(&tx, project_id)?;
    let mut created_lanes = 0_usize;

    // Create missing named lanes (e.g. from Trello lists) inside the transaction.
    for raw_name in &parsed.lanes {
        let clean = raw_name.trim();
        if clean.is_empty() {
            continue;
        }
        if !lanes.iter().any(|l| l.name.eq_ignore_ascii_case(clean)) {
            let inferred_status = map_status(clean);
            let lane_status = if inferred_status == TaskStatus::Backlog {
                TaskStatus::Todo
            } else {
                inferred_status
            };
            let next_order = lanes.iter().map(|l| l.sort_order).max().unwrap_or(0) + 1;
            let lane = Lane {
                id: db::new_id(),
                project_id: project.id.clone(),
                name: clean.to_string(),
                status: lane_status,
                sort_order: next_order,
            };
            db::upsert_lane(&tx, &lane)?;
            lanes.push(lane);
            created_lanes += 1;
        }
    }

    let mut existing_labels: HashMap<String, String> =
        db::labels(&tx, project_id)?.into_iter().map(|label| (label.name.to_lowercase(), label.id)).collect();
    let mut next_label_order = db::next_label_order(&tx, project_id)?;
    let mut next_sort_by_lane: HashMap<String, i64> = HashMap::new();
    for lane in &lanes {
        let max_ord: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order), 0) FROM task WHERE lane_id = ?1 AND archived_at IS NULL",
                [&lane.id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        next_sort_by_lane.insert(lane.id.clone(), max_ord);
    }

    let now = db::now_millis();
    let mut imported_count = 0_usize;
    let mut subtask_count = 0_usize;
    let mut created_labels = 0_usize;

    for item in parsed.items {
        let lane = item
            .lane_name
            .as_deref()
            .and_then(|name| lanes.iter().find(|l| l.name.eq_ignore_ascii_case(name.trim())))
            .or_else(|| lanes.iter().find(|l| l.status == item.status))
            .or_else(|| lanes.iter().find(|l| l.status == TaskStatus::Todo))
            .or_else(|| lanes.first())
            .ok_or_else(|| CoreError::not_found("Project has no lanes."))?;

        let number = db::take_task_number(&tx, &project.id)?;
        let sort_entry = next_sort_by_lane.entry(lane.id.clone()).or_insert(0);
        *sort_entry += 1;
        let sort_order = *sort_entry;

        let task_id = db::new_id();
        let completed_at = if lane.status == TaskStatus::Done { Some(now) } else { None };
        let task = TaskItem {
            id: task_id.clone(),
            project_id: project.id.clone(),
            lane_id: lane.id.clone(),
            number,
            title: item.title,
            notes: item.notes,
            status: lane.status,
            priority: item.priority,
            due_date: item.due_date.filter(|d| validate_date(d).is_ok()),
            sort_order,
            created_at: now,
            completed_at,
            commit_id: None,
            commit_date: None,
            label_ids: Vec::new(),
            kind: item.kind,
            cycle_id: None,
            module_id: None,
            archived_at: None,
            agent: String::new(),
            agent_session: crate::model::AgentSession::Idle,
            agent_claim: String::new(),
            parent_id: None,
        };
        db::insert_task(&tx, &task)?;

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
                    let lbl_id = db::new_id();
                    let label = TaskLabel {
                        id: lbl_id.clone(),
                        project_id: project.id.clone(),
                        name: clean.to_string(),
                        color: "blue".to_string(),
                        sort_order: next_label_order,
                    };
                    next_label_order += 1;
                    db::upsert_label(&tx, &label)?;
                    existing_labels.insert(key, lbl_id.clone());
                    created_labels += 1;
                    lbl_id
                };
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            if !ids.is_empty() {
                db::set_task_labels(&tx, &task_id, &ids)?;
            }
        }

        // Import subtasks (e.g. Trello checklist items) inside the same transaction.
        for sub in item.subtasks {
            let sub_title = sub.title.trim();
            if sub_title.is_empty() {
                continue;
            }
            let sub_lane = if sub.done {
                lanes.iter().find(|l| l.status == TaskStatus::Done).unwrap_or(lane)
            } else {
                lane
            };
            let sub_num = db::take_task_number(&tx, &project.id)?;
            let sub_sort_entry = next_sort_by_lane.entry(sub_lane.id.clone()).or_insert(0);
            *sub_sort_entry += 1;
            let subtask = TaskItem {
                id: db::new_id(),
                project_id: project.id.clone(),
                lane_id: sub_lane.id.clone(),
                number: sub_num,
                title: sub_title.to_string(),
                notes: String::new(),
                status: sub_lane.status,
                priority: Priority::NoPriority,
                due_date: None,
                sort_order: *sub_sort_entry,
                created_at: now,
                completed_at: if sub.done { Some(now) } else { None },
                commit_id: None,
                commit_date: None,
                label_ids: Vec::new(),
                kind: TaskKind::Task,
                cycle_id: None,
                module_id: None,
                archived_at: None,
                agent: String::new(),
                agent_session: crate::model::AgentSession::Idle,
                agent_claim: String::new(),
                parent_id: Some(task_id.clone()),
            };
            db::insert_task(&tx, &subtask)?;
            subtask_count += 1;
        }

        imported_count += 1;
    }

    db::sync_next_number(&tx, &project.id)?;
    tx.commit()?;

    Ok(ExternalImportResult {
        project_id: project.id,
        project_name: project.name,
        imported_count,
        subtask_count,
        created_lanes,
        skipped_rows: parsed.skipped_rows,
        created_labels,
        detected_format: parsed.detected_format,
    })
}

/// Legacy convenience wrapper returning count of imported items.
pub fn import_external(store: &ProjectStore, project_id: &str, content: &str) -> Result<i64, CoreError> {
    let result = execute_external_import(store, project_id, content, ExternalImportFormat::Auto)?;
    Ok(result.imported_count as i64)
}

fn parse_trello_json(text: &str) -> Result<ParsedExternal, CoreError> {
    let root: Value =
        serde_json::from_str(text).map_err(|err| CoreError::invalid(format!("Invalid Trello JSON export: {err}")))?;

    let lists = root.get("lists").and_then(Value::as_array).ok_or_else(|| {
        CoreError::invalid("Trello JSON is missing the 'lists' array.")
    })?;
    let cards = root.get("cards").and_then(Value::as_array).ok_or_else(|| {
        CoreError::invalid("Trello JSON is missing the 'cards' array.")
    })?;

    let mut list_names: HashMap<String, String> = HashMap::new();
    let mut open_lanes: Vec<String> = Vec::new();
    for list in lists {
        if list.get("closed").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        if let (Some(id), Some(name)) = (list.get("id").and_then(Value::as_str), list.get("name").and_then(Value::as_str)) {
            let clean = name.trim().to_string();
            if !clean.is_empty() {
                list_names.insert(id.to_string(), clean.clone());
                open_lanes.push(clean);
            }
        }
    }

    let mut label_names: HashMap<String, String> = HashMap::new();
    if let Some(labels) = root.get("labels").and_then(Value::as_array) {
        for lbl in labels {
            if let Some(id) = lbl.get("id").and_then(Value::as_str) {
                let name = lbl
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .or_else(|| lbl.get("color").and_then(Value::as_str).map(str::trim))
                    .unwrap_or("");
                if !name.is_empty() {
                    label_names.insert(id.to_string(), name.to_string());
                }
            }
        }
    }

    let mut checklists_by_card: HashMap<String, Vec<ImportedSubtask>> = HashMap::new();
    if let Some(checklists) = root.get("checklists").and_then(Value::as_array) {
        for cl in checklists {
            let Some(card_id) = cl.get("idCard").and_then(Value::as_str) else { continue };
            let Some(check_items) = cl.get("checkItems").and_then(Value::as_array) else { continue };
            let bucket = checklists_by_card.entry(card_id.to_string()).or_default();
            for ci in check_items {
                if let Some(title) = ci.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                    let done = ci.get("state").and_then(Value::as_str).is_some_and(|s| s.eq_ignore_ascii_case("complete"));
                    bucket.push(ImportedSubtask { title: title.to_string(), done });
                }
            }
        }
    }

    let mut items = Vec::new();
    let mut skipped = 0_usize;
    let mut warnings = Vec::new();

    for card in cards {
        if card.get("closed").and_then(Value::as_bool).unwrap_or(false) {
            skipped += 1;
            continue;
        }
        let Some(title) = card.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else {
            skipped += 1;
            continue;
        };
        let notes = card.get("desc").and_then(Value::as_str).unwrap_or("").trim().to_string();
        let lane_name = card
            .get("idList")
            .and_then(Value::as_str)
            .and_then(|id| list_names.get(id).cloned());
        let status = lane_name.as_deref().map(map_status).unwrap_or(TaskStatus::Todo);

        let due_date = card.get("due").and_then(Value::as_str).and_then(|raw| {
            let parsed = parse_flexible_date(raw);
            if parsed.is_none() && !raw.trim().is_empty() {
                warnings.push(format!("Invalid due date '{raw}' skipped for card '{title}'"));
            }
            parsed
        });

        let mut labels = Vec::new();
        if let Some(ids) = card.get("idLabels").and_then(Value::as_array) {
            for id_val in ids {
                if let Some(id) = id_val.as_str()
                    && let Some(name) = label_names.get(id)
                {
                    labels.push(name.clone());
                }
            }
        }
        if let Some(inline_labels) = card.get("labels").and_then(Value::as_array) {
            for lbl in inline_labels {
                let name = lbl.get("name").and_then(Value::as_str).map(str::trim).unwrap_or("");
                if !name.is_empty() && !labels.iter().any(|x| x.eq_ignore_ascii_case(name)) {
                    labels.push(name.to_string());
                }
            }
        }

        let subtasks = card
            .get("id")
            .and_then(Value::as_str)
            .and_then(|id| checklists_by_card.remove(id))
            .unwrap_or_default();

        items.push(ImportedItem {
            title: title.to_string(),
            notes,
            status,
            lane_name,
            priority: Priority::NoPriority,
            kind: TaskKind::Task,
            due_date,
            labels,
            subtasks,
        });
    }

    Ok(ParsedExternal {
        detected_format: "trello-json".to_string(),
        lanes: open_lanes,
        items,
        skipped_rows: skipped,
        warnings,
    })
}

fn parse_github_json_with_stats(text: &str) -> Result<ParsedExternal, CoreError> {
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
            lane_name: None,
            priority: Priority::NoPriority,
            kind,
            due_date: None,
            labels,
            subtasks: Vec::new(),
        });
    }
    Ok(ParsedExternal {
        detected_format: "github-json".to_string(),
        lanes: Vec::new(),
        items,
        skipped_rows: skipped,
        warnings: Vec::new(),
    })
}

fn detect_csv_delimiter(text: &str) -> char {
    let mut in_quotes = false;
    let mut commas = 0_usize;
    let mut semis = 0_usize;
    for ch in text.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => commas += 1,
            ';' if !in_quotes => semis += 1,
            '\n' | '\r' if !in_quotes => break,
            _ => {}
        }
    }
    if semis > commas { ';' } else { ',' }
}

fn parse_csv_export_with_stats(text: &str) -> Result<ParsedExternal, CoreError> {
    let clean_text = text.trim_start_matches('\u{feff}');
    let delimiter = detect_csv_delimiter(clean_text);
    let rows = parse_csv(clean_text, delimiter);
    let Some((header, data)) = rows.split_first() else {
        return Err(CoreError::invalid("CSV file has no header row."));
    };
    let cols: Vec<String> = header
        .iter()
        .map(|h| h.trim_start_matches('\u{feff}').trim().to_lowercase())
        .collect();
    let title_col = cols
        .iter()
        .position(|h| matches!(h.as_str(), "summary" | "title" | "name" | "task" | "content"))
        .ok_or_else(|| {
            CoreError::invalid(
                "CSV header must include a 'Summary', 'Title', 'Name', 'Task', or 'Content' column.",
            )
        })?;
    let is_jira = cols.iter().any(|h| h == "summary" || h == "issue type" || h == "issue key");
    let detected = if is_jira {
        "jira-csv"
    } else if cols.iter().any(|h| h == "state" || h == "estimate") {
        "linear-csv"
    } else {
        "generic-csv"
    }
    .to_string();

    let desc_col = cols.iter().position(|h| matches!(h.as_str(), "description" | "notes" | "body"));
    let status_col = cols.iter().position(|h| matches!(h.as_str(), "status" | "state" | "list" | "column" | "section"));
    let priority_col = cols.iter().position(|h| h == "priority");
    let type_col = cols.iter().position(|h| h == "issue type" || h == "type");
    let due_col = cols.iter().position(|h| matches!(h.as_str(), "due date" | "due" | "deadline" | "date"));
    let label_cols: Vec<usize> = cols
        .iter()
        .enumerate()
        .filter_map(|(i, h)| matches!(h.as_str(), "labels" | "label" | "tags" | "tag").then_some(i))
        .collect();

    let mut items = Vec::new();
    let mut skipped = 0_usize;
    let mut warnings = Vec::new();

    for (idx, row) in data.iter().enumerate() {
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let title = row.get(title_col).map(|s| s.trim()).unwrap_or("");
        if title.is_empty() {
            skipped += 1;
            warnings.push(format!("Row {} skipped: empty title", idx + 2));
            continue;
        }
        let notes = desc_col.and_then(|i| row.get(i)).map(|s| s.trim().to_string()).unwrap_or_default();
        let status = status_col.and_then(|i| row.get(i)).map(|s| map_status(s)).unwrap_or(TaskStatus::Todo);
        let priority = priority_col.and_then(|i| row.get(i)).map(|s| map_priority(s)).unwrap_or(Priority::NoPriority);
        let kind = type_col.and_then(|i| row.get(i)).map(|s| map_kind(s)).unwrap_or(TaskKind::Task);
        let due_date = due_col.and_then(|i| row.get(i)).map(|s| s.trim()).and_then(|raw| {
            if raw.is_empty() {
                return None;
            }
            let parsed = parse_flexible_date(raw);
            if parsed.is_none() {
                warnings.push(format!("Row {}: invalid date '{raw}' skipped", idx + 2));
            }
            parsed
        });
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
        items.push(ImportedItem {
            title: title.to_string(),
            notes,
            status,
            lane_name: None,
            priority,
            kind,
            due_date,
            labels,
            subtasks: Vec::new(),
        });
    }
    Ok(ParsedExternal {
        detected_format: detected,
        lanes: Vec::new(),
        items,
        skipped_rows: skipped,
        warnings,
    })
}

/// Parses ISO (`YYYY-MM-DD`, `YYYY-MM-DDTHH:MM...`) and `DD/MM/YYYY` dates safely.
pub fn parse_flexible_date(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(prefix) = trimmed.get(..10)
        && validate_date(prefix).is_ok()
    {
        return Some(prefix.to_string());
    }
    // Check DD/MM/YYYY (or D/M/YYYY)
    let parts: Vec<&str> = trimmed.split('/').collect();
    if parts.len() == 3
        && let (Ok(day), Ok(month), Ok(year)) = (
            parts[0].trim().parse::<u32>(),
            parts[1].trim().parse::<u32>(),
            parts[2].trim().get(..4).unwrap_or(parts[2].trim()).parse::<u32>(),
        )
        && (1900..=2200).contains(&year)
    {
        let candidate = format!("{year:04}-{month:02}-{day:02}");
        if validate_date(&candidate).is_ok() {
            return Some(candidate);
        }
    }
    None
}

fn map_status(raw: &str) -> TaskStatus {
    match raw.trim().to_lowercase().as_str() {
        "done" | "closed" | "resolved" | "completed" | "canceled" | "cancelled" | "hoan thanh" | "hoàn thành" => {
            TaskStatus::Done
        }
        "in progress" | "doing" | "in review" | "review" | "started" | "đang làm" | "dang lam" => {
            TaskStatus::Doing
        }
        "backlog" | "triage" | "icebox" | "ideas" => TaskStatus::Backlog,
        _ => TaskStatus::Todo,
    }
}

fn map_priority(raw: &str) -> Priority {
    match raw.trim().to_lowercase().as_str() {
        "urgent" | "highest" | "blocker" | "critical" | "p0" | "p1" => Priority::Urgent,
        "high" | "p2" => Priority::High,
        "medium" | "normal" | "p3" => Priority::Medium,
        "low" | "lowest" | "minor" | "p4" => Priority::Low,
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

/// RFC-4180 CSV parser supporting custom delimiter (`,` or `;`), quoted fields, escaped quotes, and multiline values.
fn parse_csv(input: &str, delimiter: char) -> Vec<Vec<String>> {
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
                c if c == delimiter => {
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
    fn migration_csv_utf8_bom_semicolon_ddmmyyyy_and_trello_json_single_transaction() {
        // 1. CSV with UTF-8 BOM, semicolon delimiter, and DD/MM/YYYY date
        let bom_csv = "\u{feff}Name;Notes;Status;Priority;Tags;Deadline\n\
                       Thiết kế UI;Chi tiết;Doing;High;ui,ux;31/12/2026\n\
                       ;Empty row skipped;Todo;Low;;bad-date\n\
                       Hoàn tất;Done item;Done;Medium;release;2027-01-05\n";

        let preview = preview_external_import(bom_csv, ExternalImportFormat::Auto).unwrap();
        assert_eq!(preview.detected_format, "generic-csv");
        assert_eq!(preview.total_items, 2);
        assert_eq!(preview.skipped_rows, 1);
        assert_eq!(preview.preview_rows[0].due_date.as_deref(), Some("2026-12-31"));
        assert_eq!(preview.preview_rows[1].due_date.as_deref(), Some("2027-01-05"));

        let store = ProjectStore::open(":memory:".into()).unwrap();
        let project = store.create_project("Migration".into()).unwrap();
        let res = execute_external_import(&store, &project.id, bom_csv, ExternalImportFormat::GenericCsv).unwrap();
        assert_eq!(res.imported_count, 2);
        assert_eq!(res.created_labels, 3);

        // 2. Trello JSON (Lists -> Lanes, Cards -> Tasks, Checklists -> Subtasks, Labels -> Labels)
        let trello = r#"{
            "lists": [
                {"id":"l1","name":"Ideas","closed":false},
                {"id":"l2","name":"In Progress","closed":false},
                {"id":"l3","name":"Archived List","closed":true}
            ],
            "labels": [
                {"id":"lb1","name":"Flagship","color":"purple"}
            ],
            "cards": [
                {"id":"c1","name":"Ship v1.0.0","desc":"Full checklist","idList":"l2","idLabels":["lb1"],"due":"2026-12-30T10:00:00.000Z","closed":false},
                {"id":"c2","name":"Old card","idList":"l3","closed":true}
            ],
            "checklists": [
                {"idCard":"c1","checkItems":[
                    {"name":"Run stress test","state":"complete"},
                    {"name":"Publish release","state":"incomplete"}
                ]}
            ]
        }"#;

        let t_preview = preview_external_import(trello, ExternalImportFormat::Auto).unwrap();
        assert_eq!(t_preview.detected_format, "trello-json");
        assert_eq!(t_preview.lane_count, 2);
        assert_eq!(t_preview.total_items, 1);
        assert_eq!(t_preview.subtask_count, 2);
        assert_eq!(t_preview.skipped_rows, 1);

        let trello_proj = store.create_project("TrelloBoard".into()).unwrap();
        let t_res = execute_external_import(&store, &trello_proj.id, trello, ExternalImportFormat::TrelloJson).unwrap();
        assert_eq!(t_res.imported_count, 1);
        assert_eq!(t_res.subtask_count, 2);
        assert!(t_res.created_lanes >= 1);
        assert_eq!(store.lanes(trello_proj.id.clone()).unwrap().iter().any(|l| l.name == "Ideas"), true);

        // 3. Transaction rollback: invalid target project changes nothing
        let before_count = store.all_tasks().unwrap().len();
        assert!(execute_external_import(&store, "nonexistent-project", trello, ExternalImportFormat::TrelloJson).is_err());
        assert_eq!(store.all_tasks().unwrap().len(), before_count);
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
