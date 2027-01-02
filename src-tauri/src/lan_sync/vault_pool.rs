//! Independent Vault Pool Resolver for LAN Sync Hub.
//! Opens requested Vault DBs (`WAL`, `busy_timeout = 5000ms`) even when the UI is viewing another Vault.
//! Never holds `RwLock` guards across `.await`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use ferro_core::ProjectStore;

use crate::vault::{VaultEntry, VaultHandle, VaultRegistryFile, snapshot_vault};

pub struct ResolvedVault {
    pub vault_id: String,
    pub root_dir: PathBuf,
    pub store: Arc<ProjectStore>,
    pub is_active_ui_vault: bool,
}

pub struct VaultPoolResolver {
    active_vault: VaultHandle,
    registry: Arc<RwLock<VaultRegistryFile>>,
    cache: Mutex<HashMap<String, (PathBuf, Arc<ProjectStore>)>>,
}

impl VaultPoolResolver {
    pub fn new(active_vault: VaultHandle, registry: Arc<RwLock<VaultRegistryFile>>) -> Self {
        Self {
            active_vault,
            registry,
            cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn resolve(&self, vault_id: &str) -> Result<ResolvedVault, String> {
        // Short read lock: immediately copy snapshot and drop guard.
        let active = snapshot_vault(&self.active_vault);
        if active.vault_id == vault_id {
            return Ok(ResolvedVault {
                vault_id: active.vault_id,
                root_dir: active.root_dir,
                store: active.store,
                is_active_ui_vault: true,
            });
        }

        // Look up entry from registry under a short read lock (never held across I/O or .await).
        let entry: VaultEntry = {
            let guard = self.registry.read().unwrap_or_else(|e| e.into_inner());
            guard
                .vaults
                .iter()
                .find(|v| v.id == vault_id)
                .cloned()
                .ok_or_else(|| format!("Vault '{vault_id}' not found."))?
        };
        let root_dir = PathBuf::from(&entry.root_dir);
        let db_path = PathBuf::from(&entry.db_path);

        if let Some((cached_path, store)) = self
            .cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(vault_id)
            .cloned()
            && cached_path == db_path
        {
            return Ok(ResolvedVault {
                vault_id: entry.id,
                root_dir,
                store,
                is_active_ui_vault: false,
            });
        }

        let store = ProjectStore::open(entry.db_path.clone())
            .map_err(|e| format!("Failed to open vault '{vault_id}': {e}"))?;
        self.cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(vault_id.to_string(), (db_path, Arc::clone(&store)));

        Ok(ResolvedVault {
            vault_id: entry.id,
            root_dir,
            store,
            is_active_ui_vault: false,
        })
    }

    pub fn list_vault_ids(&self) -> Vec<String> {
        let guard = self.registry.read().unwrap_or_else(|e| e.into_inner());
        guard.vaults.iter().map(|v| v.id.clone()).collect()
    }
}
