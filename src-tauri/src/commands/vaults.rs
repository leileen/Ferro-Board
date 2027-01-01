use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use ferro_core::connector::app::ConnectorHub;
use ferro_core::{FerroDomainEvent, ProjectStore};
use tauri::{AppHandle, Emitter, State};

use crate::state::AppState;
use crate::vault::{
    self, VaultContext, VaultInfoDto, VaultSwitchedPayload, build_vault_info, make_vault_entry,
    new_vault_id, normalize_accent, normalize_icon, resolve_db_in_folder, save_registry,
    snapshot_vault, swap_vault, write_active_vault_marker,
};

#[tauri::command]
pub fn list_vaults(state: State<'_, AppState>) -> Result<Vec<VaultInfoDto>, String> {
    let snap = state.vault_snapshot();
    let entries = {
        let reg = state.registry.read().unwrap_or_else(|e| e.into_inner());
        reg.vaults.clone()
    };
    let mut list = Vec::with_capacity(entries.len());
    for entry in &entries {
        let live = if entry.id == snap.vault_id {
            Some(&snap.store)
        } else {
            None
        };
        list.push(build_vault_info(entry, &snap.vault_id, live));
    }
    Ok(list)
}

#[tauri::command]
pub fn get_active_vault(state: State<'_, AppState>) -> Result<VaultInfoDto, String> {
    let snap = state.vault_snapshot();
    let entry = {
        let reg = state.registry.read().unwrap_or_else(|e| e.into_inner());
        reg.vaults
            .iter()
            .find(|v| v.id == snap.vault_id)
            .cloned()
            .ok_or_else(|| "Active vault not found in registry.".to_string())?
    };
    Ok(build_vault_info(&entry, &snap.vault_id, Some(&snap.store)))
}

#[tauri::command]
pub fn create_vault(
    state: State<'_, AppState>,
    name: String,
    icon: Option<String>,
    accent_color: Option<String>,
    root_dir: Option<String>,
) -> Result<VaultInfoDto, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Vault name cannot be empty.".to_string());
    }

    let id = new_vault_id();
    let dir = match root_dir.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        Some(custom) => PathBuf::from(custom),
        None => state.global_root_dir.join("vaults").join(&id),
    };
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create vault directory {}: {e}", dir.display()))?;

    let db_path = dir.join(vault::VAULT_DB_FILENAME);
    let store = ProjectStore::open(db_path.to_string_lossy().into_owned())
        .map_err(|e| format!("Failed to initialize vault database: {e}"))?;
    let _ = store.wal_checkpoint_truncate();
    drop(store);

    let entry = make_vault_entry(
        id,
        clean_name,
        icon.as_deref().unwrap_or(vault::DEFAULT_VAULT_ICON),
        accent_color.as_deref().unwrap_or(vault::DEFAULT_VAULT_ACCENT),
        &db_path,
    );

    let active_id = state.active_vault_id();
    {
        let mut reg = state.registry.write().unwrap_or_else(|e| e.into_inner());
        reg.vaults.push(entry.clone());
        save_registry(&state.registry_path, &reg)?;
    }

    Ok(build_vault_info(&entry, &active_id, None))
}

#[tauri::command]
pub fn open_existing_vault(
    state: State<'_, AppState>,
    folder_path: String,
    name: Option<String>,
    icon: Option<String>,
    accent_color: Option<String>,
) -> Result<VaultInfoDto, String> {
    let folder = PathBuf::from(folder_path.trim());
    if !folder.exists() || !folder.is_dir() {
        return Err("Selected vault folder does not exist.".to_string());
    }
    let db_path = resolve_db_in_folder(&folder);
    let db_path_str = db_path.to_string_lossy().into_owned();
    let active_id = state.active_vault_id();

    // Reuse existing entry if already registered for the same database path.
    let existing = {
        let reg = state.registry.read().unwrap_or_else(|e| e.into_inner());
        reg.vaults
            .iter()
            .find(|v| PathBuf::from(&v.db_path) == db_path)
            .cloned()
    };
    if let Some(entry) = existing {
        return Ok(build_vault_info(&entry, &active_id, None));
    }

    let store = ProjectStore::open(db_path_str)
        .map_err(|e| format!("Failed to open vault database: {e}"))?;
    let _ = store.wal_checkpoint_truncate();
    drop(store);

    let inferred_name = name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            folder
                .file_name()
                .and_then(|n| n.to_str())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "Imported Vault".to_string());

    let entry = make_vault_entry(
        new_vault_id(),
        inferred_name,
        icon.as_deref().unwrap_or("folder"),
        accent_color.as_deref().unwrap_or(vault::DEFAULT_VAULT_ACCENT),
        &db_path,
    );

    {
        let mut reg = state.registry.write().unwrap_or_else(|e| e.into_inner());
        reg.vaults.push(entry.clone());
        save_registry(&state.registry_path, &reg)?;
    }

    Ok(build_vault_info(&entry, &active_id, None))
}

