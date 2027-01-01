use ferro_core::{AgentRunRecord, AgentStepRecord, FerroDomainEvent, TaskStatus};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::commands::map_err;
use crate::git_binding;
use crate::mcp_bridge::{PendingPetAskInfo, PetAskReply};
use crate::state::AppState;
use crate::util::emit_state_changed;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunDetailDto {
    pub run: AgentRunRecord,
    pub steps: Vec<AgentStepRecord>,
    pub task_title: Option<String>,
    pub task_code: Option<String>,
    pub git_diff: String,
    pub diff_source: String, // "local_git" | "snapshot" | "empty"
}

#[tauri::command]
pub fn list_agent_runs(
    state: State<'_, AppState>,
    status_filter: Option<String>,
) -> Result<Vec<AgentRunRecord>, String> {
    state
        .store()
        .list_agent_runs(status_filter.as_deref())
        .map_err(map_err)
}

#[tauri::command]
pub async fn get_agent_run_detail(
    state: State<'_, AppState>,
    run_id: String,
) -> Result<AgentRunDetailDto, String> {
    let store = state.store();
    let run = store
        .get_agent_run(&run_id)
        .map_err(map_err)?
        .ok_or_else(|| format!("Agent run '{run_id}' not found."))?;
    let steps = store.list_agent_steps(&run_id).map_err(map_err)?;

    let mut task_title = None;
    let mut task_code = None;
    let mut repo_path = run.repo_path.clone();
    if let Some(ref tid) = run.task_id
        && let Ok(Some(task)) = store.task(tid.clone())
    {
        task_title = Some(task.title.clone());
        if let Ok(projects) = store.projects(true)
            && let Some(proj) = projects.into_iter().find(|p| p.id == task.project_id)
        {
            task_code = Some(format!("{}-{}", proj.key, task.number));
            if repo_path.as_deref().is_none_or(|s| s.trim().is_empty())
                && let Ok(Some(cfg)) = store.get_git_link_config(&proj.id)
                && !cfg.repo_path.trim().is_empty()
            {
                repo_path = Some(cfg.repo_path);
            }
        }
    }

    let mut git_diff = run.diff_snapshot.clone();
    let mut diff_source = if git_diff.trim().is_empty() {
        "empty".to_string()
    } else {
        "snapshot".to_string()
    };

    if git_diff.trim().is_empty()
        && let Some(rp) = repo_path.filter(|s| !s.trim().is_empty())
        && let Ok(live_diff) =
            git_binding::read_local_git_diff(rp, run.branch_name.clone()).await
        && !live_diff.trim().is_empty()
    {
        git_diff = live_diff;
        diff_source = "local_git".to_string();
    }

    Ok(AgentRunDetailDto {
        run,
        steps,
        task_title,
        task_code,
        git_diff,
        diff_source,
    })
}

#[tauri::command]
pub fn approve_agent_run(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    note: Option<String>,
) -> Result<AgentRunRecord, String> {
    let store = state.store();
    let vault_id = state.active_vault_id();
    let updated = store
        .update_agent_run_review(
            &run_id,
            "approved",
            None,
            None,
            None,
            note.as_deref().or(Some("Approved in Mission Control.")),
            Some(100),
        )
        .map_err(map_err)?;

    let _ = store.add_agent_step(
        &run_id,
        "Human review: Approved",
        note.as_deref().unwrap_or("Moved linked task to Done."),
        "done",
        Some(100),
    );

    if let Some(ref tid) = updated.task_id
        && let Ok(moved) = store.set_task_status(tid.clone(), TaskStatus::Done)
    {
        crate::automation::dispatch_for_app(
            &app,
            &state,
            crate::automation::AutomationEvent::TaskMovedToLane { task: moved },
        );
    }

    state.event_bus.publish(FerroDomainEvent::AgentRunUpdated {
        vault_id,
        run_id,
        task_id: updated.task_id.clone(),
        status: "approved".to_string(),
    });
    emit_state_changed(&app, &store, "mission-control", "agent_approved");
    Ok(updated)
}

#[tauri::command]
pub fn request_agent_changes(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    feedback: String,
) -> Result<AgentRunRecord, String> {
    let clean = feedback.trim();
    if clean.is_empty() {
        return Err("Feedback cannot be empty when requesting changes.".to_string());
    }
    let store = state.store();
    let vault_id = state.active_vault_id();
    let updated = store
        .update_agent_run_review(
            &run_id,
            "changes_requested",
            None,
            None,
            None,
            Some(clean),
            None,
        )
        .map_err(map_err)?;
    let _ = store.add_agent_step(
        &run_id,
        "Human review: Changes requested",
        clean,
        "waiting_user",
        None,
    );
    if let Some(ref tid) = updated.task_id {
        let _ = store.set_task_status(tid.clone(), TaskStatus::Doing);
    }
    state.event_bus.publish(FerroDomainEvent::AgentRunUpdated {
        vault_id,
        run_id,
        task_id: updated.task_id.clone(),
        status: "changes_requested".to_string(),
    });
    emit_state_changed(&app, &store, "mission-control", "agent_changes_requested");
    Ok(updated)
}

#[tauri::command]
pub fn list_pending_pet_asks(state: State<'_, AppState>) -> Vec<PendingPetAskInfo> {
    state.mcp_bridge.list_pending_asks()
}

#[tauri::command]
pub fn answer_pet_ask(
    state: State<'_, AppState>,
    ask_id: String,
    answer: Option<String>,
    dismissed: Option<bool>,
) -> bool {
    let status = if dismissed.unwrap_or(false) {
        "dismissed"
    } else {
        "answered"
    };
    let ok = state.mcp_bridge.resolve_ask(
        &ask_id,
        PetAskReply {
            status: status.to_string(),
            answer: if dismissed.unwrap_or(false) {
                None
            } else {
                answer
            },
        },
    );
    if ok {
        state.event_bus.publish(FerroDomainEvent::PetAskResolved {
            ask_id,
            status: status.to_string(),
        });
    }
    ok
}
