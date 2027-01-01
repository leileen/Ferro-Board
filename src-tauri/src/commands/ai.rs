use std::path::Path;

use chrono::Local;
use ferro_core::{ArchitectCommitResult, ArchitectTaskDraft, PetChatMessageRecord};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::ai::architect::{self, ArchitectPlanPreview};
use crate::ai::keyring_store;
use crate::ai::pet_chat::{self, PetChatAction, PetChatReply};
use crate::ai::providers;
use crate::ai::{AiConnectionResult, AiKeyStatus, AiMessage, AiProviderId};
use crate::commands::map_err;
use crate::docs_hub;
use crate::state::AppState;
use crate::util::emit_state_changed;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProvidersOverview {
    pub enabled: bool,
    pub active_provider: String,
    pub active_base_url: String,
    pub active_model: String,
    pub keys: Vec<AiKeyStatus>,
}

#[tauri::command]
pub fn get_ai_provider_status(state: State<'_, AppState>) -> AiProvidersOverview {
    let cfg = state
        .settings
        .read()
        .map(|g| g.local_ai.clone())
        .unwrap_or_default();
    let keys = AiProviderId::all()
        .iter()
        .copied()
        .filter(|p| p.is_cloud())
        .map(keyring_store::get_api_key_status)
        .collect();
    AiProvidersOverview {
        enabled: cfg.enabled,
        active_provider: cfg.provider,
        active_base_url: cfg.base_url,
        active_model: cfg.model,
        keys,
    }
}

#[tauri::command]
pub fn save_ai_api_key(provider: AiProviderId, api_key: String) -> Result<AiKeyStatus, String> {
    keyring_store::set_api_key(provider, &api_key)
}

#[tauri::command]
pub fn delete_ai_api_key(provider: AiProviderId) -> Result<(), String> {
    keyring_store::delete_api_key(provider)
}

#[tauri::command]
pub async fn test_ai_provider(
    provider: AiProviderId,
    base_url: Option<String>,
    model: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<AiConnectionResult, String> {
    providers::test_provider_connection(
        provider,
        base_url.as_deref(),
        model.as_deref(),
        timeout_secs.unwrap_or(30),
    )
    .await
}

#[tauri::command]
pub fn pet_chat_history(state: State<'_, AppState>, limit: Option<usize>) -> Result<Vec<PetChatMessageRecord>, String> {
    state.store().list_pet_chat_history(limit.unwrap_or(50)).map_err(map_err)
}

#[tauri::command]
pub fn pet_chat_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.store().clear_pet_chat_history().map_err(map_err)
}

#[tauri::command]
pub async fn pet_chat_send(
    state: State<'_, AppState>,
    message: String,
    project_id: Option<String>,
) -> Result<PetChatReply, String> {
    let clean = message.trim().to_string();
    if clean.is_empty() {
        return Err("Message cannot be empty.".to_string());
    }
    let snap = state.vault_snapshot();
    let _ = snap.store.append_pet_chat_message("user", "user", &clean, None);

    let (ai_cfg, locale) = state
        .settings
        .read()
        .map(|g| (g.local_ai.clone(), g.locale.clone()))
        .unwrap_or_default();

    let lower = clean.to_ascii_lowercase();
    let is_slash_or_quick = lower.starts_with("/task ")
        || lower.starts_with("tạo task ")
        || lower.starts_with("create task ")
        || lower.starts_with("add task ");

    let reply = if ai_cfg.enabled && !is_slash_or_quick {
        let provider = AiProviderId::parse(&ai_cfg.provider).unwrap_or(AiProviderId::Ollama);
        let context = pet_chat::build_vault_context(&snap.store, &snap.name, project_id.as_deref());
        let lang_hint = if locale == "vi" {
            "Reply concisely in Vietnamese."
        } else {
            "Reply concisely in English."
        };
        let sys = format!(
            "You are Ferro, a warm, concise desktop productivity companion inside Ferro Board. {lang_hint}\n\
Use this live Vault context to answer accurately:\n{context}"
        );
        let msgs = vec![
            AiMessage { role: "system".to_string(), content: sys },
            AiMessage { role: "user".to_string(), content: clean.clone() },
        ];
        match providers::complete_chat(
            provider,
            Some(&ai_cfg.base_url),
            &ai_cfg.model,
            &msgs,
            ai_cfg.timeout_secs.clamp(5, 120),
            false,
        )
        .await
        {
            Ok(text) => PetChatReply {
                reply: text.trim().to_string(),
                source: "ai".to_string(),
                action: None,
            },
            Err(err) => {
                let mut fb = pet_chat::try_local_intent(&snap.store, &clean, &locale);
                fb.reply = format!("{}\n\n(AI fallback: {err})", fb.reply);
                fb
            }
        }
    } else {
        pet_chat::try_local_intent(&snap.store, &clean, &locale)
    };

    let action_json = reply
        .action
        .as_ref()
        .and_then(|a| serde_json::to_string(a).ok());
    let _ = snap
        .store
        .append_pet_chat_message("assistant", &reply.source, &reply.reply, action_json.as_deref());

    Ok(reply)
}

