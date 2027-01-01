use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use ferro_core::ProjectStore;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::util::{now_millis, read_json_or_default, write_json_atomic};

pub const DEFAULT_VAULT_ID: &str = "default";
pub const DEFAULT_VAULT_ICON: &str = "layers";
pub const DEFAULT_VAULT_ACCENT: &str = "#5856D6";
pub const VAULT_REGISTRY_FILENAME: &str = "vaults-registry.json";
pub const ACTIVE_VAULT_MARKER_FILENAME: &str = "active-vault.json";
pub const VAULT_DB_FILENAME: &str = "OpenBoard.sqlite";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub accent_color: String,
    pub root_dir: String,
    pub db_path: String,
    pub attachments_dir: String,
    pub backups_dir: String,
    pub last_opened_at: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VaultRegistryFile {
    pub active_vault_id: String,
    pub vaults: Vec<VaultEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfoDto {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub accent_color: String,
    pub root_dir: String,
    pub db_path: String,
    pub attachments_dir: String,
    pub backups_dir: String,
    pub last_opened_at: u64,
    pub is_active: bool,
    pub project_count: usize,
    pub open_task_count: usize,
    pub sync_enabled: bool,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSwitchedPayload {
    pub vault_id: String,
    pub name: String,
    pub icon: String,
    pub accent_color: String,
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActiveVaultMarker {
    vault_id: String,
    name: String,
    db_path: String,
    updated_at: u64,
}

/// Hot-swappable vault container backing Multi-Vaults (v1.2).
#[derive(Clone)]
pub struct VaultContext {
    pub vault_id: String,
    pub name: String,
    pub icon: String,
    pub accent_color: String,
    pub root_dir: PathBuf,
    pub db_path: PathBuf,
    pub attachments_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub store: Arc<ProjectStore>,
}

/// Owned snapshot copied out under a short read lock so guards never cross `.await` or I/O.
#[derive(Clone)]
pub struct VaultSnapshot {
    pub vault_id: String,
    pub name: String,
    pub icon: String,
    pub accent_color: String,
    pub root_dir: PathBuf,
    pub db_path: PathBuf,
    pub attachments_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub store: Arc<ProjectStore>,
}

pub type VaultHandle = Arc<RwLock<VaultContext>>;

impl VaultContext {
    pub fn new(vault_id: impl Into<String>, db_path: PathBuf, store: Arc<ProjectStore>) -> Self {
        let id = vault_id.into();
        let root_dir = db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        Self {
            vault_id: id,
            name: "Personal".to_string(),
            icon: DEFAULT_VAULT_ICON.to_string(),
            accent_color: DEFAULT_VAULT_ACCENT.to_string(),
            attachments_dir: root_dir.join("attachments"),
            backups_dir: root_dir.join("Backups"),
            root_dir,
            db_path,
            store,
        }
    }

    pub fn from_entry(entry: &VaultEntry, store: Arc<ProjectStore>) -> Self {
        let db_path = PathBuf::from(&entry.db_path);
        let root_dir = PathBuf::from(&entry.root_dir);
        Self {
            vault_id: entry.id.clone(),
            name: entry.name.clone(),
            icon: entry.icon.clone(),
            accent_color: entry.accent_color.clone(),
            attachments_dir: PathBuf::from(&entry.attachments_dir),
            backups_dir: PathBuf::from(&entry.backups_dir),
            root_dir,
            db_path,
            store,
        }
    }

    pub fn into_handle(self) -> VaultHandle {
        Arc::new(RwLock::new(self))
    }

    pub fn snapshot(&self) -> VaultSnapshot {
        VaultSnapshot {
            vault_id: self.vault_id.clone(),
            name: self.name.clone(),
            icon: self.icon.clone(),
            accent_color: self.accent_color.clone(),
            root_dir: self.root_dir.clone(),
            db_path: self.db_path.clone(),
            attachments_dir: self.attachments_dir.clone(),
            backups_dir: self.backups_dir.clone(),
            store: Arc::clone(&self.store),
        }
    }
}

/// Clones a `VaultSnapshot` and immediately drops the `RwLockReadGuard`.
pub fn snapshot_vault(handle: &VaultHandle) -> VaultSnapshot {
    let guard = handle.read().unwrap_or_else(|e| e.into_inner());
    guard.snapshot()
}

/// Clones the `Arc<ProjectStore>` and immediately drops the `RwLockReadGuard`.
pub fn clone_vault_store(handle: &VaultHandle) -> Arc<ProjectStore> {
    let guard = handle.read().unwrap_or_else(|e| e.into_inner());
    Arc::clone(&guard.store)
}

/// Atomically swaps the active vault context, dropping the write guard immediately.
pub fn swap_vault(handle: &VaultHandle, next: VaultContext) -> VaultSnapshot {
    let mut guard = handle.write().unwrap_or_else(|e| e.into_inner());
    let prev = guard.snapshot();
    *guard = next;
    prev
}

/// Returns the isolated OS keyring account key for a vault's E2E sync passphrase.
pub fn sync_keyring_account(vault_id: &str) -> String {
    if vault_id.is_empty() || vault_id == DEFAULT_VAULT_ID {
        "e2e-passphrase".to_string()
    } else {
        format!("e2e-passphrase::{vault_id}")
    }
}

pub fn make_vault_entry(
    id: impl Into<String>,
    name: impl Into<String>,
    icon: impl Into<String>,
    accent_color: impl Into<String>,
    db_path: &Path,
) -> VaultEntry {
    let root_dir = db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf();
    VaultEntry {
        id: id.into(),
        name: name.into(),
        icon: normalize_icon(&icon.into()),
        accent_color: normalize_accent(&accent_color.into()),
        root_dir: root_dir.to_string_lossy().into_owned(),
        db_path: db_path.to_string_lossy().into_owned(),
        attachments_dir: root_dir.join("attachments").to_string_lossy().into_owned(),
        backups_dir: root_dir.join("Backups").to_string_lossy().into_owned(),
        last_opened_at: now_millis(),
    }
}

pub fn new_vault_id() -> String {
    format!("vault-{}", Uuid::new_v4().simple())
}

pub fn normalize_icon(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() {
        DEFAULT_VAULT_ICON.to_string()
    } else {
        t.to_string()
    }
}

pub fn normalize_accent(raw: &str) -> String {
    let t = raw.trim();
    if t.starts_with('#') && (t.len() == 7 || t.len() == 4) && t[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        t.to_string()
    } else {
        DEFAULT_VAULT_ACCENT.to_string()
    }
}

pub fn load_or_init_registry(registry_path: &Path, default_db_path: &Path) -> Result<VaultRegistryFile, String> {
    let mut registry: VaultRegistryFile = read_json_or_default(registry_path).unwrap_or_default();
    if registry.vaults.is_empty() {
        let entry = make_vault_entry(
            DEFAULT_VAULT_ID,
            "Personal",
            DEFAULT_VAULT_ICON,
            DEFAULT_VAULT_ACCENT,
            default_db_path,
        );
        registry.active_vault_id = entry.id.clone();
        registry.vaults.push(entry);
        let _ = save_registry(registry_path, &registry);
    } else if !registry.vaults.iter().any(|v| v.id == registry.active_vault_id) {
        registry.active_vault_id = registry.vaults[0].id.clone();
        let _ = save_registry(registry_path, &registry);
    }
    Ok(registry)
}

pub fn save_registry(registry_path: &Path, registry: &VaultRegistryFile) -> Result<(), String> {
    write_json_atomic(registry_path, registry)
}

pub fn write_active_vault_marker(marker_path: &Path, entry: &VaultEntry) -> Result<(), String> {
    write_json_atomic(
        marker_path,
        &ActiveVaultMarker {
            vault_id: entry.id.clone(),
            name: entry.name.clone(),
            db_path: entry.db_path.clone(),
            updated_at: now_millis(),
        },
    )
}

pub fn active_vault_entry(registry: &VaultRegistryFile) -> VaultEntry {
    registry
        .vaults
        .iter()
        .find(|v| v.id == registry.active_vault_id)
        .or_else(|| registry.vaults.first())
        .cloned()
        .expect("vault registry always contains at least one entry")
}

/// Resolves the SQLite database path inside an existing folder.
/// Prefers `OpenBoard.sqlite` if present, otherwise `FerroBoard.sqlite`, otherwise defaults to `OpenBoard.sqlite`.
pub fn resolve_db_in_folder(folder: &Path) -> PathBuf {
    let ob = folder.join(VAULT_DB_FILENAME);
    if ob.exists() {
        return ob;
    }
    let fb = folder.join("FerroBoard.sqlite");
    if fb.exists() {
        return fb;
    }
    ob
}

pub fn read_vault_sync_enabled(root_dir: &Path) -> bool {
    let path = root_dir.join("sync-state.json");
    if !path.exists() {
        return false;
    }
    serde_json::from_slice::<serde_json::Value>(&std::fs::read(path).unwrap_or_default())
        .ok()
        .and_then(|v| v.get("enabled").and_then(|b| b.as_bool()))
        .unwrap_or(false)
}

pub fn build_vault_info(entry: &VaultEntry, active_id: &str, live_store: Option<&Arc<ProjectStore>>) -> VaultInfoDto {
    let is_active = entry.id == active_id;
    let db_path = Path::new(&entry.db_path);
    let exists = db_path.exists();
    let (project_count, open_task_count) = if let Some(store) = live_store {
        let projects = store.projects(false).unwrap_or_default();
        let open_tasks = store
            .all_tasks()
            .map(|list| list.into_iter().filter(|t| t.archived_at.is_none() && t.status != ferro_core::TaskStatus::Done).count())
            .unwrap_or(0);
        (projects.len(), open_tasks)
    } else if exists {
        // Quick read-only open to count projects/tasks without modifying WAL state.
        match ProjectStore::open(entry.db_path.clone()) {
            Ok(store) => {
                let p = store.projects(false).map(|v| v.len()).unwrap_or(0);
                let t = store
                    .all_tasks()
                    .map(|list| list.into_iter().filter(|t| t.archived_at.is_none() && t.status != ferro_core::TaskStatus::Done).count())
                    .unwrap_or(0);
                (p, t)
            }
            Err(_) => (0, 0),
        }
    } else {
        (0, 0)
    };

    VaultInfoDto {
        id: entry.id.clone(),
        name: entry.name.clone(),
        icon: entry.icon.clone(),
        accent_color: entry.accent_color.clone(),
        root_dir: entry.root_dir.clone(),
        db_path: entry.db_path.clone(),
        attachments_dir: entry.attachments_dir.clone(),
        backups_dir: entry.backups_dir.clone(),
        last_opened_at: entry.last_opened_at,
        is_active,
        project_count,
        open_task_count,
        sync_enabled: read_vault_sync_enabled(Path::new(&entry.root_dir)),
        exists,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_context_never_deadlocks_across_await_and_swap() {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .build()
            .unwrap();
        rt.block_on(async {
            let store_a = ProjectStore::open(":memory:".into()).unwrap();
            let store_b = ProjectStore::open(":memory:".into()).unwrap();
            let handle =
                VaultContext::new("default", PathBuf::from("default.sqlite"), store_a).into_handle();

            let snap_reader = {
                let h = Arc::clone(&handle);
                tokio::spawn(async move {
                    for _ in 0..10 {
                        let snap = snapshot_vault(&h);
                        tokio::task::yield_now().await;
                        let _ = snap.store.projects(true).unwrap();
                    }
                })
            };

            let swapper = {
                let h = Arc::clone(&handle);
                tokio::spawn(async move {
                    tokio::task::yield_now().await;
                    let prev = swap_vault(
                        &h,
                        VaultContext::new("work", PathBuf::from("work.sqlite"), store_b),
                    );
                    assert_eq!(prev.vault_id, "default");
                })
            };

            snap_reader.await.unwrap();
            swapper.await.unwrap();
            assert_eq!(snapshot_vault(&handle).vault_id, "work");
        });
    }

    #[test]
    fn vault_switch_wal_checkpoint_and_isolates_dbs_and_keyring() {
        let root = std::env::temp_dir().join(format!("ferro-vault-switch-{}", Uuid::new_v4()));
        let dir_a = root.join("vault-a");
        let dir_b = root.join("vault-b");
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();

        let db_a = dir_a.join(VAULT_DB_FILENAME);
        let db_b = dir_b.join(VAULT_DB_FILENAME);
        let reg_path = root.join(VAULT_REGISTRY_FILENAME);

        let mut reg = load_or_init_registry(&reg_path, &db_a).unwrap();
        assert_eq!(reg.vaults.len(), 1);
        assert_eq!(reg.active_vault_id, DEFAULT_VAULT_ID);

        let entry_b = make_vault_entry("vault-work", "Work", "briefcase", "#0EA5E9", &db_b);
        reg.vaults.push(entry_b.clone());
        save_registry(&reg_path, &reg).unwrap();

        let store_a = ProjectStore::open(db_a.to_string_lossy().into_owned()).unwrap();
        store_a.create_project("Personal Only".into()).unwrap();
        let handle = VaultContext::from_entry(&reg.vaults[0], Arc::clone(&store_a)).into_handle();

        // Simulate atomic switch: checkpoint old WAL before opening & swapping target.
        let old_snap = snapshot_vault(&handle);
        old_snap.store.wal_checkpoint_truncate().unwrap();
        let store_b = ProjectStore::open(db_b.to_string_lossy().into_owned()).unwrap();
        store_b.create_project("Work Only".into()).unwrap();
        let prev = swap_vault(&handle, VaultContext::from_entry(&entry_b, store_b));
        drop(prev.store);

        let active = snapshot_vault(&handle);
        assert_eq!(active.vault_id, "vault-work");
        let work_projects = active.store.projects(false).unwrap();
        assert_eq!(work_projects.len(), 1);
        assert_eq!(work_projects[0].name, "Work Only");

        // Verify vault A retained its isolated data cleanly after WAL checkpoint.
        let reopened_a = ProjectStore::open(db_a.to_string_lossy().into_owned()).unwrap();
        let personal_projects = reopened_a.projects(false).unwrap();
        assert_eq!(personal_projects.len(), 1);
        assert_eq!(personal_projects[0].name, "Personal Only");

        // Verify per-vault E2E sync keyring accounts are isolated.
        assert_eq!(sync_keyring_account(DEFAULT_VAULT_ID), "e2e-passphrase");
        assert_eq!(sync_keyring_account("vault-work"), "e2e-passphrase::vault-work");
        assert_ne!(
            sync_keyring_account("vault-work"),
            sync_keyring_account("vault-client")
        );

        drop(reopened_a);
        drop(active);
        drop(handle);
        drop(store_a);
        let _ = std::fs::remove_dir_all(&root);
    }
}
