use tauri::State;
use uuid::Uuid;

use crate::automation::{
    self, AutomationLogEntry, AutomationRule, AutomationStoreData,
};
use crate::state::AppState;

#[tauri::command]
pub fn list_automation_rules(state: State<'_, AppState>) -> Result<Vec<AutomationRule>, String> {
    Ok(automation::load_automations(&state.automations_path())?.rules)
}

#[tauri::command]
pub fn upsert_automation_rule(
    state: State<'_, AppState>,
    mut rule: AutomationRule,
) -> Result<AutomationRule, String> {
    let path = state.automations_path();
    let mut data = automation::load_automations(&path)?;
    if rule.id.trim().is_empty() {
        rule.id = Uuid::new_v4().to_string();
    }
    if rule.name.trim().is_empty() {
        return Err("Automation rule name cannot be empty.".to_string());
    }
    if let Some(existing) = data.rules.iter_mut().find(|r| r.id == rule.id) {
        rule.last_run_at = existing.last_run_at;
        rule.run_count = existing.run_count;
        *existing = rule.clone();
    } else {
        data.rules.push(rule.clone());
    }
    automation::save_automations(&path, &data)?;
    Ok(rule)
}

#[tauri::command]
pub fn delete_automation_rule(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<(), String> {
    let path = state.automations_path();
    let mut data = automation::load_automations(&path)?;
    data.rules.retain(|r| r.id != rule_id);
    automation::save_automations(&path, &data)
}

#[tauri::command]
pub fn toggle_automation_rule(
    state: State<'_, AppState>,
    rule_id: String,
    enabled: bool,
) -> Result<AutomationRule, String> {
    let path = state.automations_path();
    let mut data = automation::load_automations(&path)?;
    let rule = data
        .rules
        .iter_mut()
        .find(|r| r.id == rule_id)
        .ok_or_else(|| format!("Automation rule '{rule_id}' not found."))?;
    rule.enabled = enabled;
    let updated = rule.clone();
    automation::save_automations(&path, &data)?;
    Ok(updated)
}

#[tauri::command]
pub fn list_automation_logs(state: State<'_, AppState>) -> Result<Vec<AutomationLogEntry>, String> {
    Ok(automation::load_automations(&state.automations_path())?.logs)
}

#[tauri::command]
pub fn clear_automation_logs(state: State<'_, AppState>) -> Result<(), String> {
    let path = state.automations_path();
    let mut data: AutomationStoreData = automation::load_automations(&path)?;
    data.logs.clear();
    automation::save_automations(&path, &data)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliHookTrustStatus {
    pub rule_id: String,
    pub hook_hash: String,
    pub trusted: bool,
}

fn extract_cli_spec(rule: &AutomationRule) -> Option<crate::safe_cli::CliHookSpec> {
    match &rule.action {
        crate::automation::AutomationAction::RunCliHook {
            program,
            args,
            cwd,
            timeout_secs,
        } => Some(crate::safe_cli::CliHookSpec {
            program: program.clone(),
            args: args.clone(),
            cwd: cwd.clone(),
            timeout_secs: *timeout_secs,
        }),
        _ => None,
    }
}

#[tauri::command]
pub fn get_cli_hook_trust_statuses(
    state: State<'_, AppState>,
) -> Result<Vec<CliHookTrustStatus>, String> {
    let data = automation::load_automations(&state.automations_path())?;
    let trust_path = crate::safe_cli::local_trust_store_path();
    let mut out = Vec::new();
    for rule in &data.rules {
        if let Some(spec) = extract_cli_spec(rule) {
            out.push(CliHookTrustStatus {
                rule_id: rule.id.clone(),
                hook_hash: crate::safe_cli::compute_cli_hook_hash(&spec),
                trusted: crate::safe_cli::is_hook_trusted(&trust_path, &spec),
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn trust_cli_hook_rule(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<CliHookTrustStatus, String> {
    let path = state.automations_path();
    let mut data = automation::load_automations(&path)?;
    let rule = data
        .rules
        .iter_mut()
        .find(|r| r.id == rule_id)
        .ok_or_else(|| format!("Automation rule '{rule_id}' not found."))?;
    let spec = extract_cli_spec(rule).ok_or_else(|| "Rule is not a CLI Hook.".to_string())?;
    let trust_path = crate::safe_cli::local_trust_store_path();
    let hash = crate::safe_cli::trust_hook(&trust_path, &spec)?;
    let _ = state
        .store()
        .record_cli_hook_trust(&hash, &rule.id, &spec.program);
    rule.enabled = true;
    automation::save_automations(&path, &data)?;
    Ok(CliHookTrustStatus {
        rule_id,
        hook_hash: hash,
        trusted: true,
    })
}

#[tauri::command]
pub fn revoke_cli_hook_trust(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<(), String> {
    let path = state.automations_path();
    let data = automation::load_automations(&path)?;
    let rule = data
        .rules
        .iter()
        .find(|r| r.id == rule_id)
        .ok_or_else(|| format!("Automation rule '{rule_id}' not found."))?;
    let spec = extract_cli_spec(rule).ok_or_else(|| "Rule is not a CLI Hook.".to_string())?;
    let trust_path = crate::safe_cli::local_trust_store_path();
    let hash = crate::safe_cli::revoke_hook_trust(&trust_path, &spec)?;
    let _ = state.store().remove_cli_hook_trust(&hash);
    Ok(())
}

#[tauri::command]
pub fn save_webhook_secret(secret_id: String, secret_value: String) -> Result<(), String> {
    crate::webhook::save_webhook_secret(&secret_id, &secret_value)
}

#[tauri::command]
pub fn delete_webhook_secret(secret_id: String) -> Result<(), String> {
    crate::webhook::delete_webhook_secret(&secret_id)
}

#[tauri::command]
pub async fn test_webhook_action(
    preset: crate::webhook::WebhookPreset,
    secret_id: String,
    chat_id: Option<String>,
    message_template: Option<String>,
    custom_json_template: Option<String>,
) -> Result<String, String> {
    let msg = message_template
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Ferro Board v1.3.0 webhook test OK!".to_string());
    crate::webhook::dispatch_webhook(
        preset,
        &secret_id,
        chat_id.as_deref(),
        &msg,
        custom_json_template.as_deref(),
    )
    .await
}