#[tauri::command]
pub fn pet_chat_execute_action(
    app: AppHandle,
    state: State<'_, AppState>,
    action: PetChatAction,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let store = state.store();
    match action.kind.as_str() {
        "create_task" => {
            let title = action
                .payload
                .get("title")
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Task title is missing.".to_string())?;
            let projects = store.projects(false).map_err(map_err)?;
            let proj = if let Some(pid) = project_id.as_deref().filter(|s| !s.is_empty()) {
                projects.into_iter().find(|p| p.id == pid)
            } else {
                projects.into_iter().next()
            }
            .ok_or_else(|| "No active project found.".to_string())?;
            let lanes = store.lanes(proj.id.clone()).map_err(map_err)?;
            let lane = lanes
                .iter()
                .find(|l| l.status == ferro_core::TaskStatus::Todo)
                .or_else(|| lanes.first())
                .ok_or_else(|| "Project has no lanes.".to_string())?;
            let mut task = store
                .create_task(lane.id.clone(), title.to_string(), false)
                .map_err(map_err)?;
            if let Some(due) = action.payload.get("dueDate").and_then(serde_json::Value::as_str) {
                task.due_date = Some(due.to_string());
                task = store.update_task(task).map_err(map_err)?;
            }
            emit_state_changed(&app, &store, "pet-chat", "task_created");
            Ok(serde_json::json!({ "ok": true, "taskId": task.id, "title": task.title }))
        }
        "start_focus" => {
            let task_id = action
                .payload
                .get("taskId")
                .and_then(serde_json::Value::as_str)
                .map(str::to_string);
            let minutes = action
                .payload
                .get("minutes")
                .and_then(serde_json::Value::as_u64)
                .map(|m| m as u32);
            state.event_bus.publish(ferro_core::FerroDomainEvent::FocusControlRequested {
                action: "start".to_string(),
                task_id: task_id.clone(),
                minutes,
            });
            Ok(serde_json::json!({ "ok": true, "taskId": task_id, "minutes": minutes }))
        }
        other => Err(format!("Unsupported Pet Chat action: {other}")),
    }
}

#[tauri::command]
pub async fn ai_architect_generate_plan(
    state: State<'_, AppState>,
    project_id: String,
    source_kind: String, // "doc" | "spec"
    doc_rel_path: Option<String>,
    raw_spec: Option<String>,
) -> Result<ArchitectPlanPreview, String> {
    let ai_cfg = state
        .settings
        .read()
        .map(|g| g.local_ai.clone())
        .unwrap_or_default();
    if !ai_cfg.enabled {
        return Err("AI Provider is currently disabled. Enable Local AI or a BYOK API key in Settings → AI & Providers.".to_string());
    }

    let (source_text, source_summary) = if source_kind == "doc" {
        let rel = doc_rel_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Select a markdown document first.".to_string())?;
        let link = state
            .store()
            .get_doc_link(&project_id)
            .map_err(map_err)?
            .ok_or_else(|| "Project has no linked Docs Hub directory.".to_string())?;
        let full = docs_hub::resolve_safe_doc_path(Path::new(&link.docs_dir), rel)?;
        let content = std::fs::read_to_string(&full)
            .map_err(|e| format!("Failed to read document {rel}: {e}"))?;
        let capped: String = content.chars().take(12_000).collect();
        (capped, rel.to_string())
    } else {
        let spec = raw_spec.unwrap_or_default();
        if spec.trim().is_empty() {
            return Err("Paste a specification or PRD description first.".to_string());
        }
        (spec.chars().take(12_000).collect(), "Pasted Spec".to_string())
    };

    let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
    let provider = AiProviderId::parse(&ai_cfg.provider).unwrap_or(AiProviderId::Ollama);
    let msgs = vec![
        AiMessage {
            role: "system".to_string(),
            content: architect::architect_system_prompt(&today),
        },
        AiMessage {
            role: "user".to_string(),
            content: format!("Specification ({source_summary}):\n\n{source_text}"),
        },
    ];

    let raw = providers::complete_chat(
        provider,
        Some(&ai_cfg.base_url),
        &ai_cfg.model,
        &msgs,
        ai_cfg.timeout_secs.clamp(15, 180),
        true,
    )
    .await?;

    architect::parse_and_validate_plan(&raw, &source_summary)
}

#[tauri::command]
pub fn ai_architect_commit_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    epic_title: String,
    tasks: Vec<ArchitectTaskDraft>,
    doc_rel_path: Option<String>,
    insert_backlinks: bool,
) -> Result<ArchitectCommitResult, String> {
    let store = state.store();
    let docs_root_buf = if insert_backlinks {
        store
            .get_doc_link(&project_id)
            .ok()
            .flatten()
            .map(|l| std::path::PathBuf::from(l.docs_dir))
    } else {
        None
    };

    let result = architect::commit_plan_with_optional_backlinks(
        &store,
        &project_id,
        &epic_title,
        &tasks,
        docs_root_buf.as_deref(),
        doc_rel_path.as_deref(),
        insert_backlinks,
        &state.docs_write_guard,
    )?;

    emit_state_changed(&app, &store, "ai-architect", "plan_committed");
    Ok(result)
}

#[tauri::command]
pub fn ai_architect_undo_commit(
    app: AppHandle,
    state: State<'_, AppState>,
    task_ids: Vec<String>,
) -> Result<usize, String> {
    let store = state.store();
    let removed = store.undo_architect_graph_tx(&task_ids).map_err(map_err)?;
    emit_state_changed(&app, &store, "ai-architect", "plan_undone");
    Ok(removed)
}
