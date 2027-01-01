use std::fs;
use std::path::{Component, Path, PathBuf};

use ferro_core::{Priority, ProjectStore, TaskItem, TaskStatus};
use serde_json::{Value, json};

fn resolve_fallback_db_path() -> PathBuf {
    for key in ["FERROBOARD_STORE", "FERRO_BOARD_DB"] {
        if let Some(raw) = std::env::var_os(key)
            && !raw.is_empty()
        {
            return PathBuf::from(raw);
        }
    }
    let default_path = ferro_core::cli::default_store_path();
    if let Some(parent) = default_path.parent() {
        let marker = parent.join("active-vault.json");
        if let Ok(raw) = fs::read_to_string(marker)
            && let Ok(val) = serde_json::from_str::<Value>(&raw)
            && let Some(db) = val.get("dbPath").and_then(Value::as_str)
        {
            let p = PathBuf::from(db);
            if p.exists() {
                return p;
            }
        }
    }
    default_path
}

fn parse_status(raw: &str) -> Option<TaskStatus> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "backlog" => Some(TaskStatus::Backlog),
        "todo" | "to_do" => Some(TaskStatus::Todo),
        "doing" | "in_progress" | "in-progress" => Some(TaskStatus::Doing),
        "done" | "completed" => Some(TaskStatus::Done),
        _ => None,
    }
}

fn parse_priority(raw: &str) -> Priority {
    match raw.trim().to_ascii_lowercase().as_str() {
        "urgent" | "p0" => Priority::Urgent,
        "high" | "p1" => Priority::High,
        "low" | "p3" => Priority::Low,
        "none" | "no_priority" => Priority::NoPriority,
        _ => Priority::Medium,
    }
}

fn status_name(s: TaskStatus) -> &'static str {
    match s {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

fn priority_name(p: Priority) -> &'static str {
    match p {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}

fn task_to_json(t: &TaskItem, project_key: &str) -> Value {
    json!({
        "id": t.id,
        "code": format!("{}-{}", project_key, t.number),
        "projectId": t.project_id,
        "laneId": t.lane_id,
        "title": t.title,
        "notes": t.notes,
        "status": status_name(t.status),
        "priority": priority_name(t.priority),
        "dueDate": t.due_date,
        "parentId": t.parent_id,
        "completedAt": t.completed_at,
    })
}

fn find_task_by_id_or_code(
    store: &ProjectStore,
    task_id: Option<&str>,
    task_code: Option<&str>,
) -> Result<Option<(TaskItem, String)>, String> {
    if let Some(id) = task_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(t) = store.task(id.to_string()).map_err(|e| e.to_string())? {
            let proj = store.projects(true).map_err(|e| e.to_string())?;
            let key = proj
                .iter()
                .find(|p| p.id == t.project_id)
                .map(|p| p.key.clone())
                .unwrap_or_default();
            return Ok(Some((t, key)));
        }
    }
    if let Some(code) = task_code.map(str::trim).filter(|s| !s.is_empty()) {
        let code_upper = code.to_ascii_uppercase();
        let projects = store.projects(true).map_err(|e| e.to_string())?;
        for p in projects {
            let tasks = store.tasks(p.id.clone()).map_err(|e| e.to_string())?;
            for t in tasks {
                let full = format!("{}-{}", p.key, t.number).to_ascii_uppercase();
                if full == code_upper {
                    return Ok(Some((t, p.key)));
                }
            }
        }
    }
    Ok(None)
}

fn safe_read_doc(docs_dir: &Path, rel_path: &str) -> Result<String, String> {
    let normalized = rel_path.replace('\\', "/");
    let rel = Path::new(&normalized);
    if rel.is_absolute() || normalized.contains('\0') {
        return Err("Invalid document path.".to_string());
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err("Path traversal is not allowed.".to_string()),
        }
    }
    let root = fs::canonicalize(docs_dir).map_err(|e| format!("Docs root unavailable: {e}"))?;
    let target = fs::canonicalize(root.join(rel)).map_err(|e| format!("Doc not found: {e}"))?;
    if !target.starts_with(&root) {
        return Err("Document path escapes docs root.".to_string());
    }
    fs::read_to_string(target).map_err(|e| format!("Failed to read doc: {e}"))
}