#[tauri::command]
pub fn update_vault(
    state: State<'_, AppState>,
    id: String,
    name: String,
    icon: String,
    accent_color: String,
) -> Result<VaultInfoDto, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Vault name cannot be empty.".to_string());
    }
    let clean_icon = normalize_icon(&icon);
    let clean_accent = normalize_accent(&accent_color);

    let updated = {
        let mut reg = state.registry.write().unwrap_or_else(|e| e.into_inner());
        let entry = reg
            .vaults
            .iter_mut()
            .find(|v| v.id == id)
            .ok_or_else(|| format!("Vault '{id}' not found."))?;
        entry.name = clean_name.to_string();
        entry.icon = clean_icon.clone();
        entry.accent_color = clean_accent.clone();
        let cloned = entry.clone();
        save_registry(&state.registry_path, &reg)?;
        cloned
    };

    let active_snap = state.vault_snapshot();
    if active_snap.vault_id == id {
        {
            let mut guard = state.vault.write().unwrap_or_else(|e| e.into_inner());
            guard.name = clean_name.to_string();
            guard.icon = clean_icon;
            guard.accent_color = clean_accent;
        }
        let _ = write_active_vault_marker(&state.active_vault_marker_path(), &updated);
        let live = state.store();
        return Ok(build_vault_info(&updated, &active_snap.vault_id, Some(&live)));
    }

    Ok(build_vault_info(&updated, &active_snap.vault_id, None))
}

#[tauri::command]
pub fn remove_vault(
    state: State<'_, AppState>,
    id: String,
    delete_files: Option<bool>,
) -> Result<(), String> {
    let active_id = state.active_vault_id();
    if id == active_id {
        return Err("Cannot remove the currently active Vault. Switch to another Vault first.".to_string());
    }

    let removed = {
        let mut reg = state.registry.write().unwrap_or_else(|e| e.into_inner());
        if reg.vaults.len() <= 1 {
            return Err("At least one Vault must remain registered.".to_string());
        }
        let idx = reg
            .vaults
            .iter()
            .position(|v| v.id == id)
            .ok_or_else(|| format!("Vault '{id}' not found."))?;
        let entry = reg.vaults.remove(idx);
        save_registry(&state.registry_path, &reg)?;
        entry
    };

    if delete_files.unwrap_or(false) {
        let root = PathBuf::from(&removed.root_dir);
        // Safety guard: never delete the global app data root directory.
        if root != state.global_root_dir && root.exists() {
            let _ = std::fs::remove_dir_all(&root);
        }
    }

    Ok(())
}

