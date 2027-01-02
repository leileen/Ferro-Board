use crate::model::{TaskItem, TaskStatus};
use crate::ports::{BlobStorage, FsBlobStorage, sha256_hex};
use crate::store::{IN_MEMORY, ProjectStore};
use crate::sync_v2::{
    MAX_CLOCK_DRIFT_MS, OP_DELETE, SyncOp, SyncOrigin, apply_remote_ops, export_vault_snapshot,
    import_vault_snapshot, latest_sync_seq, pull_ops_since,
};

#[test]
fn field_level_lww_preserves_concurrent_title_and_status_edits() {
    let hub = ProjectStore::open(IN_MEMORY.into()).unwrap();
    let project = hub.create_project("Sync".into()).unwrap();
    let lanes = hub.lanes(project.id.clone()).unwrap();
    let todo = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap().clone();
    let task = hub.create_task(todo.id.clone(), "Initial".into(), false).unwrap();

    // Clone snapshot to Phone & Tablet
    let snap = export_vault_snapshot(&hub, "default", None).unwrap();
    let phone = ProjectStore::open(IN_MEMORY.into()).unwrap();
    let tablet = ProjectStore::open(IN_MEMORY.into()).unwrap();
    import_vault_snapshot(&phone, &snap).unwrap();
    import_vault_snapshot(&tablet, &snap).unwrap();

    // Phone edits title offline; Tablet marks Done offline
    let p_task = phone.task(task.id.clone()).unwrap().unwrap();
    phone.update_task(TaskItem { title: "Renamed on Phone".into(), ..p_task }).unwrap();
    tablet.set_task_status(task.id.clone(), TaskStatus::Done).unwrap();

    let phone_ops = phone.sync_v2_pull_ops(0, None, 100).unwrap();
    let tablet_ops = tablet.sync_v2_pull_ops(0, None, 100).unwrap();
    assert!(!phone_ops.is_empty());
    assert!(!tablet_ops.is_empty());

    // Apply both to Hub with SyncOrigin::Remote
    let r1 = hub.sync_v2_apply_remote_ops(&phone_ops, SyncOrigin::Remote).unwrap();
    assert!(!r1.trigger_local_automations);
    let r2 = hub.sync_v2_apply_remote_ops(&tablet_ops, SyncOrigin::Remote).unwrap();
    assert!(!r2.trigger_local_automations);

    // Relay back so both Phone and Tablet converge identically
    let all_ops = hub.sync_v2_pull_ops(0, None, 500).unwrap();
    phone.sync_v2_apply_remote_ops(&all_ops, SyncOrigin::Remote).unwrap();
    tablet.sync_v2_apply_remote_ops(&all_ops, SyncOrigin::Remote).unwrap();

    for store in [&hub, &phone, &tablet] {
        let converged = store.task(task.id.clone()).unwrap().unwrap();
        assert_eq!(converged.title, "Renamed on Phone");
        assert_eq!(converged.status, TaskStatus::Done);
    }

    // Re-applying same ops produces 0 echo mutations
    let seq_before = hub.sync_v2_latest_seq().unwrap();
    let echo = hub.sync_v2_apply_remote_ops(&all_ops, SyncOrigin::Remote).unwrap();
    assert_eq!(echo.applied, 0);
    assert_eq!(echo.skipped, all_ops.len() as u32);
    assert_eq!(hub.sync_v2_latest_seq().unwrap(), seq_before);
}