/// Executes MCP tools directly against SQLite WAL (`busy_timeout = 5000ms`) when the GUI is offline.
pub fn execute_offline(tool_name: &str, args: &Value) -> Result<Value, String> {
    let db_path = resolve_fallback_db_path();
    let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).map_err(|e| e.to_string())?;
    store.set_actor("ferro-mcp");
    let vault_id = args
        .get("vault_id")
        .and_then(Value::as_str)
        .unwrap_or("default")
        .to_string();

    match tool_name {
        "ferro_pet_say" => {
            let payload = serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string());
            let item = store
                .enqueue_pet_message("say", &payload)
                .map_err(|e| e.to_string())?;
            Ok(json!({ "status": "queued_offline", "queueId": item.id }))
        }
        "ferro_pet_status" => {
            let payload = serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string());
            let item = store
                .enqueue_pet_message("status", &payload)
                .map_err(|e| e.to_string())?;
            Ok(json!({ "status": "queued_offline", "queueId": item.id }))
        }
        "ferro_pet_ask" => Ok(json!({
            "status": "gui_offline",
            "answer": null,
            "message": "Ferro Board GUI is currently closed; cannot prompt user via Pet."
        })),
        "ferro_focus_control" => Ok(json!({
            "status": "gui_offline",
            "message": "Ferro Board GUI is closed; focus timer control requires the running app."
        })),
        "ferro_workspace_briefing" => {
            let project_filter = args.get("project_id").and_then(Value::as_str);
            let include_docs = args.get("include_docs").and_then(Value::as_bool).unwrap_or(false);
            let projects = store.projects(false).map_err(|e| e.to_string())?;
            let mut summary_projects = Vec::new();
            let mut open_tasks = Vec::new();
            let mut doing_count = 0usize;
            let mut done_count = 0usize;
            let mut docs = Vec::new();
            for p in &projects {
                if project_filter.is_some_and(|pf| pf != p.id) {
                    continue;
                }
                let tasks = store.tasks(p.id.clone()).map_err(|e| e.to_string())?;
                for t in &tasks {
                    if t.archived_at.is_some() {
                        continue;
                    }
                    match t.status {
                        TaskStatus::Done => done_count += 1,
                        TaskStatus::Doing => {
                            doing_count += 1;
                            if open_tasks.len() < 15 {
                                open_tasks.push(task_to_json(t, &p.key));
                            }
                        }
                        _ => {
                            if open_tasks.len() < 15 {
                                open_tasks.push(task_to_json(t, &p.key));
                            }
                        }
                    }
                }
                summary_projects.push(json!({ "id": p.id, "key": p.key, "name": p.name, "taskCount": tasks.len() }));
                if include_docs {
                    if let Ok(idx) = store.list_doc_index(&p.id) {
                        for d in idx.into_iter().take(10) {
                            docs.push(json!({ "projectId": p.id, "title": d.title, "path": d.doc_path }));
                        }
                    }
                }
            }
            Ok(json!({
                "mode": "offline_wal",
                "vaultId": vault_id,
                "projects": summary_projects,
                "doingCount": doing_count,
                "doneCount": done_count,
                "topTasks": open_tasks,
                "docs": docs,
            }))
        }
        "ferro_task_list" => {
            let project_filter = args.get("project_id").and_then(Value::as_str);
            let status_filter = args.get("status").and_then(Value::as_str).and_then(parse_status);
            let query = args.get("query").and_then(Value::as_str).map(|s| s.to_ascii_lowercase());
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(50).clamp(1, 200) as usize;
            let projects = store.projects(false).map_err(|e| e.to_string())?;
            let mut results = Vec::new();
            for p in projects {
                if project_filter.is_some_and(|pf| pf != p.id) {
                    continue;
                }
                let tasks = store.tasks(p.id.clone()).map_err(|e| e.to_string())?;
                for t in tasks {
                    if t.archived_at.is_some() {
                        continue;
                    }
                    if status_filter.is_some_and(|sf| sf != t.status) {
                        continue;
                    }
                    if let Some(ref q) = query
                        && !t.title.to_ascii_lowercase().contains(q)
                        && !t.notes.to_ascii_lowercase().contains(q)
                    {
                        continue;
                    }
                    results.push(task_to_json(&t, &p.key));
                    if results.len() >= limit {
                        return Ok(json!({ "mode": "offline_wal", "tasks": results }));
                    }
                }
            }
            Ok(json!({ "mode": "offline_wal", "tasks": results }))
        }
        "ferro_task_get" => {
            let found = find_task_by_id_or_code(
                &store,
                args.get("task_id").and_then(Value::as_str),
                args.get("task_code").and_then(Value::as_str),
            )?;
            match found {
                Some((t, key)) => Ok(json!({ "mode": "offline_wal", "task": task_to_json(&t, &key) })),
                None => Err("Task not found.".to_string()),
            }
        }
        "ferro_task_upsert" => {
            let task_id = args.get("task_id").and_then(Value::as_str).filter(|s| !s.trim().is_empty());
            if let Some(id) = task_id {
                let mut existing = store
                    .task(id.to_string())
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| "Task not found.".to_string())?;
                if let Some(title) = args.get("title").and_then(Value::as_str)
                    && !title.trim().is_empty()
                {
                    existing.title = title.trim().to_string();
                }
                if let Some(notes) = args.get("notes").and_then(Value::as_str) {
                    existing.notes = notes.to_string();
                }
                if let Some(prio) = args.get("priority").and_then(Value::as_str) {
                    existing.priority = parse_priority(prio);
                }
                if let Some(due) = args.get("due_date").and_then(Value::as_str) {
                    existing.due_date = if due.trim().is_empty() { None } else { Some(due.trim().to_string()) };
                }
                if let Some(parent) = args.get("parent_id").and_then(Value::as_str) {
                    existing.parent_id = if parent.trim().is_empty() { None } else { Some(parent.trim().to_string()) };
                }
                let mut saved = store.update_task(existing).map_err(|e| e.to_string())?;
                if let Some(st) = args.get("status").and_then(Value::as_str).and_then(parse_status) {
                    saved = store.set_task_status(saved.id.clone(), st).map_err(|e| e.to_string())?;
                }
                let key = store
                    .projects(true)
                    .map_err(|e| e.to_string())?
                    .into_iter()
                    .find(|p| p.id == saved.project_id)
                    .map(|p| p.key)
                    .unwrap_or_default();
                Ok(json!({ "mode": "offline_wal", "updated": true, "task": task_to_json(&saved, &key) }))
            } else {
                let title = args
                    .get("title")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "title is required when creating a new task.".to_string())?;
                let projects = store.projects(false).map_err(|e| e.to_string())?;
                let project = if let Some(pid) = args.get("project_id").and_then(Value::as_str) {
                    projects.into_iter().find(|p| p.id == pid)
                } else {
                    projects.into_iter().next()
                }
                .ok_or_else(|| "No project found in database.".to_string())?;
                let lanes = store.lanes(project.id.clone()).map_err(|e| e.to_string())?;
                let desired_status = args
                    .get("status")
                    .and_then(Value::as_str)
                    .and_then(parse_status)
                    .unwrap_or(TaskStatus::Todo);
                let lane = lanes
                    .iter()
                    .find(|l| l.status == desired_status)
                    .or_else(|| lanes.first())
                    .ok_or_else(|| "Project has no lanes.".to_string())?;
                let parent_id = args.get("parent_id").and_then(Value::as_str).map(str::to_string);
                let mut created = store
                    .create_task_with_parent(lane.id.clone(), title.to_string(), false, parent_id)
                    .map_err(|e| e.to_string())?;
                if let Some(notes) = args.get("notes").and_then(Value::as_str) {
                    created.notes = notes.to_string();
                }
                if let Some(prio) = args.get("priority").and_then(Value::as_str) {
                    created.priority = parse_priority(prio);
                }
                if let Some(due) = args.get("due_date").and_then(Value::as_str)
                    && !due.trim().is_empty()
                {
                    created.due_date = Some(due.trim().to_string());
                }
                let saved = store.update_task(created).map_err(|e| e.to_string())?;
                Ok(json!({ "mode": "offline_wal", "created": true, "task": task_to_json(&saved, &project.key) }))
            }
        }
        "ferro_docs_read" => {
            let projects = store.projects(false).map_err(|e| e.to_string())?;
            let project = if let Some(pid) = args.get("project_id").and_then(Value::as_str) {
                projects.into_iter().find(|p| p.id == pid)
            } else {
                projects.into_iter().next()
            }
            .ok_or_else(|| "Project not found.".to_string())?;
            if let Some(rel_path) = args.get("rel_path").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                let link = store
                    .get_doc_link(&project.id)
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| "Project has no linked docs folder.".to_string())?;
                let content = safe_read_doc(Path::new(&link.docs_dir), rel_path)?;
                Ok(json!({ "mode": "offline_wal", "projectId": project.id, "relPath": rel_path, "content": content }))
            } else {
                let index = store.list_doc_index(&project.id).map_err(|e| e.to_string())?;
                Ok(json!({ "mode": "offline_wal", "projectId": project.id, "docs": index }))
            }
        }
        "ferro_agent_claim_task" => {
            let agent_name = args
                .get("agent_name")
                .and_then(Value::as_str)
                .ok_or_else(|| "agent_name is required.".to_string())?;
            let resolved_task = find_task_by_id_or_code(
                &store,
                args.get("task_id").and_then(Value::as_str),
                args.get("task_code").and_then(Value::as_str),
            )?;
            let tid = resolved_task.as_ref().map(|(t, _)| t.id.as_str());
            let run = store
                .create_agent_run(
                    &vault_id,
                    agent_name,
                    tid,
                    args.get("branch_name").and_then(Value::as_str),
                    args.get("repo_path").and_then(Value::as_str),
                    args.get("summary").and_then(Value::as_str).unwrap_or(""),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "offline_wal", "run": run }))
        }
        "ferro_agent_report_step" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let title = args.get("title").and_then(Value::as_str).ok_or("title is required.")?;
            let step = store
                .add_agent_step(
                    run_id,
                    title,
                    args.get("detail").and_then(Value::as_str).unwrap_or(""),
                    args.get("status").and_then(Value::as_str).unwrap_or("done"),
                    args.get("progress_pct").and_then(Value::as_i64),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "offline_wal", "step": step }))
        }
        "ferro_agent_submit_review" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let summary = args.get("summary").and_then(Value::as_str).ok_or("summary is required.")?;
            let run = store
                .update_agent_run_review(
                    run_id,
                    "needs_review",
                    Some(summary),
                    args.get("diff_snapshot").and_then(Value::as_str),
                    args.get("branch_name").and_then(Value::as_str),
                    None,
                    Some(100),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "offline_wal", "run": run }))
        }
        "ferro_agent_get_feedback" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let run = store
                .get_agent_run(run_id)
                .map_err(|e| e.to_string())?
                .ok_or("Agent run not found.")?;
            let steps = store.list_agent_steps(run_id).map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "offline_wal", "run": run, "steps": steps }))
        }
        other => Err(format!("Unknown tool: {other}")),
    }
}
