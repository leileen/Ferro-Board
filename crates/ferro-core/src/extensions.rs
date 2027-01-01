use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db;
use crate::error::CoreError;

const BATCH_CHUNK_SIZE: usize = 500;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CustomFieldType {
    Number,
    Currency,
    Select,
    MultiSelect,
    DateRange,
    Url,
    Checkbox,
    Progress,
}

impl CustomFieldType {
    pub fn as_str(self) -> &'static str {
        match self {
            CustomFieldType::Number => "number",
            CustomFieldType::Currency => "currency",
            CustomFieldType::Select => "select",
            CustomFieldType::MultiSelect => "multi_select",
            CustomFieldType::DateRange => "date_range",
            CustomFieldType::Url => "url",
            CustomFieldType::Checkbox => "checkbox",
            CustomFieldType::Progress => "progress",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, CoreError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "number" => Ok(CustomFieldType::Number),
            "currency" => Ok(CustomFieldType::Currency),
            "select" => Ok(CustomFieldType::Select),
            "multi_select" => Ok(CustomFieldType::MultiSelect),
            "date_range" => Ok(CustomFieldType::DateRange),
            "url" => Ok(CustomFieldType::Url),
            "checkbox" => Ok(CustomFieldType::Checkbox),
            "progress" => Ok(CustomFieldType::Progress),
            other => Err(CoreError::invalid(format!("Unknown custom field type: {other}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomFieldDef {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub field_type: CustomFieldType,
    pub options_json: String,
    pub position: i64,
    pub show_on_card: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomFieldValue {
    pub task_id: String,
    pub field_id: String,
    pub value_text: Option<String>,
    pub value_num: Option<f64>,
    pub value_json: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TaskSchedule {
    pub task_id: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitLinkConfig {
    pub project_id: String,
    pub repo_path: String,
    pub auto_scan: bool,
    pub branch_prefix: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusTelemetryRecord {
    pub id: String,
    pub session_id: String,
    pub app_name: String,
    pub category: String,
    pub duration_secs: i64,
    pub recorded_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppCategoryUsage {
    pub app_name: String,
    pub category: String,
    pub duration_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FocusTelemetrySummary {
    pub total_secs: i64,
    pub work_secs: i64,
    pub distraction_secs: i64,
    pub neutral_secs: i64,
    pub deep_work_ratio: f64,
    pub top_apps: Vec<AppCategoryUsage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentTelemetryEntry {
    pub id: String,
    pub agent_name: String,
    pub task_id: String,
    pub status: String,
    pub current_step: String,
    pub started_at: i64,
    pub updated_at: i64,
}

/// Normalizes and validates custom field values across all 8 supported property types.
pub struct FieldAdapter;

impl FieldAdapter {
    pub fn normalize(
        field_type: CustomFieldType,
        value_text: Option<String>,
        value_num: Option<f64>,
        value_json: Option<String>,
    ) -> Result<(Option<String>, Option<f64>, Option<String>), CoreError> {
        match field_type {
            CustomFieldType::Number | CustomFieldType::Currency => {
                let num = match value_num {
                    Some(n) if n.is_finite() => Some(n),
                    Some(_) => return Err(CoreError::invalid("Numeric value must be finite.")),
                    None => value_text
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| {
                            s.parse::<f64>()
                                .map_err(|_| CoreError::invalid(format!("Invalid number: {s}")))
                        })
                        .transpose()?,
                };
                Ok((None, num, None))
            }
            CustomFieldType::Progress => {
                let raw = value_num
                    .or_else(|| {
                        value_text
                            .as_deref()
                            .and_then(|s| s.trim().parse::<f64>().ok())
                    })
                    .unwrap_or(0.0);
                if !raw.is_finite() {
                    return Err(CoreError::invalid("Progress value must be finite."));
                }
                Ok((None, Some(raw.clamp(0.0, 100.0)), None))
            }
            CustomFieldType::Checkbox => {
                let checked = match value_num {
                    Some(n) => n >= 0.5,
                    None => value_text
                        .as_deref()
                        .map(|s| matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
                        .unwrap_or(false),
                };
                Ok((None, Some(if checked { 1.0 } else { 0.0 }), None))
            }
            CustomFieldType::Select => {
                let txt = value_text
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                Ok((txt, None, None))
            }
            CustomFieldType::MultiSelect => {
                let raw = value_json
                    .or(value_text)
                    .unwrap_or_else(|| "[]".to_string());
                let parsed: Value = serde_json::from_str(&raw)
                    .map_err(|e| CoreError::invalid(format!("Invalid multi_select JSON: {e}")))?;
                let arr = parsed
                    .as_array()
                    .ok_or_else(|| CoreError::invalid("multi_select value must be a JSON array."))?;
                let mut clean: Vec<String> = Vec::with_capacity(arr.len());
                for item in arr {
                    if let Some(s) = item.as_str() {
                        let t = s.trim();
                        if !t.is_empty() && !clean.iter().any(|c| c == t) {
                            clean.push(t.to_string());
                        }
                    }
                }
                let out = serde_json::to_string(&clean)
                    .map_err(|e| CoreError::invalid(format!("Failed to serialize multi_select: {e}")))?;
                Ok((None, None, Some(out)))
            }
            CustomFieldType::DateRange => {
                let raw = value_json
                    .or(value_text)
                    .unwrap_or_else(|| "{}".to_string());
                let parsed: Value = serde_json::from_str(&raw)
                    .map_err(|e| CoreError::invalid(format!("Invalid date_range JSON: {e}")))?;
                let obj = parsed
                    .as_object()
                    .ok_or_else(|| CoreError::invalid("date_range value must be a JSON object."))?;
                let start = obj
                    .get("start")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let end = obj
                    .get("end")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                if let (Some(s), Some(e)) = (&start, &end)
                    && s > e
                {
                    return Err(CoreError::invalid("date_range start cannot be after end."));
                }
                let out = serde_json::json!({ "start": start, "end": end }).to_string();
                Ok((None, None, Some(out)))
            }
            CustomFieldType::Url => {
                let txt = value_text
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                if let Some(ref u) = txt {
                    let lower = u.to_ascii_lowercase();
                    if !(lower.starts_with("http://")
                        || lower.starts_with("https://")
                        || lower.starts_with("file://"))
                    {
                        return Err(CoreError::invalid("URL must start with http://, https://, or file://."));
                    }
                }
                Ok((txt, None, None))
            }
        }
    }
}

fn cf_def_from_row(row: &Row<'_>) -> rusqlite::Result<CustomFieldDef> {
    let type_str: String = row.get(3)?;
    let field_type = CustomFieldType::parse(&type_str).unwrap_or(CustomFieldType::Select);
    Ok(CustomFieldDef {
        id: row.get(0)?,
        project_id: row.get(1)?,
        name: row.get(2)?,
        field_type,
        options_json: row.get(4)?,
        position: row.get(5)?,
        show_on_card: row.get::<_, i64>(6)? != 0,
        created_at: row.get(7)?,
    })
}

fn cf_val_from_row(row: &Row<'_>) -> rusqlite::Result<CustomFieldValue> {
    Ok(CustomFieldValue {
        task_id: row.get(0)?,
        field_id: row.get(1)?,
        value_text: row.get(2)?,
        value_num: row.get(3)?,
        value_json: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

pub(crate) fn list_custom_field_defs(
    conn: &Connection,
    project_id: &str,
) -> Result<Vec<CustomFieldDef>, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, project_id, name, field_type, options_json, position, show_on_card, created_at
         FROM ferro_custom_field_defs
         WHERE project_id = ?1
         ORDER BY position ASC, created_at ASC, id ASC",
    )?;
    let rows = stmt.query_map([project_id], cf_def_from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn upsert_custom_field_def(
    conn: &Connection,
    def: &CustomFieldDef,
) -> Result<CustomFieldDef, CoreError> {
    let name = def.name.trim();
    if name.is_empty() {
        return Err(CoreError::invalid("Field name cannot be empty."));
    }
    let id = if def.id.trim().is_empty() {
        db::new_id()
    } else {
        def.id.trim().to_string()
    };
    let options_clean = {
        let raw = if def.options_json.trim().is_empty() {
            "[]"
        } else {
            def.options_json.trim()
        };
        let parsed: Value = serde_json::from_str(raw)
            .map_err(|e| CoreError::invalid(format!("Invalid options_json: {e}")))?;
        serde_json::to_string(&parsed)
            .map_err(|e| CoreError::invalid(format!("Invalid options_json: {e}")))?
    };
    let created_at = if def.created_at > 0 {
        def.created_at
    } else {
        db::now_millis()
    };
    conn.execute(
        "INSERT INTO ferro_custom_field_defs
            (id, project_id, name, field_type, options_json, position, show_on_card, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            field_type = excluded.field_type,
            options_json = excluded.options_json,
            position = excluded.position,
            show_on_card = excluded.show_on_card",
        params![
            id,
            def.project_id,
            name,
            def.field_type.as_str(),
            options_clean,
            def.position,
            if def.show_on_card { 1 } else { 0 },
            created_at
        ],
    )?;
    Ok(CustomFieldDef {
        id,
        project_id: def.project_id.clone(),
        name: name.to_string(),
        field_type: def.field_type,
        options_json: options_clean,
        position: def.position,
        show_on_card: def.show_on_card,
        created_at,
    })
}

pub(crate) fn delete_custom_field_def(conn: &Connection, field_id: &str) -> Result<(), CoreError> {
    conn.execute("DELETE FROM ferro_custom_field_defs WHERE id = ?1", [field_id])?;
    Ok(())
}

/// Batch-loads custom field values for a list of task IDs (chunked IN clauses, zero N+1 queries).
pub(crate) fn get_custom_fields_for_tasks(
    conn: &Connection,
    task_ids: &[String],
) -> Result<HashMap<String, Vec<CustomFieldValue>>, CoreError> {
    let mut map: HashMap<String, Vec<CustomFieldValue>> = HashMap::new();
    if task_ids.is_empty() {
        return Ok(map);
    }

    for chunk in task_ids.chunks(BATCH_CHUNK_SIZE) {
        let placeholders = std::iter::repeat("?")
            .take(chunk.len())
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "SELECT task_id, field_id, value_text, value_num, value_json, updated_at
             FROM ferro_custom_field_values
             WHERE task_id IN ({placeholders})
             ORDER BY field_id ASC"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(chunk.iter()), cf_val_from_row)?;
        for row in rows {
            let val = row?;
            map.entry(val.task_id.clone()).or_default().push(val);
        }
    }

    Ok(map)
}

pub(crate) fn set_custom_field_value(
    conn: &Connection,
    task_id: &str,
    field_id: &str,
    value_text: Option<String>,
    value_num: Option<f64>,
    value_json: Option<String>,
) -> Result<CustomFieldValue, CoreError> {
    let field_type_raw: String = conn
        .query_row(
            "SELECT field_type FROM ferro_custom_field_defs WHERE id = ?1",
            [field_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| CoreError::not_found(field_id))?;
    let field_type = CustomFieldType::parse(&field_type_raw)?;
    let (norm_text, norm_num, norm_json) =
        FieldAdapter::normalize(field_type, value_text, value_num, value_json)?;
    let updated_at = db::now_millis();

    conn.execute(
        "INSERT INTO ferro_custom_field_values
            (task_id, field_id, value_text, value_num, value_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(task_id, field_id) DO UPDATE SET
            value_text = excluded.value_text,
            value_num = excluded.value_num,
            value_json = excluded.value_json,
            updated_at = excluded.updated_at",
        params![task_id, field_id, norm_text, norm_num, norm_json, updated_at],
    )?;

    Ok(CustomFieldValue {
        task_id: task_id.to_string(),
        field_id: field_id.to_string(),
        value_text: norm_text,
        value_num: norm_num,
        value_json: norm_json,
        updated_at,
    })
}

pub(crate) fn delete_custom_field_value(
    conn: &Connection,
    task_id: &str,
    field_id: &str,
) -> Result<(), CoreError> {
    conn.execute(
        "DELETE FROM ferro_custom_field_values WHERE task_id = ?1 AND field_id = ?2",
        params![task_id, field_id],
    )?;
    Ok(())
}

pub(crate) fn list_task_schedules_for_project(
    conn: &Connection,
    project_id: &str,
) -> Result<Vec<TaskSchedule>, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT s.task_id, s.start_date, s.end_date, s.updated_at
         FROM ferro_task_schedule s
         INNER JOIN task t ON t.id = s.task_id
         WHERE t.project_id = ?1",
    )?;
    let rows = stmt.query_map([project_id], |row| {
        Ok(TaskSchedule {
            task_id: row.get(0)?,
            start_date: row.get(1)?,
            end_date: row.get(2)?,
            updated_at: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn upsert_task_schedule(
    conn: &Connection,
    task_id: &str,
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> Result<TaskSchedule, CoreError> {
    let start = start_date.map(str::trim).filter(|s| !s.is_empty());
    let end = end_date.map(str::trim).filter(|s| !s.is_empty());
    if let (Some(s), Some(e)) = (start, end)
        && s > e
    {
        return Err(CoreError::invalid("start_date cannot be after end_date."));
    }
    let updated_at = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_task_schedule (task_id, start_date, end_date, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(task_id) DO UPDATE SET
            start_date = excluded.start_date,
            end_date = excluded.end_date,
            updated_at = excluded.updated_at",
        params![task_id, start, end, updated_at],
    )?;
    Ok(TaskSchedule {
        task_id: task_id.to_string(),
        start_date: start.map(str::to_string),
        end_date: end.map(str::to_string),
        updated_at,
    })
}

pub(crate) fn get_git_link_config(
    conn: &Connection,
    project_id: &str,
) -> Result<Option<GitLinkConfig>, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT project_id, repo_path, auto_scan, branch_prefix
         FROM ferro_git_links WHERE project_id = ?1",
    )?;
    let row = stmt
        .query_row([project_id], |r| {
            Ok(GitLinkConfig {
                project_id: r.get(0)?,
                repo_path: r.get(1)?,
                auto_scan: r.get::<_, i64>(2)? != 0,
                branch_prefix: r.get(3)?,
            })
        })
        .optional()?;
    Ok(row)
}

pub(crate) fn upsert_git_link_config(
    conn: &Connection,
    config: &GitLinkConfig,
) -> Result<GitLinkConfig, CoreError> {
    let repo_path = config.repo_path.trim();
    if repo_path.is_empty() {
        conn.execute(
            "DELETE FROM ferro_git_links WHERE project_id = ?1",
            [&config.project_id],
        )?;
        return Ok(GitLinkConfig {
            project_id: config.project_id.clone(),
            repo_path: String::new(),
            auto_scan: config.auto_scan,
            branch_prefix: config.branch_prefix.clone(),
        });
    }
    let prefix = if config.branch_prefix.trim().is_empty() {
        "feat/".to_string()
    } else {
        config.branch_prefix.trim().to_string()
    };
    conn.execute(
        "INSERT INTO ferro_git_links (project_id, repo_path, auto_scan, branch_prefix)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(project_id) DO UPDATE SET
            repo_path = excluded.repo_path,
            auto_scan = excluded.auto_scan,
            branch_prefix = excluded.branch_prefix",
        params![
            config.project_id,
            repo_path,
            if config.auto_scan { 1 } else { 0 },
            prefix
        ],
    )?;
    Ok(GitLinkConfig {
        project_id: config.project_id.clone(),
        repo_path: repo_path.to_string(),
        auto_scan: config.auto_scan,
        branch_prefix: prefix,
    })
}

pub(crate) fn record_focus_telemetry(
    conn: &Connection,
    session_id: &str,
    app_name: &str,
    category: &str,
    duration_secs: i64,
) -> Result<FocusTelemetryRecord, CoreError> {
    let id = db::new_id();
    let app = app_name.trim().to_ascii_lowercase();
    let cat = match category.trim().to_ascii_lowercase().as_str() {
        "work" => "work",
        "distraction" => "distraction",
        _ => "neutral",
    };
    let dur = duration_secs.max(0);
    let recorded_at = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_focus_telemetry (id, session_id, app_name, category, duration_secs, recorded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, session_id, app, cat, dur, recorded_at],
    )?;
    Ok(FocusTelemetryRecord {
        id,
        session_id: session_id.to_string(),
        app_name: app,
        category: cat.to_string(),
        duration_secs: dur,
        recorded_at,
    })
}

pub(crate) fn get_focus_telemetry_summary(
    conn: &Connection,
    since_ms: i64,
) -> Result<FocusTelemetrySummary, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT app_name, category, SUM(duration_secs) AS total
         FROM ferro_focus_telemetry
         WHERE recorded_at >= ?1
         GROUP BY app_name, category
         ORDER BY total DESC",
    )?;
    let rows = stmt.query_map([since_ms], |row| {
        Ok(AppCategoryUsage {
            app_name: row.get(0)?,
            category: row.get(1)?,
            duration_secs: row.get(2)?,
        })
    })?;

    let mut work_secs = 0i64;
    let mut distraction_secs = 0i64;
    let mut neutral_secs = 0i64;
    let mut top_apps = Vec::new();
    for item in rows {
        let usage = item?;
        match usage.category.as_str() {
            "work" => work_secs += usage.duration_secs,
            "distraction" => distraction_secs += usage.duration_secs,
            _ => neutral_secs += usage.duration_secs,
        }
        if top_apps.len() < 12 {
            top_apps.push(usage);
        }
    }
    let total_secs = work_secs + distraction_secs + neutral_secs;
    let denom = work_secs + distraction_secs;
    let deep_work_ratio = if denom > 0 {
        ((work_secs as f64) / (denom as f64) * 1000.0).round() / 10.0
    } else if work_secs > 0 {
        100.0
    } else {
        0.0
    };

    Ok(FocusTelemetrySummary {
        total_secs,
        work_secs,
        distraction_secs,
        neutral_secs,
        deep_work_ratio,
        top_apps,
    })
}

pub(crate) fn upsert_agent_telemetry(
    conn: &Connection,
    agent_name: &str,
    task_id: &str,
    status: &str,
    current_step: &str,
) -> Result<AgentTelemetryEntry, CoreError> {
    let agent = agent_name.trim();
    if agent.is_empty() {
        return Err(CoreError::invalid("agent_name cannot be empty."));
    }
    let task = task_id.trim();
    if task.is_empty() {
        return Err(CoreError::invalid("task_id cannot be empty."));
    }
    let norm_status = match status.trim().to_ascii_lowercase().as_str() {
        "running" => "running",
        "waiting" => "waiting",
        "done" => "done",
        other => {
            return Err(CoreError::invalid(format!(
                "Invalid telemetry status '{other}' (expected running, waiting, or done)."
            )));
        }
    };
    let now = db::now_millis();
    let id = format!("{}::{}", agent.to_ascii_lowercase(), task);
    let existing_started: Option<i64> = conn
        .query_row(
            "SELECT started_at FROM ferro_agent_telemetry WHERE id = ?1",
            [&id],
            |r| r.get(0),
        )
        .optional()?;
    let started_at = existing_started.unwrap_or(now);

    conn.execute(
        "INSERT INTO ferro_agent_telemetry
            (id, agent_name, task_id, status, current_step, started_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
            agent_name = excluded.agent_name,
            status = excluded.status,
            current_step = excluded.current_step,
            updated_at = excluded.updated_at",
        params![
            id,
            agent,
            task,
            norm_status,
            current_step.trim(),
            started_at,
            now
        ],
    )?;

    Ok(AgentTelemetryEntry {
        id,
        agent_name: agent.to_string(),
        task_id: task.to_string(),
        status: norm_status.to_string(),
        current_step: current_step.trim().to_string(),
        started_at,
        updated_at: now,
    })
}

pub(crate) fn list_agent_telemetry(
    conn: &Connection,
    task_id: Option<&str>,
) -> Result<Vec<AgentTelemetryEntry>, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, agent_name, task_id, status, current_step, started_at, updated_at
         FROM ferro_agent_telemetry
         WHERE ?1 IS NULL OR task_id = ?1
         ORDER BY updated_at DESC
         LIMIT 200",
    )?;
    let rows = stmt.query_map([task_id], |r| {
        Ok(AgentTelemetryEntry {
            id: r.get(0)?,
            agent_name: r.get(1)?,
            task_id: r.get(2)?,
            status: r.get(3)?,
            current_step: r.get(4)?,
            started_at: r.get(5)?,
            updated_at: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn clear_agent_telemetry(
    conn: &Connection,
    task_id: Option<&str>,
) -> Result<(), CoreError> {
    if let Some(tid) = task_id {
        conn.execute("DELETE FROM ferro_agent_telemetry WHERE task_id = ?1", [tid])?;
    } else {
        conn.execute("DELETE FROM ferro_agent_telemetry", [])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ProjectStore;
    use crate::model::TaskStatus;

    #[test]
    fn field_adapter_validates_all_eight_types() {
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Number, Some("42.5".into()), None, None).unwrap(),
            (None, Some(42.5), None)
        );
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Currency, None, Some(199.99), None).unwrap(),
            (None, Some(199.99), None)
        );
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Select, Some("  P0  ".into()), None, None).unwrap(),
            (Some("P0".into()), None, None)
        );
        assert_eq!(
            FieldAdapter::normalize(
                CustomFieldType::MultiSelect,
                None,
                None,
                Some("[\"ui\", \"rust\", \"ui\"]".into()),
            )
            .unwrap(),
            (None, None, Some("[\"ui\",\"rust\"]".into()))
        );
        assert!(
            FieldAdapter::normalize(
                CustomFieldType::DateRange,
                None,
                None,
                Some("{\"start\":\"2027-01-10\",\"end\":\"2027-01-01\"}".into()),
            )
            .is_err()
        );
        assert_eq!(
            FieldAdapter::normalize(
                CustomFieldType::DateRange,
                None,
                None,
                Some("{\"start\":\"2027-01-01\",\"end\":\"2027-01-10\"}".into()),
            )
            .unwrap()
            .2,
            Some("{\"end\":\"2027-01-10\",\"start\":\"2027-01-01\"}".into())
        );
        assert!(FieldAdapter::normalize(CustomFieldType::Url, Some("javascript:alert(1)".into()), None, None).is_err());
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Url, Some("https://example.com".into()), None, None).unwrap(),
            (Some("https://example.com".into()), None, None)
        );
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Checkbox, Some("true".into()), None, None).unwrap(),
            (None, Some(1.0), None)
        );
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Progress, None, Some(145.0), None).unwrap(),
            (None, Some(100.0), None)
        );
        assert_eq!(
            FieldAdapter::normalize(CustomFieldType::Progress, None, Some(-10.0), None).unwrap(),
            (None, Some(0.0), None)
        );
    }

    #[test]
    fn batch_loads_custom_fields_for_many_tasks_and_preserves_user_version() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        {
            let conn = db::tests_connection(&store);
            let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
            assert_eq!(version, db::MIGRATIONS.len() as i64);
        }

        let proj = store.create_project("Roadmap".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        let def_prog = store
            .upsert_custom_field_def(CustomFieldDef {
                id: String::new(),
                project_id: proj.id.clone(),
                name: "Progress".into(),
                field_type: CustomFieldType::Progress,
                options_json: "[]".into(),
                position: 0,
                show_on_card: true,
                created_at: 0,
            })
            .unwrap();

        let mut task_ids = Vec::new();
        for i in 0..55 {
            let t = store
                .create_task(todo.id.clone(), format!("Task {i}"), false)
                .unwrap();
            store
                .set_custom_field_value(&t.id, &def_prog.id, None, Some(i as f64 * 2.0), None)
                .unwrap();
            task_ids.push(t.id);
        }

        // Empty batch returns empty map without error
        assert!(store.get_custom_fields_for_tasks(&[]).unwrap().is_empty());

        let batch = store.get_custom_fields_for_tasks(&task_ids).unwrap();
        assert_eq!(batch.len(), 55);
        assert_eq!(batch[&task_ids[0]][0].value_num, Some(0.0));
        assert_eq!(batch[&task_ids[54]][0].value_num, Some(100.0)); // clamped!

        // Telemetry summary & agent telemetry round-trip
        store.record_focus_telemetry("s1", "Code.exe", "work", 600).unwrap();
        store.record_focus_telemetry("s1", "steam.exe", "distraction", 200).unwrap();
        let summary = store.get_focus_telemetry_summary(0).unwrap();
        assert_eq!(summary.work_secs, 600);
        assert_eq!(summary.distraction_secs, 200);
        assert_eq!(summary.deep_work_ratio, 75.0);

        let entry = store
            .upsert_agent_telemetry("claude", &task_ids[0], "running", "Editing parser")
            .unwrap();
        assert_eq!(entry.status, "running");
        let list = store.list_agent_telemetry(Some(&task_ids[0])).unwrap();
        assert_eq!(list.len(), 1);
    }
}
