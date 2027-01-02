//! Stage 2 — Distributed Local-First Sync Engine v2 (HLC + Op-Log + Snapshot Bootstrap + Blobs + Conflict Copy).

pub mod blobs;
pub mod docs_conflict;
pub mod hlc;
pub mod oplog;
pub mod snapshot;

pub use docs_conflict::{DocSyncResult, apply_remote_doc_sync};
pub use hlc::{HlcClock, HlcTimestamp, MAX_CLOCK_DRIFT_MS};
pub use oplog::{
    OP_CREATE, OP_DELETE, RemoteSyncGuard, SyncApplyReport, SyncDeviceRecord, SyncOp, SyncOrigin,
    apply_remote_ops, compact_oplog, current_hlc, get_sync_device_by_token_hash,
    is_remote_sync_active, latest_sync_seq, list_sync_devices, pull_ops_since, record_local_op,
    revoke_sync_device, touch_sync_device, update_sync_cursor, update_sync_device_vaults,
    upsert_sync_device,
};
pub use snapshot::{DocHashEntry, VaultSnapshotBundle, export_vault_snapshot, import_vault_snapshot};

#[cfg(test)]
mod tests;
