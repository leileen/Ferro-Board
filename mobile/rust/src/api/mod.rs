//! Thin `flutter_rust_bridge` v2 facade over `ferro-core`.
//!
//! All functions run asynchronously on the FRB Rust worker thread pool (never blocking Flutter UI).
//! Zero modifications to `crates/ferro-core` required.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use ferro_core::ffi_api::{
    FfiLaneDto, FfiProjectDto, FfiSyncOpDto, FfiTaskDto, FfiTaskPatchDto, FfiVaultSession,
    parse_qr_pairing_payload,
};
use ferro_core::ports::{BlobStorage, FsBlobStorage, sha256_hex};
use ferro_core::sync_v2::{self, VaultSnapshotBundle};
use ferro_core::{Priority, TaskItem, TaskStatus};
use serde::{Deserialize, Serialize};

fn vault_registry() -> &'static Mutex<HashMap<String, Arc<FfiVaultSession>>> {
    static REG: OnceLock<Mutex<HashMap<String, Arc<FfiVaultSession>>>> = OnceLock::new();
    REG.get_or_init(|| Mutex::new(HashMap::new()))
}

fn get_session(vault_id: &str) -> Result<Arc<FfiVaultSession>, String> {
    vault_registry()
        .lock()
        .map_err(|e| format!("Vault registry poisoned: {e}"))?
        .get(vault_id)
        .cloned()
        .ok_or_else(|| format!("Vault '{vault_id}' is not open."))
}

fn to_json<T: Serialize>(value: &T) -> Result<String, String> {
    serde_json::to_string(value).map_err(|e| format!("JSON encode error: {e}"))
}

#[flutter_rust_bridge::frb]
pub fn open_vault(vault_id: String, db_path: String) -> Result<String, String> {
    let session = Arc::new(FfiVaultSession::open(db_path).map_err(|e| e.to_string())?);
    let device_id = session.local_device_id().map_err(|e| e.to_string())?;
    vault_registry()
        .lock()
        .map_err(|e| format!("Vault registry poisoned: {e}"))?
        .insert(vault_id, session);
    Ok(device_id)
}

#[flutter_rust_bridge::frb]
pub fn close_vault(vault_id: String) -> Result<(), String> {
    vault_registry()
        .lock()
        .map_err(|e| format!("Vault registry poisoned: {e}"))?
        .remove(&vault_id);
    Ok(())
}

