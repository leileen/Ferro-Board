use ferro_core::{AgentTelemetryEntry, FerroDomainEvent};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn report_agent_telemetry(
    state: State<'_, AppState>,
    agent_name: String,
    task_id: String,
    status: String,
    current_step: String,
) -> Result<AgentTelemetryEntry, String> {
    let store = state.vault_store();
    let entry = store
        .upsert_agent_telemetry(&agent_name, &task_id, &status, &current_step)
        .map_err(map_err)?;
    state.event_bus.publish(FerroDomainEvent::AgentRunStateChanged {
        agent_id: entry.agent_name.clone(),
        task_id: entry.task_id.clone(),
        status: entry.status.clone(),
        step_summary: entry.current_step.clone(),
    });
    Ok(entry)
}

#[tauri::command]
pub fn list_live_agent_telemetry(
    state: State<'_, AppState>,
    task_id: Option<String>,
) -> Result<Vec<AgentTelemetryEntry>, String> {
    let store = state.vault_store();
    store
        .list_agent_telemetry(task_id.as_deref())
        .map_err(map_err)
}

#[tauri::command]
pub fn clear_agent_telemetry(
    state: State<'_, AppState>,
    task_id: Option<String>,
) -> Result<(), String> {
    let store = state.vault_store();
    store
        .clear_agent_telemetry(task_id.as_deref())
        .map_err(map_err)
}

#[cfg(test)]
mod tests {
    use ferro_core::ProjectStore;

    #[test]
    fn telemetry_tracks_running_waiting_done_transitions() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let e1 = store
            .upsert_agent_telemetry("claude", "task-1", "running", "Scanning repository")
            .unwrap();
        assert_eq!(e1.status, "running");

        let e2 = store
            .upsert_agent_telemetry("claude", "task-1", "waiting", "Awaiting confirmation")
            .unwrap();
        assert_eq!(e2.status, "waiting");
        assert_eq!(e2.started_at, e1.started_at);

        let list = store.list_agent_telemetry(Some("task-1")).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].current_step, "Awaiting confirmation");

        store.clear_agent_telemetry(Some("task-1")).unwrap();
        assert!(store.list_agent_telemetry(Some("task-1")).unwrap().is_empty());
    }
}
