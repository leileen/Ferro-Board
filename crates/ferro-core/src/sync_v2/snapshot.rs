//! Snapshot Bootstrap + `sync_seq` watermark handoff for onboarding devices onto existing Vaults.

use std::path::Path;

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db;
use crate::error::CoreError;
use crate::extensions::{CustomFieldDef, CustomFieldValue, TaskSchedule};
use crate::ports::BlobManifestEntry;
use crate::store::ProjectStore;
use crate::sync_v2::blobs;
use crate::sync_v2::oplog::{RemoteSyncGuard, current_hlc, latest_sync_seq, update_sync_cursor};
use crate::transfer::ImportMode;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocHashEntry {
    pub doc_id: String,
    pub base_sha256: String,
    pub last_hlc_ts: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultSnapshotBundle {
    pub vault_id: String,
    pub snapshot_seq: i64,
    pub hub_hlc: String,
    pub hub_device_id: String,
    pub export_v17_json: String,
    pub custom_field_defs: Vec<CustomFieldDef>,
    pub custom_field_values: Vec<CustomFieldValue>,
    pub task_schedules: Vec<TaskSchedule>,
    pub doc_hashes: Vec<DocHashEntry>,
    pub blob_manifest: Vec<BlobManifestEntry>,
}

/// Captures a consistent full Vault snapshot with the current `sync_seq` watermark so a newly paired
/// device receives all legacy v1.0–v1.3 data before switching to incremental delta Op-Log sync.
pub fn export_vault_snapshot(
    store: &ProjectStore,
    vault_id: &str,
    blobs_root: Option<&Path>,
) -> Result<VaultSnapshotBundle, CoreError> {
    let export_v17_json = store.export_json()?;
    let attachments_dir = store.attachments_dir().map(Path::to_path_buf);

    let conn = store.connection();
    let snapshot_seq = latest_sync_seq(&conn)?;
    let hub_device_id = db::device_id(&conn)?;
    let hub_hlc = current_hlc(&conn)?
        .map(|h| h.to_string())
        .unwrap_or_default();

    let mut custom_field_defs = Vec::new();
    let mut custom_field_values = Vec::new();
    let mut task_schedules = Vec::new();

    for project in db::projects(&conn, true)? {
        custom_field_defs.extend(crate::extensions::list_custom_field_defs(&conn, &project.id)?);
        let tasks = db::tasks_in_project(&conn, &project.id)?;
        let task_ids: Vec<String> = tasks.into_iter().map(|t| t.id).collect();
        let vals_map = crate::extensions::get_custom_fields_for_tasks(&conn, &task_ids)?;
        for vals in vals_map.into_values() {
            custom_field_values.extend(vals);
        }
        task_schedules.extend(crate::extensions::list_task_schedules_for_project(&conn, &project.id)?);
    }

    let mut stmt = conn.prepare(
        "SELECT doc_id, base_sha256, last_hlc_ts, updated_at FROM ferro_sync_doc_hashes ORDER BY doc_id ASC",
    )?;
    let doc_hashes = stmt
        .query_map([], |row| {
            Ok(DocHashEntry {
                doc_id: row.get(0)?,
                base_sha256: row.get(1)?,
                last_hlc_ts: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let blob_manifest = if let Some(root) = blobs_root {
        blobs::build_blob_manifest(&conn, attachments_dir.as_deref(), root)?
    } else {
        Vec::new()
    };

    Ok(VaultSnapshotBundle {
        vault_id: vault_id.to_string(),
        snapshot_seq,
        hub_hlc,
        hub_device_id,
        export_v17_json,
        custom_field_defs,
        custom_field_values,
        task_schedules,
        doc_hashes,
        blob_manifest,
    })
}

/// Imports a Hub snapshot under `RemoteSyncGuard` and seeds the local cursor watermark at `snapshot_seq`.
pub fn import_vault_snapshot(
    store: &ProjectStore,
    bundle: &VaultSnapshotBundle,
) -> Result<(), CoreError> {
    let _guard = RemoteSyncGuard::enter();
    store.import_json(bundle.export_v17_json.clone(), ImportMode::Replace)?;

    let mut conn = store.connection();
    let tx = db::write(&mut conn)?;
    for def in &bundle.custom_field_defs {
        crate::extensions::upsert_custom_field_def(&tx, def)?;
    }
    for cfv in &bundle.custom_field_values {
        crate::extensions::set_custom_field_value(
            &tx,
            &cfv.task_id,
            &cfv.field_id,
            cfv.value_text.clone(),
            cfv.value_num,
            cfv.value_json.clone(),
        )?;
    }
    for sched in &bundle.task_schedules {
        crate::extensions::upsert_task_schedule(
            &tx,
            &sched.task_id,
            sched.start_date.as_deref(),
            sched.end_date.as_deref(),
        )?;
    }
    for doc in &bundle.doc_hashes {
        tx.execute(
            "INSERT INTO ferro_sync_doc_hashes (doc_id, base_sha256, last_hlc_ts, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(doc_id) DO UPDATE SET
                base_sha256 = excluded.base_sha256,
                last_hlc_ts = excluded.last_hlc_ts,
                updated_at = excluded.updated_at",
            params![doc.doc_id, doc.base_sha256, doc.last_hlc_ts, doc.updated_at],
        )?;
    }
    update_sync_cursor(
        &tx,
        &bundle.hub_device_id,
        &bundle.vault_id,
        &bundle.hub_hlc,
        "",
        bundle.snapshot_seq,
    )?;
    tx.commit()?;
    Ok(())
}
