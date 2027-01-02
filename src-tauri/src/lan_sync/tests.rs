use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use ferro_core::ports::{BlobStorage, FsBlobStorage, sha256_hex};
use ferro_core::sync_v2::{DocSyncResult, SyncOp, SyncOrigin, VaultSnapshotBundle};
use ferro_core::{ProjectStore, TaskItem, TaskStatus};
use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper::body::Bytes;
use hyper::{Method, Request};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::Connector;

use crate::lan_sync::server::{HubCallbacks, LanSyncHubHandle};
use crate::lan_sync::tls::PinnedFingerprintVerifier;
use crate::vault::{VaultContext, VaultRegistryFile, make_vault_entry};

async fn pinned_https_request(
    port: u16,
    cert_fp: &str,
    method: Method,
    path: &str,
    bearer: Option<&str>,
    body: Option<Vec<u8>>,
    content_type: &str,
) -> (u16, Vec<u8>) {
    let tls_cfg = PinnedFingerprintVerifier::client_config(cert_fp).unwrap();
    let connector = TlsConnector::from(tls_cfg);
    let tcp = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let server_name = rustls::pki_types::ServerName::try_from("ferroboard.local").unwrap();
    let tls_stream = connector.connect(server_name, tcp).await.unwrap();
    let io = TokioIo::new(tls_stream);

    let (mut sender, conn) = hyper::client::conn::http1::handshake(io).await.unwrap();
    tokio::spawn(async move {
        let _ = conn.await;
    });

    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("host", format!("127.0.0.1:{port}"))
        .header("content-type", content_type);
    if let Some(tok) = bearer {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    let req = builder
        .body(Full::new(Bytes::from(body.unwrap_or_default())))
        .unwrap();
    let resp = sender.send_request(req).await.unwrap();
    let status = resp.status().as_u16();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes().to_vec();
    (status, bytes)
}

async fn connect_pinned_ws(
    port: u16,
    cert_fp: &str,
    bearer: &str,
) -> tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>> {
    let tls_cfg = PinnedFingerprintVerifier::client_config(cert_fp).unwrap();
    let url = format!("wss://127.0.0.1:{port}/api/v1/sync/live");
    let mut req = url.into_client_request().unwrap();
    req.headers_mut().insert(
        "authorization",
        format!("Bearer {bearer}").parse().unwrap(),
    );
    let (ws_stream, _) =
        tokio_tungstenite::connect_async_tls_with_config(req, None, false, Some(Connector::Rustls(tls_cfg)))
            .await
            .unwrap();
    ws_stream
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn three_device_hub_spoke_acl_snapshot_blobs_conflict_and_revoke_e2e() {
    unsafe {
        std::env::set_var("FERRO_LAN_TEST_KEYSTORE", "memory");
    }
    let root = std::env::temp_dir().join(format!("ferro-lan-e2e-{}", uuid::Uuid::new_v4()));
    let vault1_dir = root.join("vault-personal");
    let vault2_dir = root.join("vault-secret");
    std::fs::create_dir_all(&vault1_dir).unwrap();
    std::fs::create_dir_all(&vault2_dir).unwrap();

    let v1_db = vault1_dir.join("OpenBoard.sqlite");
    let v2_db = vault2_dir.join("OpenBoard.sqlite");
    let store_v1 = ProjectStore::open(v1_db.to_string_lossy().into_owned()).unwrap();
    let store_v2 = ProjectStore::open(v2_db.to_string_lossy().into_owned()).unwrap();

    // Seed pre-existing Vault data + WebP attachment + Markdown Doc with YAML Frontmatter
    let proj = store_v1.create_project("Personal".into()).unwrap();
    let lanes = store_v1.lanes(proj.id.clone()).unwrap();
    let todo = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap().clone();
    let task_shared = store_v1.create_task(todo.id.clone(), "Shared Task".into(), false).unwrap();
    let task_delete = store_v1.create_task(todo.id.clone(), "To Be Deleted".into(), false).unwrap();

    let webp_path = root.join("sample.webp");
    let webp_bytes = b"RIFF\x20\x00\x00\x00WEBPVP8 mock-image";
    std::fs::write(&webp_path, webp_bytes).unwrap();
    let expected_blob_sha = sha256_hex(webp_bytes);
    store_v1
        .add_attachment(
            task_shared.id.clone(),
            webp_path.to_string_lossy().into_owned(),
            Some("sample.webp".into()),
        )
        .unwrap();

    let docs_dir = vault1_dir.join("Docs");
    std::fs::create_dir_all(&docs_dir).unwrap();
    let base_md = "---\ntitle: Spec\nauthor: PC\n---\n# Spec\nBase content\n";
    let base_md_sha = sha256_hex(base_md.as_bytes());
    let pc_md = "---\ntitle: Spec\nauthor: PC\n---\n# Spec\nPC offline edit\n";
    std::fs::write(docs_dir.join("spec.md"), pc_md).unwrap();

    // Also add a secret project to vault2
    store_v2.create_project("Secret Vault".into()).unwrap();

    let e1 = make_vault_entry("default", "Personal", "layers", "#5856D6", &v1_db);
    let e2 = make_vault_entry("secret", "Secret", "lock", "#EF4444", &v2_db);
    let vault_handle = VaultContext::from_entry(&e1, Arc::clone(&store_v1)).into_handle();
    let registry = Arc::new(RwLock::new(VaultRegistryFile {
        active_vault_id: "default".into(),
        vaults: vec![e1, e2],
    }));

    let guard_map = Arc::new(Mutex::new(HashMap::new()));
    let hub = LanSyncHubHandle::new(root.clone(), vault_handle, registry, guard_map).unwrap();
    let automation_triggers = Arc::new(Mutex::new(0u32));
    {
        let _at = Arc::clone(&automation_triggers);
        hub.set_callbacks(HubCallbacks::default());
    }

    let status = hub.start_with_bind("127.0.0.1", 0, false).await.unwrap();
    let port = status.port;
    let fp = status.tls_fingerprint.clone();

    // 1. Pairing QR (only grants "default" vault, NOT "secret")
    let qr1 = hub.create_pairing_qr(vec!["default".into()], 60).unwrap();
    let qr1_parsed: Value = serde_json::from_str(&qr1.payload_json).unwrap();
    let tok1 = qr1_parsed["token"].as_str().unwrap().to_string();

    // Pair Phone -> succeeds
    let (code, body) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/pair/complete",
        None,
        Some(
            json!({
                "token": tok1,
                "deviceId": "phone-001",
                "deviceName": "Pixel 9 Pro",
                "deviceType": "phone"
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(code, 200, "phone pairing failed: {}", String::from_utf8_lossy(&body));
    let phone_pair: Value = serde_json::from_slice(&body).unwrap();
    let phone_token = phone_pair["deviceToken"].as_str().unwrap().to_string();

    // Reuse same single-use pairing token -> MUST fail 401
    let (code_reuse, _) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/pair/complete",
        None,
        Some(
            json!({
                "token": tok1,
                "deviceName": "Evil",
                "deviceType": "phone"
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(code_reuse, 401, "reused pairing token must be rejected");

    // ACL check: Phone tries to access unauthorized "secret" vault -> MUST fail 403
    let (code_acl, _) = pinned_https_request(
        port,
        &fp,
        Method::GET,
        "/api/v1/sync/snapshot/secret",
        Some(&phone_token),
        None,
        "application/json",
    )
    .await;
    assert_eq!(code_acl, 403, "unauthorized vault access must be 403");

    // Pair Tablet -> succeeds
    let qr2 = hub.create_pairing_qr(vec!["default".into()], 60).unwrap();
    let tok2 = serde_json::from_str::<Value>(&qr2.payload_json).unwrap()["token"]
        .as_str()
        .unwrap()
        .to_string();
    let (code2, body2) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/pair/complete",
        None,
        Some(
            json!({
                "token": tok2,
                "deviceId": "tablet-001",
                "deviceName": "iPad Pro",
                "deviceType": "tablet"
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(code2, 200);
    let tablet_token = serde_json::from_slice::<Value>(&body2).unwrap()["deviceToken"]
        .as_str()
        .unwrap()
        .to_string();

    // 2. Snapshot Bootstrap + Blob download for Phone & Tablet
    let (snap_code, snap_bytes) = pinned_https_request(
        port,
        &fp,
        Method::GET,
        "/api/v1/sync/snapshot/default",
        Some(&phone_token),
        None,
        "application/json",
    )
    .await;
    assert_eq!(snap_code, 200);
    let snapshot: VaultSnapshotBundle = serde_json::from_slice(&snap_bytes).unwrap();
    assert_eq!(snapshot.blob_manifest.len(), 1);
    assert_eq!(snapshot.blob_manifest[0].sha256, expected_blob_sha);

    // Download WebP blob over HTTPS & verify SHA-256
    let (blob_code, blob_bytes) = pinned_https_request(
        port,
        &fp,
        Method::GET,
        &format!("/api/v1/blobs/default/{expected_blob_sha}"),
        Some(&phone_token),
        None,
        "application/octet-stream",
    )
    .await;
    assert_eq!(blob_code, 200);
    assert_eq!(blob_bytes, webp_bytes);
    let phone_blobs = FsBlobStorage::new(&root.join("phone-blobs"));
    phone_blobs.write_blob(&expected_blob_sha, &blob_bytes).unwrap();

    // Import snapshot into separate Phone & Tablet SQLite DBs
    let phone_db = ProjectStore::open(root.join("phone.sqlite").to_string_lossy().into_owned()).unwrap();
    let tablet_db = ProjectStore::open(root.join("tablet.sqlite").to_string_lossy().into_owned()).unwrap();
    phone_db.sync_v2_import_snapshot(&snapshot).unwrap();
    tablet_db.sync_v2_import_snapshot(&snapshot).unwrap();

    // 3. Offline concurrent edits on ALL 3 devices!
    // PC deletes task_delete
    store_v1.delete_task(task_delete.id.clone()).unwrap();
    // Phone edits task_shared.title
    let p_t = phone_db.task(task_shared.id.clone()).unwrap().unwrap();
    phone_db
        .update_task(TaskItem {
            title: "Edited on Phone".into(),
            ..p_t
        })
        .unwrap();
    // Tablet marks task_shared Done
    tablet_db
        .set_task_status(task_shared.id.clone(), TaskStatus::Done)
        .unwrap();

    // 4. Reconnect Phone then Tablet via /api/v1/sync/delta
    let phone_ops = phone_db.sync_v2_pull_ops(0, None, 200).unwrap();
    let (dc1, db1) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/sync/delta",
        Some(&phone_token),
        Some(
            json!({
                "vaultId": "default",
                "sinceSeq": snapshot.snapshot_seq,
                "ops": phone_ops,
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(dc1, 200);
    let phone_resp: Value = serde_json::from_slice(&db1).unwrap();
    assert_eq!(phone_resp["report"]["triggerLocalAutomations"], false);
    let phone_pull: Vec<SyncOp> = serde_json::from_value(phone_resp["ops"].clone()).unwrap();
    phone_db
        .sync_v2_apply_remote_ops(&phone_pull, SyncOrigin::Remote)
        .unwrap();

    let tablet_ops = tablet_db.sync_v2_pull_ops(0, None, 200).unwrap();
    let (dc2, db2) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/sync/delta",
        Some(&tablet_token),
        Some(
            json!({
                "vaultId": "default",
                "sinceSeq": snapshot.snapshot_seq,
                "ops": tablet_ops,
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(dc2, 200);
    let tablet_resp: Value = serde_json::from_slice(&db2).unwrap();
    assert_eq!(tablet_resp["report"]["triggerLocalAutomations"], false);
    let tablet_pull: Vec<SyncOp> = serde_json::from_value(tablet_resp["ops"].clone()).unwrap();
    tablet_db
        .sync_v2_apply_remote_ops(&tablet_pull, SyncOrigin::Remote)
        .unwrap();

    // Phone pulls tablet's relayed ops
    let (dc3, db3) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/sync/delta",
        Some(&phone_token),
        Some(
            json!({
                "vaultId": "default",
                "sinceSeq": snapshot.snapshot_seq,
                "ops": [],
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(dc3, 200);
    let phone_pull2: Vec<SyncOp> =
        serde_json::from_value(serde_json::from_slice::<Value>(&db3).unwrap()["ops"].clone()).unwrap();
    phone_db
        .sync_v2_apply_remote_ops(&phone_pull2, SyncOrigin::Remote)
        .unwrap();

    // Assert 100% 3-way SQLite convergence!
    for s in [&store_v1, &phone_db, &tablet_db] {
        let converged = s.task(task_shared.id.clone()).unwrap().unwrap();
        assert_eq!(converged.title, "Edited on Phone");
        assert_eq!(converged.status, TaskStatus::Done);
        assert!(s.task(task_delete.id.clone()).unwrap().is_none(), "deleted task must not resurrect");
    }

    // 5. Concurrent Markdown Doc edit -> Conflict Copy preserving YAML Frontmatter
    let phone_md = "---\ntitle: Spec\nauthor: PC\n---\n# Spec\nPhone offline edit\n";
    let (doc_code, doc_body) = pinned_https_request(
        port,
        &fp,
        Method::POST,
        "/api/v1/docs/default/sync",
        Some(&phone_token),
        Some(
            json!({
                "relPath": "spec.md",
                "content": phone_md,
                "baseSha256": base_md_sha,
                "dateYmd": "2027-01-02"
            })
            .to_string()
            .into_bytes(),
        ),
        "application/json",
    )
    .await;
    assert_eq!(doc_code, 200);
    let doc_res: DocSyncResult = serde_json::from_slice(&doc_body).unwrap();
    match doc_res {
        DocSyncResult::ConflictCopyCreated { conflict_path, .. } => {
            assert!(conflict_path.contains("Conflict - Pixel 9 Pro 2027-01-02"));
            assert_eq!(std::fs::read_to_string(docs_dir.join("spec.md")).unwrap(), pc_md);
            assert_eq!(std::fs::read_to_string(docs_dir.join(&conflict_path)).unwrap(), phone_md);
        }
        other => panic!("expected ConflictCopyCreated, got {other:?}"),
    }

    // 6. Revoke Device Test: live WS drops immediately & subsequent requests return 401
    let mut ws = connect_pinned_ws(port, &fp, &phone_token).await;
    let hello = ws.next().await.unwrap().unwrap();
    assert!(hello.to_text().unwrap().contains("hello"));

    // Binary frame over WS must be rejected
    ws.send(WsMessage::Binary(vec![1, 2, 3].into())).await.unwrap();
    let bin_err = ws.next().await.unwrap().unwrap();
    assert!(bin_err.to_text().unwrap().contains("Binary frames are forbidden"));

    assert!(hub.revoke_device("phone-001").unwrap());

    // WS must receive Close frame or EOF immediately
    let next_res = tokio::time::timeout(Duration::from_secs(3), ws.next()).await;
    assert!(
        matches!(next_res, Ok(None) | Ok(Some(Ok(WsMessage::Close(_)))) | Ok(Some(Err(_)))),
        "revoked WS did not disconnect immediately: {next_res:?}"
    );

    // Subsequent HTTP call returns 401 Unauthorized
    let (revoked_code, _) = pinned_https_request(
        port,
        &fp,
        Method::GET,
        "/api/v1/sync/snapshot/default",
        Some(&phone_token),
        None,
        "application/json",
    )
    .await;
    assert_eq!(revoked_code, 401);

    hub.stop();
    drop(phone_db);
    drop(tablet_db);
    drop(store_v1);
    drop(store_v2);
    let _ = std::fs::remove_dir_all(&root);
}