#[flutter_rust_bridge::frb]
pub fn seed_demo_vault_if_empty(vault_id: String, today_ymd: String) -> Result<bool, String> {
    let session = get_session(&vault_id)?;
    let store = session.store();
    if !store.projects(true).map_err(|e| e.to_string())?.is_empty() {
        return Ok(false);
    }

    let specs: &[(&str, &str, &str, &str)] = &[
        ("FerroBoard App", "FB", "smartphone", "#8b7cf6"),
        ("Personal Website", "WEB", "globe", "#5ea8f5"),
        ("Home Renovation", "HOME", "home", "#e0a943"),
        ("Learning Japanese", "JP", "book", "#e06c85"),
    ];

    let mut proj_lanes: HashMap<String, Vec<String>> = HashMap::new();
    for (name, key, icon, color) in specs {
        let mut p = store.create_project((*name).to_string()).map_err(|e| e.to_string())?;
        p.key = (*key).to_string();
        p.icon = (*icon).to_string();
        p.color = (*color).to_string();
        let saved = store.update_project(p).map_err(|e| e.to_string())?;
        // Ensure a 5th "Review" lane sits before "Done".
        let lanes = store.lanes(saved.id.clone()).map_err(|e| e.to_string())?;
        if lanes.len() == 4 {
            let review = store
                .create_lane(saved.id.clone(), "Review".to_string(), TaskStatus::Doing)
                .map_err(|e| e.to_string())?;
            store.move_lane(review.id, 3).map_err(|e| e.to_string())?;
        }
        let updated_lanes = store.lanes(saved.id).map_err(|e| e.to_string())?;
        proj_lanes.insert(
            (*key).to_string(),
            updated_lanes.into_iter().map(|l| l.id).collect(),
        );
    }

    let add_task = |key: &str, lane_idx: usize, title: &str, notes: &str, prio: Priority, due: Option<&str>| -> Result<(), String> {
        let lanes = proj_lanes.get(key).ok_or_else(|| format!("Missing lanes for {key}"))?;
        let lane_id = lanes.get(lane_idx).ok_or_else(|| format!("Missing lane {lane_idx} for {key}"))?;
        let mut t: TaskItem = store
            .create_task(lane_id.clone(), title.to_string(), false)
            .map_err(|e| e.to_string())?;
        t.notes = notes.to_string();
        t.priority = prio;
        t.due_date = due.map(str::to_string);
        store.update_task(t).map_err(|e| e.to_string())?;
        Ok(())
    };

    let yesterday = "2026-12-31";
    let tomorrow = "2027-01-03";
    add_task("FB", 2, "Hoàn thiện AdaptiveAppShell 3 ngưỡng", "Kiểm tra 390dp / 768dp / 1080dp không overflow.", Priority::Urgent, Some(&today_ymd))?;
    add_task("FB", 3, "Tích hợp TLS SPKI Pinning & mDNS", "Đối chiếu SHA-256 cert DER với PC Hub v1.4.0.", Priority::High, Some(&today_ymd))?;
    add_task("FB", 1, "Viết unit test Pomodoro recovery", "Lưu started_at_utc, test ngủ 10 phút.", Priority::Medium, Some(tomorrow))?;
    add_task("WEB", 2, "Cập nhật trang changelog v1.4.0", "Bổ sung minh họa đồng bộ LAN.", Priority::High, Some(&today_ymd))?;
    add_task("HOME", 1, "Chọn màu sơn phòng làm việc", "Ưu tiên tông xanh rêu dịu.", Priority::Low, Some(yesterday))?;
    add_task("JP", 1, "Ôn 25 Kanji N3 tuần này", "Luyện đọc theo flashcards buổi tối.", Priority::Medium, Some(tomorrow))?;
    add_task("FB", 4, "Tách sạch crate ferro-core", "0 phụ thuộc tauri/windows/openssl.", Priority::High, Some(yesterday))?;

    Ok(true)
}

#[flutter_rust_bridge::frb]
pub fn list_projects(vault_id: String, include_archived: bool) -> Result<String, String> {
    let items: Vec<FfiProjectDto> = get_session(&vault_id)?
        .list_projects(include_archived)
        .map_err(|e| e.to_string())?;
    to_json(&items)
}

#[flutter_rust_bridge::frb]
pub fn list_lanes(vault_id: String, project_id: String) -> Result<String, String> {
    let items: Vec<FfiLaneDto> = get_session(&vault_id)?
        .list_lanes(project_id)
        .map_err(|e| e.to_string())?;
    to_json(&items)
}

#[flutter_rust_bridge::frb]
pub fn list_tasks(vault_id: String, project_id: String) -> Result<String, String> {
    let items: Vec<FfiTaskDto> = get_session(&vault_id)?
        .list_tasks(project_id)
        .map_err(|e| e.to_string())?;
    to_json(&items)
}

#[flutter_rust_bridge::frb]
pub fn create_task(vault_id: String, lane_id: String, title: String) -> Result<String, String> {
    let item = get_session(&vault_id)?
        .create_task(lane_id, title)
        .map_err(|e| e.to_string())?;
    to_json(&item)
}

#[flutter_rust_bridge::frb]
pub fn update_task_patch(vault_id: String, task_id: String, patch_json: String) -> Result<String, String> {
    let patch: FfiTaskPatchDto =
        serde_json::from_str(&patch_json).map_err(|e| format!("Invalid patch JSON: {e}"))?;
    let item = get_session(&vault_id)?
        .update_task_patch(task_id, patch)
        .map_err(|e| e.to_string())?;
    to_json(&item)
}

#[flutter_rust_bridge::frb]
pub fn move_task(vault_id: String, task_id: String, lane_id: String, index: u32) -> Result<String, String> {
    let item = get_session(&vault_id)?
        .move_task(task_id, lane_id, index)
        .map_err(|e| e.to_string())?;
    to_json(&item)
}

