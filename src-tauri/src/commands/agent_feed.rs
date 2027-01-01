use std::collections::HashMap;

use ferro_core::{AgentSession, ProjectStore, TaskItem, TaskStatus};

fn status_str(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAgentClaim {
    pub task_id: String,
    pub task_key: String,
    pub title: String,
    pub project_id: String,
    pub project_name: String,
    pub project_key: String,
    pub agent: String,
    pub agent_session: AgentSession,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentActivityEntry {
    pub seq: i64,
    pub change_id: String,
    pub task_id: String,
    pub task_key: String,
    pub task_title: String,
    pub project_id: String,
    pub project_name: String,
    pub at: i64,
    pub field: String,
    pub old_value: String,
    pub new_value: String,
    pub actor: String,
    pub outcome: String,
}

pub fn list_active_claims_from_store(store: &ProjectStore) -> Result<Vec<ActiveAgentClaim>, String> {
    let projects = store.projects(true).map_err(map_err)?;
    let proj_map: HashMap<String, (String, String)> = projects
        .into_iter()
        .map(|p| (p.id, (p.key, p.name)))
        .collect();
    let tasks = store.all_tasks().map_err(map_err)?;

    let claims = tasks
        .into_iter()
        .filter(|t| {
            t.archived_at.is_none()
                && matches!(t.agent_session, AgentSession::Working | AgentSession::Blocked)
        })
        .map(|t| {
            let (project_key, project_name) = proj_map
                .get(&t.project_id)
                .cloned()
                .unwrap_or_else(|| ("TASK".to_string(), String::new()));
            ActiveAgentClaim {
                task_key: format!("{project_key}-{}", t.number),
                task_id: t.id,
                title: t.title,
                project_id: t.project_id,
                project_name,
                project_key,
                agent: t.agent,
                agent_session: t.agent_session,
                status: status_str(t.status).to_string(),
            }
        })
        .collect();

    Ok(claims)
}

pub fn list_agent_activity_from_store(
    store: &ProjectStore,
    limit: u32,
    only_agents: bool,
) -> Result<Vec<AgentActivityEntry>, String> {
    let projects = store.projects(true).map_err(map_err)?;
    let proj_map: HashMap<String, (String, String)> = projects
        .into_iter()
        .map(|p| (p.id, (p.key, p.name)))
        .collect();
    let tasks = store.all_tasks().map_err(map_err)?;
    let task_map: HashMap<String, TaskItem> = tasks.into_iter().map(|t| (t.id.clone(), t)).collect();

    let capped_limit = limit.clamp(1, 200);
    // Fetch a bit extra when filtering by agent actors so we return a full page.
    let fetch_limit = if only_agents {
        (capped_limit.saturating_mul(4)).min(500)
    } else {
        capped_limit
    };
    let raw = store.recent_task_changes(fetch_limit).map_err(map_err)?;

    let mut out = Vec::new();
    for change in raw {
        if only_agents {
            let actor = change.actor.trim();
            if actor.is_empty() || actor.eq_ignore_ascii_case("ferro-board") {
                continue;
            }
        }
        let task = task_map.get(&change.task_id);
        let project_id = task.map(|t| t.project_id.clone()).unwrap_or_default();
        let (project_key, project_name) = proj_map
            .get(&project_id)
            .cloned()
            .unwrap_or_else(|| ("TASK".to_string(), String::new()));
        let task_key = task
            .map(|t| format!("{project_key}-{}", t.number))
            .unwrap_or_else(|| "TASK".to_string());
        let task_title = task.map(|t| t.title.clone()).unwrap_or_default();

        out.push(AgentActivityEntry {
            change_id: format!("t{}", change.seq),
            seq: change.seq,
            task_id: change.task_id,
            task_key,
            task_title,
            project_id,
            project_name,
            at: change.at,
            field: change.field,
            old_value: change.old_value,
            new_value: change.new_value,
            actor: change.actor,
            outcome: change.outcome,
        });
        if out.len() >= capped_limit as usize {
            break;
        }
    }

    Ok(out)
}

#[tauri::command]
pub fn list_active_agent_claims(state: State<'_, AppState>) -> Result<Vec<ActiveAgentClaim>, String> {
    list_active_claims_from_store(&state.store())
}

#[tauri::command]
pub fn list_agent_activity(
    state: State<'_, AppState>,
    limit: Option<u32>,
    only_agents: Option<bool>,
) -> Result<Vec<AgentActivityEntry>, String> {
    list_agent_activity_from_store(
        &state.store(),
        limit.unwrap_or(50),
        only_agents.unwrap_or(true),
    )
}

#[tauri::command]
pub fn release_agent_claim(state: State<'_, AppState>, task_id: String) -> Result<TaskItem, String> {
    state.store().release_task(task_id, None, None).map_err(map_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::TaskStatus;

    #[test]
    fn filters_agent_activity_and_releases_active_claims() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Alpha".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        // UI actor write
        store.set_actor("ferro-board");
        let t1 = store.create_task(todo.id, "Build MCP Hub".into(), false).unwrap();

        // External agent write + claim
        store.set_actor("claude");
        store.claim_task(t1.id.clone(), "claude".into(), None, false).unwrap();

        let claims = list_active_claims_from_store(&store).unwrap();
        assert_eq!(claims.len(), 1);
        assert_eq!(claims[0].agent, "claude");
        assert_eq!(claims[0].task_key, format!("{}-{}", proj.key, t1.number));

        let agent_only = list_agent_activity_from_store(&store, 20, true).unwrap();
        assert!(!agent_only.is_empty());
        assert!(agent_only.iter().all(|e| e.actor == "claude"));

        let all_activity = list_agent_activity_from_store(&store, 20, false).unwrap();
        assert!(all_activity.len() > agent_only.len());

        // Release claim
        store.release_task(t1.id, None, None).unwrap();
        assert!(list_active_claims_from_store(&store).unwrap().is_empty());
    }
}
