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