#[flutter_rust_bridge::frb]
pub fn delete_task_tombstone(vault_id: String, task_id: String) -> Result<(), String> {
    get_session(&vault_id)?
        .delete_task_tombstone(task_id)
        .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn list_custom_field_defs(vault_id: String, project_id: String) -> Result<String, String> {
    let defs = get_session(&vault_id)?
        .list_custom_field_defs(project_id)
        .map_err(|e| e.to_string())?;
    to_json(&defs)
}

#[flutter_rust_bridge::frb]
pub fn set_custom_field_value(
    vault_id: String,
    task_id: String,
    field_id: String,
    value_text: Option<String>,
    value_num: Option<f64>,
    value_json: Option<String>,
) -> Result<String, String> {
    let val = get_session(&vault_id)?
        .set_custom_field_value(task_id, field_id, value_text, value_num, value_json)
        .map_err(|e| e.to_string())?;
    to_json(&val)
}

#[flutter_rust_bridge::frb]
pub fn upsert_task_schedule(
    vault_id: String,
    task_id: String,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<String, String> {
    let sched = get_session(&vault_id)?
        .upsert_task_schedule(task_id, start_date, end_date)
        .map_err(|e| e.to_string())?;
    to_json(&sched)
}

#[flutter_rust_bridge::frb]
pub fn parse_qr_pairing(raw_json: String) -> Result<String, String> {
    let payload = parse_qr_pairing_payload(raw_json).map_err(|e| e.to_string())?;
    to_json(&payload)
}

#[flutter_rust_bridge::frb]
pub fn latest_sync_seq(vault_id: String) -> Result<i64, String> {
    get_session(&vault_id)?
        .latest_sync_seq()
        .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn export_sync_snapshot_json(vault_id: String) -> Result<String, String> {
    let bundle = get_session(&vault_id)?
        .export_sync_snapshot(vault_id)
        .map_err(|e| e.to_string())?;
    to_json(&bundle)
}

#[flutter_rust_bridge::frb]
pub fn import_sync_snapshot_json(vault_id: String, bundle_json: String) -> Result<(), String> {
    let bundle: VaultSnapshotBundle =
        serde_json::from_str(&bundle_json).map_err(|e| format!("Invalid snapshot JSON: {e}"))?;
    get_session(&vault_id)?
        .import_sync_snapshot(bundle)
        .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn pull_oplog_since_json(vault_id: String, since_seq: i64, limit: u32) -> Result<String, String> {
    let session = get_session(&vault_id)?;
    let ops = session
        .store()
        .sync_v2_pull_ops(since_seq, None, limit as usize)
        .map_err(|e| e.to_string())?;
    to_json(&ops)
}

#[flutter_rust_bridge::frb]
pub fn apply_remote_oplog_json(vault_id: String, ops_json: String) -> Result<String, String> {
    let ops: Vec<FfiSyncOpDto> =
        serde_json::from_str(&ops_json).map_err(|e| format!("Invalid ops JSON: {e}"))?;
    let report = get_session(&vault_id)?
        .apply_remote_oplog_batch(ops)
        .map_err(|e| e.to_string())?;
    to_json(&report)
}

#[flutter_rust_bridge::frb]
pub fn verify_and_store_blob(vault_root: String, expected_sha256: String, bytes: Vec<u8>) -> Result<String, String> {
    let store = FsBlobStorage::new(Path::new(&vault_root));
    store
        .write_blob(&expected_sha256, &bytes)
        .map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn read_blob(vault_root: String, sha256: String) -> Result<Option<Vec<u8>>, String> {
    let store = FsBlobStorage::new(Path::new(&vault_root));
    store.read_blob(&sha256).map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn blob_exists(vault_root: String, sha256: String) -> Result<bool, String> {
    let store = FsBlobStorage::new(Path::new(&vault_root));
    store.blob_exists(&sha256).map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb]
pub fn compute_sha256_hex(bytes: Vec<u8>) -> String {
    sha256_hex(&bytes)
}

#[flutter_rust_bridge::frb]
pub fn apply_remote_doc(
    docs_root: String,
    rel_path: String,
    content: String,
    base_sha256: Option<String>,
    device_name: String,
    date_ymd: String,
) -> Result<String, String> {
    let res = sync_v2::apply_remote_doc_sync(
        Path::new(&docs_root),
        &rel_path,
        &content,
        base_sha256.as_deref(),
        &device_name,
        &date_ymd,
    )
    .map_err(|e| e.to_string())?;
    to_json(&res)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeHealth {
    pub core_version: String,
    pub ok: bool,
}

#[flutter_rust_bridge::frb]
pub fn bridge_health() -> BridgeHealth {
    BridgeHealth {
        core_version: "1.4.0".to_string(),
        ok: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bridge_open_seed_crud_oplog_blob_and_qr() {
        let vid = "test-mobile-vault".to_string();
        let dev_id = open_vault(vid.clone(), ":memory:".into()).unwrap();
        assert!(!dev_id.is_empty());

        let seeded = seed_demo_vault_if_empty(vid.clone(), "2027-01-02".into()).unwrap();
        assert!(seeded);
        assert!(!seed_demo_vault_if_empty(vid.clone(), "2027-01-02".into()).unwrap());

        let projects_json = list_projects(vid.clone(), false).unwrap();
        let projects: Vec<serde_json::Value> = serde_json::from_str(&projects_json).unwrap();
        assert_eq!(projects.len(), 4);
        let fb_id = projects[0]["id"].as_str().unwrap().to_string();

        let lanes_json = list_lanes(vid.clone(), fb_id.clone()).unwrap();
        let lanes: Vec<serde_json::Value> = serde_json::from_str(&lanes_json).unwrap();
        assert_eq!(lanes.len(), 5);

        let todo_id = lanes[1]["id"].as_str().unwrap().to_string();
        let created_json = create_task(vid.clone(), todo_id, "Bridge test task".into()).unwrap();
        let created: serde_json::Value = serde_json::from_str(&created_json).unwrap();
        let task_id = created["id"].as_str().unwrap().to_string();

        let patched_json = update_task_patch(
            vid.clone(),
            task_id.clone(),
            serde_json::json!({ "status": "done", "priority": "high" }).to_string(),
        )
        .unwrap();
        let patched: serde_json::Value = serde_json::from_str(&patched_json).unwrap();
        assert_eq!(patched["status"], "done");
        assert_eq!(patched["priority"], "high");

        assert!(latest_sync_seq(vid.clone()).unwrap() > 0);
        let ops_json = pull_oplog_since_json(vid.clone(), 0, 50).unwrap();
        let ops: Vec<serde_json::Value> = serde_json::from_str(&ops_json).unwrap();
        assert!(!ops.is_empty());

        let snap = export_sync_snapshot_json(vid.clone()).unwrap();
        assert!(snap.contains("FerroBoard App"));

        let qr_raw = serde_json::json!({
            "v": 1,
            "hubDeviceId": "hub-1",
            "hubName": "DESKTOP-LMT",
            "urls": ["https://192.168.1.20:27443"],
            "port": 27443,
            "certFp": "sha256:0000000000000000000000000000000000000000000000000000000000000000",
            "token": "once-token",
            "expiresAtMs": 9999999999999u64,
            "allowedVaultIds": ["default"]
        })
        .to_string();
        assert!(parse_qr_pairing(qr_raw).is_ok());

        let tmp_dir = std::env::temp_dir().join(format!("ferro-mob-blob-{}", uuid_simple()));
        let payload = b"RIFFwebp-test".to_vec();
        let digest = compute_sha256_hex(payload.clone());
        assert_eq!(
            verify_and_store_blob(tmp_dir.to_string_lossy().into_owned(), digest.clone(), payload.clone()).unwrap(),
            digest
        );
        assert!(blob_exists(tmp_dir.to_string_lossy().into_owned(), digest.clone()).unwrap());
        assert_eq!(read_blob(tmp_dir.to_string_lossy().into_owned(), digest).unwrap().unwrap(), payload);
        let _ = std::fs::remove_dir_all(&tmp_dir);

        delete_task_tombstone(vid.clone(), task_id).unwrap();
        close_vault(vid).unwrap();
    }

    fn uuid_simple() -> String {
        use std::time::{SystemTime, UNIX_EPOCH};
        format!("{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos())
    }
}
