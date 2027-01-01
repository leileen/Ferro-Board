use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db;
use crate::error::CoreError;
use crate::model::{LinkKind, Priority, TaskKind, TaskStatus};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunRecord {
    pub id: String,
    pub vault_id: String,
    pub agent_name: String,
    pub task_id: Option<String>,
    pub branch_name: Option<String>,
    pub repo_path: Option<String>,
    pub status: String,
    pub summary: String,
    pub diff_snapshot: String,
    pub feedback: String,
    pub progress_pct: i64,
    pub started_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentStepRecord {
    pub id: String,
    pub run_id: String,
    pub step_index: i64,
    pub title: String,
    pub detail: String,
    pub status: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PetChatMessageRecord {
    pub id: String,
    pub role: String,
    pub source: String,
    pub content: String,
    pub action_json: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitAutomationStateRecord {
    pub repo_key: String,
    pub project_id: String,
    pub repo_path: String,
    pub last_branch: Option<String>,
    pub last_processed_oid: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliHookTrustRecord {
    pub hook_hash: String,
    pub rule_id: String,
    pub command: String,
    pub trusted_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PetQueueItem {
    pub id: String,
    pub kind: String,
    pub payload_json: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchitectTaskDraft {
    pub client_id: String,
    pub title: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub priority: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub subtasks: Vec<String>,
    #[serde(default)]
    pub blocked_by: Vec<String>,
    #[serde(default = "default_true")]
    pub included: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchitectCommitResult {
    pub created_task_ids: Vec<String>,
    pub task_codes_by_client_id: HashMap<String, String>,
    pub link_count: usize,
    pub subtask_count: usize,
}

fn map_run_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<AgentRunRecord> {
    Ok(AgentRunRecord {
        id: r.get(0)?,
        vault_id: r.get(1)?,
        agent_name: r.get(2)?,
        task_id: r.get(3)?,
        branch_name: r.get(4)?,
        repo_path: r.get(5)?,
        status: r.get(6)?,
        summary: r.get(7)?,
        diff_snapshot: r.get(8)?,
        feedback: r.get(9)?,
        progress_pct: r.get(10)?,
        started_at: r.get(11)?,
        updated_at: r.get(12)?,
    })
}

pub(crate) fn create_agent_run(
    conn: &Connection,
    vault_id: &str,
    agent_name: &str,
    task_id: Option<&str>,
    branch_name: Option<&str>,
    repo_path: Option<&str>,
    summary: &str,
) -> Result<AgentRunRecord, CoreError> {
    let agent = agent_name.trim();
    if agent.is_empty() {
        return Err(CoreError::invalid("agent_name cannot be empty."));
    }
    let id = db::new_id();
    let now = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_agent_runs
            (id, vault_id, agent_name, task_id, branch_name, repo_path, status, summary, diff_snapshot, feedback, progress_pct, started_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'running', ?7, '', '', 0, ?8, ?8)",
        params![id, vault_id, agent, task_id, branch_name, repo_path, summary.trim(), now],
    )?;
    Ok(AgentRunRecord {
        id,
        vault_id: vault_id.to_string(),
        agent_name: agent.to_string(),
        task_id: task_id.map(str::to_string),
        branch_name: branch_name.map(str::to_string),
        repo_path: repo_path.map(str::to_string),
        status: "running".to_string(),
        summary: summary.trim().to_string(),
        diff_snapshot: String::new(),
        feedback: String::new(),
        progress_pct: 0,
        started_at: now,
        updated_at: now,
    })
}

pub(crate) fn get_agent_run(conn: &Connection, run_id: &str) -> Result<Option<AgentRunRecord>, CoreError> {
    conn.query_row(
        "SELECT id, vault_id, agent_name, task_id, branch_name, repo_path, status, summary, diff_snapshot, feedback, progress_pct, started_at, updated_at
         FROM ferro_agent_runs WHERE id = ?1",
        [run_id],
        map_run_row,
    )
    .optional()
    .map_err(Into::into)
}

pub(crate) fn list_agent_runs(
    conn: &Connection,
    status_filter: Option<&str>,
) -> Result<Vec<AgentRunRecord>, CoreError> {
    if let Some(status) = status_filter.map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        let mut stmt = conn.prepare_cached(
            "SELECT id, vault_id, agent_name, task_id, branch_name, repo_path, status, summary, diff_snapshot, feedback, progress_pct, started_at, updated_at
             FROM ferro_agent_runs WHERE status = ?1 ORDER BY updated_at DESC LIMIT 200",
        )?;
        let rows = stmt.query_map([status], map_run_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    } else {
        let mut stmt = conn.prepare_cached(
            "SELECT id, vault_id, agent_name, task_id, branch_name, repo_path, status, summary, diff_snapshot, feedback, progress_pct, started_at, updated_at
             FROM ferro_agent_runs ORDER BY updated_at DESC LIMIT 200",
        )?;
        let rows = stmt.query_map([], map_run_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

pub(crate) fn add_agent_step(
    conn: &Connection,
    run_id: &str,
    title: &str,
    detail: &str,
    status: &str,
    progress_pct: Option<i64>,
) -> Result<AgentStepRecord, CoreError> {
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err(CoreError::invalid("step title cannot be empty."));
    }
    let next_index: i64 = conn.query_row(
        "SELECT COALESCE(MAX(step_index), -1) + 1 FROM ferro_agent_steps WHERE run_id = ?1",
        [run_id],
        |r| r.get(0),
    )?;
    let id = db::new_id();
    let now = db::now_millis();
    let norm_status = match status.trim().to_ascii_lowercase().as_str() {
        "done" | "completed" => "done",
        "error" | "failed" => "error",
        "waiting" | "waiting_user" => "waiting_user",
        _ => "running",
    };
    conn.execute(
        "INSERT INTO ferro_agent_steps (id, run_id, step_index, title, detail, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, run_id, next_index, clean_title, detail.trim(), norm_status, now],
    )?;
    if let Some(pct) = progress_pct {
        conn.execute(
            "UPDATE ferro_agent_runs SET progress_pct = ?1, updated_at = ?2 WHERE id = ?3",
            params![pct.clamp(0, 100), now, run_id],
        )?;
    } else {
        conn.execute(
            "UPDATE ferro_agent_runs SET updated_at = ?1 WHERE id = ?2",
            params![now, run_id],
        )?;
    }
    Ok(AgentStepRecord {
        id,
        run_id: run_id.to_string(),
        step_index: next_index,
        title: clean_title.to_string(),
        detail: detail.trim().to_string(),
        status: norm_status.to_string(),
        created_at: now,
    })
}

pub(crate) fn list_agent_steps(conn: &Connection, run_id: &str) -> Result<Vec<AgentStepRecord>, CoreError> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, run_id, step_index, title, detail, status, created_at
         FROM ferro_agent_steps WHERE run_id = ?1 ORDER BY step_index ASC",
    )?;
    let rows = stmt.query_map([run_id], |r| {
        Ok(AgentStepRecord {
            id: r.get(0)?,
            run_id: r.get(1)?,
            step_index: r.get(2)?,
            title: r.get(3)?,
            detail: r.get(4)?,
            status: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn update_agent_run_review(
    conn: &Connection,
    run_id: &str,
    status: &str,
    summary: Option<&str>,
    diff_snapshot: Option<&str>,
    branch_name: Option<&str>,
    feedback: Option<&str>,
    progress_pct: Option<i64>,
) -> Result<AgentRunRecord, CoreError> {
    let now = db::now_millis();
    let existing = get_agent_run(conn, run_id)?
        .ok_or_else(|| CoreError::not_found(run_id))?;
    let next_summary = summary.unwrap_or(&existing.summary);
    let next_diff = diff_snapshot.unwrap_or(&existing.diff_snapshot);
    let next_branch = branch_name.or(existing.branch_name.as_deref());
    let next_feedback = feedback.unwrap_or(&existing.feedback);
    let next_pct = progress_pct.unwrap_or(existing.progress_pct).clamp(0, 100);
    conn.execute(
        "UPDATE ferro_agent_runs
         SET status = ?1, summary = ?2, diff_snapshot = ?3, branch_name = ?4, feedback = ?5, progress_pct = ?6, updated_at = ?7
         WHERE id = ?8",
        params![status, next_summary, next_diff, next_branch, next_feedback, next_pct, now, run_id],
    )?;
    get_agent_run(conn, run_id)?.ok_or_else(|| CoreError::not_found(run_id))
}

pub(crate) fn append_pet_chat_message(
    conn: &Connection,
    role: &str,
    source: &str,
    content: &str,
    action_json: Option<&str>,
) -> Result<PetChatMessageRecord, CoreError> {
    let id = db::new_id();
    let now = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_pet_chat_history (id, role, source, content, action_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, role, source, content, action_json, now],
    )?;
    Ok(PetChatMessageRecord {
        id,
        role: role.to_string(),
        source: source.to_string(),
        content: content.to_string(),
        action_json: action_json.map(str::to_string),
        created_at: now,
    })
}

pub(crate) fn list_pet_chat_history(conn: &Connection, limit: usize) -> Result<Vec<PetChatMessageRecord>, CoreError> {
    let cap = limit.clamp(1, 200) as i64;
    let mut stmt = conn.prepare_cached(
        "SELECT id, role, source, content, action_json, created_at
         FROM (SELECT * FROM ferro_pet_chat_history ORDER BY created_at DESC LIMIT ?1)
         ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([cap], |r| {
        Ok(PetChatMessageRecord {
            id: r.get(0)?,
            role: r.get(1)?,
            source: r.get(2)?,
            content: r.get(3)?,
            action_json: r.get(4)?,
            created_at: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn clear_pet_chat_history(conn: &Connection) -> Result<(), CoreError> {
    conn.execute("DELETE FROM ferro_pet_chat_history", [])?;
    Ok(())
}

pub(crate) fn get_git_automation_state(
    conn: &Connection,
    repo_key: &str,
) -> Result<Option<GitAutomationStateRecord>, CoreError> {
    conn.query_row(
        "SELECT repo_key, project_id, repo_path, last_branch, last_processed_oid, updated_at
         FROM ferro_git_automation_state WHERE repo_key = ?1",
        [repo_key],
        |r| {
            Ok(GitAutomationStateRecord {
                repo_key: r.get(0)?,
                project_id: r.get(1)?,
                repo_path: r.get(2)?,
                last_branch: r.get(3)?,
                last_processed_oid: r.get(4)?,
                updated_at: r.get(5)?,
            })
        },
    )
    .optional()
    .map_err(Into::into)
}

pub(crate) fn upsert_git_automation_state(
    conn: &Connection,
    rec: &GitAutomationStateRecord,
) -> Result<(), CoreError> {
    let now = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_git_automation_state (repo_key, project_id, repo_path, last_branch, last_processed_oid, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(repo_key) DO UPDATE SET
            project_id = excluded.project_id,
            repo_path = excluded.repo_path,
            last_branch = excluded.last_branch,
            last_processed_oid = excluded.last_processed_oid,
            updated_at = excluded.updated_at",
        params![rec.repo_key, rec.project_id, rec.repo_path, rec.last_branch, rec.last_processed_oid, now],
    )?;
    Ok(())
}

pub(crate) fn record_cli_hook_trust(
    conn: &Connection,
    hook_hash: &str,
    rule_id: &str,
    command: &str,
) -> Result<(), CoreError> {
    let now = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_cli_hook_trust (hook_hash, rule_id, command, trusted_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(hook_hash) DO UPDATE SET
            rule_id = excluded.rule_id,
            command = excluded.command,
            trusted_at = excluded.trusted_at",
        params![hook_hash, rule_id, command, now],
    )?;
    Ok(())
}

pub(crate) fn remove_cli_hook_trust(conn: &Connection, hook_hash: &str) -> Result<(), CoreError> {
    conn.execute("DELETE FROM ferro_cli_hook_trust WHERE hook_hash = ?1", [hook_hash])?;
    Ok(())
}

pub(crate) fn enqueue_pet_message(
    conn: &Connection,
    kind: &str,
    payload_json: &str,
) -> Result<PetQueueItem, CoreError> {
    let id = db::new_id();
    let now = db::now_millis();
    conn.execute(
        "INSERT INTO ferro_pet_queue (id, kind, payload_json, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, kind, payload_json, now],
    )?;
    Ok(PetQueueItem {
        id,
        kind: kind.to_string(),
        payload_json: payload_json.to_string(),
        created_at: now,
    })
}

pub(crate) fn drain_pet_queue(conn: &mut Connection) -> Result<Vec<PetQueueItem>, CoreError> {
    let tx = conn.transaction()?;
    let items: Vec<PetQueueItem> = {
        let mut stmt = tx.prepare(
            "SELECT id, kind, payload_json, created_at FROM ferro_pet_queue ORDER BY created_at ASC LIMIT 50",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(PetQueueItem {
                id: r.get(0)?,
                kind: r.get(1)?,
                payload_json: r.get(2)?,
                created_at: r.get(3)?,
            })
        })?;
        rows.collect::<Result<_, _>>()?
    };
    for item in &items {
        tx.execute("DELETE FROM ferro_pet_queue WHERE id = ?1", [&item.id])?;
    }
    tx.commit()?;
    Ok(items)
}

fn parse_priority_str(raw: Option<&str>) -> Priority {
    match raw.unwrap_or("medium").trim().to_ascii_lowercase().as_str() {
        "urgent" | "p0" => Priority::Urgent,
        "high" | "p1" => Priority::High,
        "low" | "p3" => Priority::Low,
        "none" | "no_priority" => Priority::NoPriority,
        _ => Priority::Medium,
    }
}

/// Inserts an AI Architect plan (Epic/Tasks/Subtasks, `Blocks` links, Gantt schedules)
/// inside a single atomic SQLite transaction so a failure leaves zero partial rows.
pub(crate) fn apply_architect_graph_tx(
    conn: &mut Connection,
    project_id: &str,
    epic_title: &str,
    drafts: &[ArchitectTaskDraft],
) -> Result<ArchitectCommitResult, CoreError> {
    let tx = db::write(conn)?;
    let project = db::project(&tx, project_id)?;
    let lanes = db::lanes(&tx, project_id)?;
    let todo_lane = lanes
        .iter()
        .find(|l| l.status == TaskStatus::Todo)
        .or_else(|| lanes.first())
        .ok_or_else(|| CoreError::invalid("Project has no lanes."))?
        .clone();

    let mut created_task_ids: Vec<String> = Vec::new();
    let mut id_by_client: HashMap<String, String> = HashMap::new();
    let mut code_by_client: HashMap<String, String> = HashMap::new();
    let mut subtask_count = 0usize;
    let mut link_count = 0usize;
    let now = db::now_millis();

    // Optional Epic parent container when epic_title is non-empty and >1 task is included.
    let included: Vec<&ArchitectTaskDraft> = drafts.iter().filter(|d| d.included && !d.title.trim().is_empty()).collect();
    if included.is_empty() {
        return Err(CoreError::invalid("No tasks selected to apply."));
    }

    let next_lane_order = |tx: &Connection, lane_id: &str| -> Result<i64, CoreError> {
        Ok(tx.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM task WHERE lane_id = ?1",
            [lane_id],
            |r| r.get(0),
        )?)
    };

    let epic_id = if !epic_title.trim().is_empty() {
        let eid = db::new_id();
        let num = db::take_task_number(&tx, project_id)?;
        let order = next_lane_order(&tx, &todo_lane.id)?;
        let item = crate::model::TaskItem {
            id: eid.clone(),
            project_id: project_id.to_string(),
            lane_id: todo_lane.id.clone(),
            title: epic_title.trim().to_string(),
            notes: "Created by AI Architect".to_string(),
            status: todo_lane.status,
            priority: Priority::High,
            due_date: included.iter().filter_map(|d| d.end_date.clone()).max(),
            sort_order: order,
            created_at: now,
            completed_at: None,
            number: num,
            label_ids: Vec::new(),
            kind: TaskKind::Feature,
            cycle_id: None,
            module_id: None,
            archived_at: None,
            agent: String::new(),
            agent_session: crate::model::AgentSession::None,
            agent_claim: String::new(),
            commit_id: None,
            commit_date: None,
            parent_id: None,
        };
        db::upsert_task(&tx, &item)?;
        created_task_ids.push(eid.clone());
        code_by_client.insert("__epic__".to_string(), format!("{}-{num}", project.key));
        Some(eid)
    } else {
        None
    };

    for draft in &included {
        let tid = db::new_id();
        let num = db::take_task_number(&tx, project_id)?;
        let order = next_lane_order(&tx, &todo_lane.id)?;
        let item = crate::model::TaskItem {
            id: tid.clone(),
            project_id: project_id.to_string(),
            lane_id: todo_lane.id.clone(),
            title: draft.title.trim().to_string(),
            notes: draft.notes.trim().to_string(),
            status: todo_lane.status,
            priority: parse_priority_str(draft.priority.as_deref()),
            due_date: draft.end_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
            sort_order: order,
            created_at: now,
            completed_at: None,
            number: num,
            label_ids: Vec::new(),
            kind: TaskKind::Task,
            cycle_id: None,
            module_id: None,
            archived_at: None,
            agent: String::new(),
            agent_session: crate::model::AgentSession::None,
            agent_claim: String::new(),
            commit_id: None,
            commit_date: None,
            parent_id: epic_id.clone(),
        };
        db::upsert_task(&tx, &item)?;
        id_by_client.insert(draft.client_id.clone(), tid.clone());
        code_by_client.insert(draft.client_id.clone(), format!("{}-{num}", project.key));
        created_task_ids.push(tid.clone());

        if draft.start_date.as_deref().is_some_and(|s| !s.trim().is_empty())
            || draft.end_date.as_deref().is_some_and(|s| !s.trim().is_empty())
        {
            let start = draft.start_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
            let end = draft.end_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
            if start.is_none() || end.is_none() || start <= end {
                crate::extensions::upsert_task_schedule(&tx, &tid, start, end)?;
            }
        }

        for sub_title in &draft.subtasks {
            let clean = sub_title.trim();
            if clean.is_empty() {
                continue;
            }
            let sid = db::new_id();
            let snum = db::take_task_number(&tx, project_id)?;
            let sorder = next_lane_order(&tx, &todo_lane.id)?;
            let sub = crate::model::TaskItem {
                id: sid.clone(),
                project_id: project_id.to_string(),
                lane_id: todo_lane.id.clone(),
                title: clean.to_string(),
                notes: String::new(),
                status: todo_lane.status,
                priority: Priority::NoPriority,
                due_date: None,
                sort_order: sorder,
                created_at: now,
                completed_at: None,
                number: snum,
                label_ids: Vec::new(),
                kind: TaskKind::Task,
                cycle_id: None,
                module_id: None,
                archived_at: None,
                agent: String::new(),
                agent_session: crate::model::AgentSession::None,
                agent_claim: String::new(),
                commit_id: None,
                commit_date: None,
                parent_id: Some(tid.clone()),
            };
            db::upsert_task(&tx, &sub)?;
            created_task_ids.push(sid);
            subtask_count += 1;
        }
    }

    // Create Blocks links (source blocks target => blocker blocks draft).
    for draft in &included {
        let Some(target_id) = id_by_client.get(&draft.client_id) else {
            continue;
        };
        for blocker_client_id in &draft.blocked_by {
            let Some(source_id) = id_by_client.get(blocker_client_id) else {
                continue;
            };
            if source_id == target_id {
                continue;
            }
            let exists: i64 = tx.query_row(
                "SELECT COUNT(*) FROM item_link WHERE source_item = ?1 AND target_item = ?2 AND kind = ?3",
                params![source_id, target_id, LinkKind::Blocks.as_str()],
                |r| r.get(0),
            )?;
            if exists == 0 {
                let link_id = db::new_id();
                tx.execute(
                    "INSERT INTO item_link (id, source_item, kind, target_item, target_ref, created_at)
                     VALUES (?1, ?2, ?3, ?4, NULL, ?5)",
                    params![link_id, source_id, LinkKind::Blocks.as_str(), target_id, now],
                )?;
                link_count += 1;
            }
        }
    }

    tx.commit()?;
    Ok(ArchitectCommitResult {
        created_task_ids,
        task_codes_by_client_id: code_by_client,
        link_count,
        subtask_count,
    })
}

pub(crate) fn undo_architect_graph_tx(conn: &mut Connection, task_ids: &[String]) -> Result<usize, CoreError> {
    if task_ids.is_empty() {
        return Ok(0);
    }
    let tx = db::write(conn)?;
    let mut deleted = 0usize;
    for id in task_ids {
        tx.execute("DELETE FROM item_link WHERE source_item = ?1 OR target_item = ?1", [id])?;
        tx.execute("DELETE FROM ferro_task_schedule WHERE task_id = ?1", [id])?;
        deleted += tx.execute("DELETE FROM task WHERE id = ?1", [id])?;
    }
    tx.commit()?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ProjectStore;

    #[test]
    fn agent_run_steps_queue_and_architect_tx_round_trip() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Mission".into()).unwrap();

        let run = store
            .create_agent_run("v1", "antigravity", None, Some("feat/fb-1"), None, "Ship feature")
            .unwrap();
        assert_eq!(run.status, "running");
        let step = store
            .add_agent_step(&run.id, "Edit parser", "Added AST check", "done", Some(50))
            .unwrap();
        assert_eq!(step.step_index, 0);
        let updated = store
            .update_agent_run_review(&run.id, "needs_review", Some("Ready"), Some("+ok"), None, None, Some(100))
            .unwrap();
        assert_eq!(updated.status, "needs_review");
        assert_eq!(updated.progress_pct, 100);
        assert_eq!(store.list_agent_steps(&run.id).unwrap().len(), 1);

        // Queue enqueue + drain
        store.enqueue_pet_message("say", r#"{"message":"hi"}"#).unwrap();
        let drained = store.drain_pet_queue().unwrap();
        assert_eq!(drained.len(), 1);
        assert!(store.drain_pet_queue().unwrap().is_empty());

        // Architect atomic commit + undo
        let drafts = vec![
            ArchitectTaskDraft {
                client_id: "t1".into(),
                title: "Design schema".into(),
                notes: "".into(),
                priority: Some("high".into()),
                start_date: Some("2027-01-01".into()),
                end_date: Some("2027-01-03".into()),
                subtasks: vec!["Write DDL".into()],
                blocked_by: vec![],
                included: true,
            },
            ArchitectTaskDraft {
                client_id: "t2".into(),
                title: "Build UI".into(),
                notes: "".into(),
                priority: Some("medium".into()),
                start_date: Some("2027-01-04".into()),
                end_date: Some("2027-01-06".into()),
                subtasks: vec![],
                blocked_by: vec!["t1".into()],
                included: true,
            },
        ];
        let res = store.apply_architect_graph_tx(&proj.id, "Epic v1.3", &drafts).unwrap();
        assert_eq!(res.created_task_ids.len(), 4); // epic + 2 tasks + 1 subtask
        assert_eq!(res.link_count, 1);
        assert_eq!(res.subtask_count, 1);
        let removed = store.undo_architect_graph_tx(&res.created_task_ids).unwrap();
        assert_eq!(removed, 4);
    }
}
