use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use ferro_core::ProjectStore;

/// Hot-swappable vault container preparing Ferro Board for Multi-Vaults (v1.2).
#[derive(Clone)]
pub struct VaultContext {
    pub vault_id: String,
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
    pub root_dir: PathBuf,
    pub db_path: PathBuf,
    pub attachments_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub store: Arc<ProjectStore>,
}

pub type VaultHandle = Arc<RwLock<VaultContext>>;

impl VaultContext {
    pub fn new(vault_id: impl Into<String>, db_path: PathBuf, store: Arc<ProjectStore>) -> Self {
        let root_dir = db_path
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .to_path_buf();
        Self {
            vault_id: vault_id.into(),
            attachments_dir: root_dir.join("attachments"),
            backups_dir: root_dir.join("Backups"),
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
#[allow(dead_code)]
pub fn swap_vault(handle: &VaultHandle, next: VaultContext) -> VaultSnapshot {
    let mut guard = handle.write().unwrap_or_else(|e| e.into_inner());
    let prev = guard.snapshot();
    *guard = next;
    prev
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

            // Clone snapshot before .await so no lock guard crosses await points.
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
}