#[test]
fn tombstone_prevents_zombie_task_resurrection_and_drift_guard_blocks_future_hlc() {
    let hub = ProjectStore::open(IN_MEMORY.into()).unwrap();
    let project = hub.create_project("Tombstone".into()).unwrap();
    let todo = hub.lanes(project.id.clone()).unwrap().into_iter().find(|l| l.status == TaskStatus::Todo).unwrap();
    let task = hub.create_task(todo.id, "Temporary".into(), false).unwrap();

    // Delete locally -> emits Tombstone op
    hub.delete_task(task.id.clone()).unwrap();
    assert!(hub.task(task.id.clone()).unwrap().is_none());

    let tomb_ops = hub.sync_v2_pull_ops(0, None, 100).unwrap();
    let tomb = tomb_ops.iter().find(|o| o.field_name == OP_DELETE && o.entity_id == task.id).unwrap();

    // Older edit arriving after tombstone MUST be ignored
    let stale_op = SyncOp {
        sync_seq: 0,
        op_id: "stale-edit-1".into(),
        device_id: "old-phone".into(),
        hlc_ts: "1000000000000-0001-old-phone".into(),
        entity_type: "task".into(),
        entity_id: task.id.clone(),
        field_name: "title".into(),
        value_json: "\"Zombie!\"".into(),
        deleted: false,
        applied_at: 1_000_000_000_000,
    };
    assert!(stale_op.hlc_ts < tomb.hlc_ts);
    let rep = hub.sync_v2_apply_remote_ops(&[stale_op], SyncOrigin::Remote).unwrap();
    assert_eq!(rep.ignored_tombstone, 1);
    assert!(hub.task(task.id.clone()).unwrap().is_none());

    // Op with physical_ms > now + 5min MUST be rejected by drift guard
    let now_ms = 1_700_000_000_000u64;
    let future_op = SyncOp {
        sync_seq: 0,
        op_id: "future-drift-1".into(),
        device_id: "rogue".into(),
        hlc_ts: format!("{:013}-0001-rogue", now_ms + MAX_CLOCK_DRIFT_MS + 60_000),
        entity_type: "task".into(),
        entity_id: "some-id".into(),
        field_name: "title".into(),
        value_json: "\"Future\"".into(),
        deleted: false,
        applied_at: now_ms as i64,
    };
    let drift_rep = apply_remote_ops(&hub.connection(), &[future_op], SyncOrigin::Remote, now_ms).unwrap();
    assert_eq!(drift_rep.rejected_drift, 1);
    assert_eq!(drift_rep.applied, 0);
}

#[test]
fn snapshot_bootstrap_carries_legacy_data_watermark_and_webp_blob_manifest() {
    let root = std::env::temp_dir().join(format!("ferro-sync-snap-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let db_path = root.join("OpenBoard.sqlite");
    let src_img = root.join("diagram.webp");
    let img_bytes = b"RIFF\x24\x00\x00\x00WEBPVP8 ";
    std::fs::write(&src_img, img_bytes).unwrap();
    let expected_sha = sha256_hex(img_bytes);

    let hub = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
    let project = hub.create_project("Legacy".into()).unwrap();
    let todo = hub.lanes(project.id.clone()).unwrap().into_iter().find(|l| l.status == TaskStatus::Todo).unwrap();
    let task = hub.create_task(todo.id, "Old task with image".into(), false).unwrap();
    hub.add_attachment(task.id.clone(), src_img.to_string_lossy().into_owned(), Some("diagram.webp".into())).unwrap();

    let watermark = latest_sync_seq(&hub.connection()).unwrap();
    assert!(watermark > 0);

    let blobs_root = root.join("blob-store");
    let bundle = export_vault_snapshot(&hub, "default", Some(&blobs_root)).unwrap();
    assert_eq!(bundle.snapshot_seq, watermark);
    assert_eq!(bundle.blob_manifest.len(), 1);
    assert_eq!(bundle.blob_manifest[0].sha256, expected_sha);
    assert!(FsBlobStorage::new(&blobs_root).blob_exists(&expected_sha).unwrap());

    // Mobile receives snapshot and imports cleanly with zero echo ops
    let mobile = ProjectStore::open(IN_MEMORY.into()).unwrap();
    import_vault_snapshot(&mobile, &bundle).unwrap();
    assert_eq!(mobile.tasks(project.id).unwrap().len(), 1);
    assert_eq!(pull_ops_since(&mobile.connection(), 0, None, 100).unwrap().len(), 0);

    drop(hub);
    let _ = std::fs::remove_dir_all(&root);
}