/// Atomically hot-swaps the active Vault with zero lock guards held across `.await` or disk I/O.
#[tauri::command]
pub async fn switch_vault(
    app: AppHandle,
    state: State<'_, AppState>,
    vault_id: String,
) -> Result<VaultSwitchedPayload, String> {
    // 1. Look up target VaultEntry in registry (guard dropped immediately).
    let mut target_entry = {
        let reg = state.registry.read().unwrap_or_else(|e| e.into_inner());
        reg.vaults
            .iter()
            .find(|v| v.id == vault_id)
            .cloned()
            .ok_or_else(|| format!("Vault '{vault_id}' not found."))?
    };

    let old_snap = snapshot_vault(&state.vault);
    if old_snap.vault_id == target_entry.id {
        return Ok(VaultSwitchedPayload {
            vault_id: old_snap.vault_id,
            name: old_snap.name,
            icon: old_snap.icon,
            accent_color: old_snap.accent_color,
            db_path: old_snap.db_path.to_string_lossy().into_owned(),
        });
    }

    // 2. Flush pending hard deletes & stop any running timers on old vault.
    let pending_deletes: Vec<String> = {
        let mut guard = state
            .pending_hard_deletes
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        guard.drain().collect()
    };
    for id in pending_deletes {
        let _ = old_snap.store.delete_task(id);
    }
    let _ = old_snap.store.stop_all_running_timers();

    // 3. Pause background workers, stop Docs watcher, and stop old ConnectorHub.
    state.background_paused.store(true, Ordering::SeqCst);
    if let Ok(mut stop_opt) = state.docs_watcher_stop.lock()
        && let Some(flag) = stop_opt.take()
    {
        flag.store(true, Ordering::Relaxed);
    }
    let old_connectors = state.connectors();
    old_connectors.stop();

    // 4. Checkpoint old vault WAL cleanly on blocking thread (zero locks held).
    let old_store_for_ckpt = Arc::clone(&old_snap.store);
    let _ = tauri::async_runtime::spawn_blocking(move || old_store_for_ckpt.wal_checkpoint_truncate())
        .await;

    // 5. Open target Vault SQLite database & run migrations + ferro_* extensions.
    let target_db_path = target_entry.db_path.clone();
    let open_res = tauri::async_runtime::spawn_blocking(move || {
        let store = ProjectStore::open(target_db_path.clone()).map_err(|e| e.to_string())?;
        store.set_actor("ferro-board");
        let connectors = ConnectorHub::new(Arc::clone(&store), target_db_path);
        Ok::<_, String>((store, connectors))
    })
    .await
    .map_err(|e| {
        state.background_paused.store(false, Ordering::SeqCst);
        format!("Vault switch worker failed: {e}")
    })?;

    let (new_store, new_connectors) = match open_res {
        Ok(pair) => pair,
        Err(err) => {
            // Re-enable old services safely if target DB fails to open.
            old_connectors.start();
            state.background_paused.store(false, Ordering::SeqCst);
            return Err(err);
        }
    };

    // 6. Atomically swap VaultContext & ConnectorHub (microsecond write lock, immediately dropped).
    target_entry.last_opened_at = crate::util::now_millis();
    let new_ctx = VaultContext::from_entry(&target_entry, new_store);
    let prev_ctx = swap_vault(&state.vault, new_ctx);
    let _prev_connectors = state.swap_connectors(Arc::clone(&new_connectors));
    // Drop previous store & connector refs so old SQLite file handles close cleanly.
    drop(prev_ctx.store);
    drop(old_connectors);
    drop(old_snap);
    new_connectors.start();

    // 7. Persist active_vault_id in registry and update MCP Hub context marker.
    {
        let mut reg = state.registry.write().unwrap_or_else(|e| e.into_inner());
        reg.active_vault_id = target_entry.id.clone();
        if let Some(item) = reg.vaults.iter_mut().find(|v| v.id == target_entry.id) {
            item.last_opened_at = target_entry.last_opened_at;
        }
        let _ = save_registry(&state.registry_path, &reg);
    }
    {
        let mut mcp_vault = state
            .active_mcp_vault_id
            .write()
            .unwrap_or_else(|e| e.into_inner());
        *mcp_vault = target_entry.id.clone();
    }
    let _ = write_active_vault_marker(&state.active_vault_marker_path(), &target_entry);

    // 8. Cancel pending MCP Pet asks for old vault, update bridge metadata, and drain new vault queue.
    state
        .mcp_bridge
        .cancel_all_pending_asks("cancelled_vault_switched", &state.event_bus);
    state
        .mcp_bridge
        .update_bridge_metadata(&target_entry.id, &target_entry.db_path);
    crate::mcp_bridge::drain_offline_pet_queue(&state.store(), &target_entry.id, &state.event_bus);

    if let Ok(mut guard) = state.docs_write_guard.lock() {
        guard.clear();
    }
    state.background_paused.store(false, Ordering::SeqCst);

    // 9. Publish DomainEvent & broadcast `ferro:vault-switched` to ALL windows.
    let payload = VaultSwitchedPayload {
        vault_id: target_entry.id.clone(),
        name: target_entry.name.clone(),
        icon: target_entry.icon.clone(),
        accent_color: target_entry.accent_color.clone(),
        db_path: target_entry.db_path.clone(),
    };
    state.event_bus.publish(FerroDomainEvent::VaultSwitched {
        vault_id: target_entry.id,
    });
    let _ = app.emit("ferro:vault-switched", &payload);

    Ok(payload)
}
