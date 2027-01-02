//! HTTPS + WSS LAN Sync Hub Server (`axum` + `rustls` + `hyper-util`).
//!
//! Endpoints:
//! - `GET  /api/v1/health`
//! - `POST /api/v1/pair/complete`
//! - `GET  /api/v1/sync/snapshot/:vault_id`
//! - `POST /api/v1/sync/delta`
//! - `GET  /api/v1/blobs/:vault_id/:sha256`
//! - `PUT  /api/v1/blobs/:vault_id/:sha256`
//! - `POST /api/v1/docs/:vault_id/sync`
//! - `GET  /api/v1/sync/live` (WebSocket, max 64 KB text frames, rejects binary)

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use ferro_core::ports::sha256_hex;
use ferro_core::sync_v2::{self, DocSyncResult, SyncOp, SyncOrigin};
use futures_util::{SinkExt, StreamExt};
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto::Builder as HyperBuilder;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, watch};
use tokio_rustls::TlsAcceptor;
use tower::Service;

use crate::docs_hub::DocsWriteGuardMap;
use crate::lan_sync::mdns::MdnsAdvertiser;
use crate::lan_sync::network::{self, LanDiagnosticsDto};
use crate::lan_sync::pairing::{PairedDeviceDto, PairingRegistry, PairingSessionDto, redact_secrets};
use crate::lan_sync::tls::{self, HubTlsIdentity};
use crate::lan_sync::vault_pool::VaultPoolResolver;
use crate::util::now_millis;
use crate::vault::{VaultHandle, VaultRegistryFile};

const MAX_WS_FRAME_BYTES: usize = 64 * 1024;
const MAX_BLOB_BYTES: usize = 25 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncActivityEvent {
    pub kind: String, // "device_connected" | "device_disconnected" | "delta_synced" | "doc_synced" | "device_revoked" | "hub_started" | "hub_stopped"
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub vault_id: Option<String>,
    pub applied_count: u32,
    pub connected_count: usize,
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncStatusDto {
    pub running: bool,
    pub port: u16,
    pub urls: Vec<String>,
    pub tls_fingerprint: String,
    pub tls_fp_short: String,
    pub mdns_active: bool,
    pub hub_device_id: String,
    pub hub_name: String,
    pub connected_count: usize,
    pub paired_count: usize,
    pub last_sync_at: Option<u64>,
}

type ActivityCallback = Arc<dyn Fn(LanSyncActivityEvent) + Send + Sync>;
type PairedCallback = Arc<dyn Fn(PairedDeviceDto) + Send + Sync>;
type VaultChangedCallback = Arc<dyn Fn(&str, &str) + Send + Sync>;

struct LiveWsConn {
    tx: mpsc::UnboundedSender<WsOutbound>,
    kick: mpsc::UnboundedSender<()>,
}

enum WsOutbound {
    Text(String),
}

#[derive(Clone)]
pub struct HubCallbacks {
    pub on_activity: Option<ActivityCallback>,
    pub on_paired: Option<PairedCallback>,
    pub on_vault_changed: Option<VaultChangedCallback>,
}

impl Default for HubCallbacks {
    fn default() -> Self {
        Self {
            on_activity: None,
            on_paired: None,
            on_vault_changed: None,
        }
    }
}

pub struct LanSyncHubState {
    pub hub_device_id: String,
    pub hub_name: String,
    pub identity: HubTlsIdentity,
    pub pairing: Arc<PairingRegistry>,
    pub pool: Arc<VaultPoolResolver>,
    pub docs_write_guard: DocsWriteGuardMap,
    pub callbacks: HubCallbacks,
    live_conns: Mutex<HashMap<String, Vec<LiveWsConn>>>,
    last_sync_at: Mutex<Option<u64>>,
}

impl LanSyncHubState {
    fn connected_count(&self) -> usize {
        self.live_conns
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .len()
    }

    fn is_device_online(&self, device_id: &str) -> bool {
        self.live_conns
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains_key(device_id)
    }

    fn register_ws(&self, device_id: &str) -> (mpsc::UnboundedReceiver<WsOutbound>, mpsc::UnboundedReceiver<()>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let (kick_tx, kick_rx) = mpsc::unbounded_channel();
        let mut map = self.live_conns.lock().unwrap_or_else(|e| e.into_inner());
        map.entry(device_id.to_string())
            .or_default()
            .push(LiveWsConn { tx, kick: kick_tx });
        (rx, kick_rx)
    }

    fn unregister_ws(&self, device_id: &str) {
        let mut map = self.live_conns.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(list) = map.get_mut(device_id) {
            list.retain(|c| !c.tx.is_closed());
            if list.is_empty() {
                map.remove(device_id);
            }
        }
    }

    pub fn kick_device(&self, device_id: &str) {
        let conns = self
            .live_conns
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(device_id)
            .unwrap_or_default();
        for conn in conns {
            let _ = conn.kick.send(());
        }
    }

    fn broadcast_ops(&self, vault_id: &str, ops: &[SyncOp], exclude_device_id: Option<&str>) {
        if ops.is_empty() {
            return;
        }
        let msg = json!({
            "type": "delta",
            "vaultId": vault_id,
            "ops": ops,
        })
        .to_string();
        if msg.len() > MAX_WS_FRAME_BYTES {
            return;
        }
        let allowed_map: HashMap<String, Vec<String>> = self
            .pairing
            .list_devices()
            .unwrap_or_default()
            .into_iter()
            .filter(|d| !d.revoked)
            .map(|d| (d.device_id, d.allowed_vault_ids))
            .collect();

        let map = self.live_conns.lock().unwrap_or_else(|e| e.into_inner());
        for (dev_id, conns) in map.iter() {
            if exclude_device_id == Some(dev_id.as_str()) {
                continue;
            }
            if !allowed_map
                .get(dev_id)
                .is_some_and(|v| v.iter().any(|x| x == vault_id))
            {
                continue;
            }
            for c in conns {
                let _ = c.tx.send(WsOutbound::Text(msg.clone()));
            }
        }
    }

    fn emit_activity(
        &self,
        kind: &str,
        device_id: Option<String>,
        device_name: Option<String>,
        vault_id: Option<String>,
        applied_count: u32,
    ) {
        let ev = LanSyncActivityEvent {
            kind: kind.to_string(),
            device_id,
            device_name,
            vault_id,
            applied_count,
            connected_count: self.connected_count(),
            at: now_millis(),
        };
        if let Some(cb) = &self.callbacks.on_activity {
            cb(ev);
        }
    }

    fn record_sync_now(&self) {
        *self.last_sync_at.lock().unwrap_or_else(|e| e.into_inner()) = Some(now_millis());
    }
}

struct RunningHub {
    port: u16,
    urls: Vec<String>,
    shutdown_tx: watch::Sender<bool>,
    mdns: Option<MdnsAdvertiser>,
    state: Arc<LanSyncHubState>,
}

pub struct LanSyncHubHandle {
    global_root: PathBuf,
    hub_device_id: String,
    hub_name: String,
    pairing: Arc<PairingRegistry>,
    pool: Arc<VaultPoolResolver>,
    docs_write_guard: DocsWriteGuardMap,
    identity: Mutex<Option<HubTlsIdentity>>,
    running: Mutex<Option<RunningHub>>,
    callbacks: Mutex<HubCallbacks>,
}

impl LanSyncHubHandle {
    pub fn new(
        global_root: PathBuf,
        active_vault: VaultHandle,
        registry: Arc<RwLock<VaultRegistryFile>>,
        docs_write_guard: DocsWriteGuardMap,
    ) -> Result<Arc<Self>, String> {
        let pairing = Arc::new(PairingRegistry::open(&global_root)?);
        let pool = Arc::new(VaultPoolResolver::new(active_vault, registry));
        let hub_name = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "Ferro-PC".to_string());
        let hub_device_id = {
            let id_file = global_root.join("lan-hub-id.txt");
            if let Ok(s) = std::fs::read_to_string(&id_file)
                && !s.trim().is_empty()
            {
                s.trim().to_string()
            } else {
                let id = crate::lan_sync::pairing::generate_random_hex(8);
                let _ = std::fs::create_dir_all(&global_root);
                let _ = std::fs::write(&id_file, &id);
                id
            }
        };

        Ok(Arc::new(Self {
            global_root,
            hub_device_id,
            hub_name,
            pairing,
            pool,
            docs_write_guard,
            identity: Mutex::new(None),
            running: Mutex::new(None),
            callbacks: Mutex::new(HubCallbacks::default()),
        }))
    }

    pub fn set_callbacks(&self, callbacks: HubCallbacks) {
        *self.callbacks.lock().unwrap_or_else(|e| e.into_inner()) = callbacks;
    }

    fn ensure_identity(&self) -> Result<HubTlsIdentity, String> {
        let mut guard = self.identity.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(id) = guard.as_ref() {
            return Ok(id.clone());
        }
        let id = tls::load_or_generate_identity(&self.global_root)?;
        *guard = Some(id.clone());
        Ok(id)
    }

    pub async fn start(&self, requested_port: u16, enable_mdns: bool) -> Result<LanSyncStatusDto, String> {
        self.start_with_bind("0.0.0.0", requested_port, enable_mdns).await
    }

    pub async fn start_with_bind(
        &self,
        bind_ip: &str,
        requested_port: u16,
        enable_mdns: bool,
    ) -> Result<LanSyncStatusDto, String> {
        if self.running.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
            return Ok(self.status());
        }

        let identity = self.ensure_identity()?;
        let server_cfg = tls::build_server_config(&identity)?;
        let acceptor = TlsAcceptor::from(server_cfg);

        let bind_addr: SocketAddr = format!("{bind_ip}:{requested_port}")
            .parse()
            .map_err(|e| format!("Invalid bind address '{bind_ip}:{requested_port}': {e}"))?;
        let listener = TcpListener::bind(bind_addr)
            .await
            .map_err(|e| format!("Failed to bind LAN Sync Hub on {bind_addr}: {e}"))?;
        let actual_port = listener
            .local_addr()
            .map_err(|e| format!("Failed to read bound port: {e}"))?
            .port();

        let (real_ips, _) = network::discover_lan_ipv4_interfaces();
        let mut urls: Vec<String> = real_ips
            .iter()
            .map(|i| format!("https://{}:{actual_port}", i.ip))
            .collect();
        if urls.is_empty() || bind_ip == "127.0.0.1" {
            urls.push(format!("https://127.0.0.1:{actual_port}"));
        }

        let mdns = if enable_mdns {
            MdnsAdvertiser::start(
                &self.hub_device_id,
                &self.hub_name,
                actual_port,
                &identity.fp_short,
                &real_ips,
            )
            .ok()
        } else {
            None
        };

        let callbacks = self.callbacks.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let hub_state = Arc::new(LanSyncHubState {
            hub_device_id: self.hub_device_id.clone(),
            hub_name: self.hub_name.clone(),
            identity: identity.clone(),
            pairing: Arc::clone(&self.pairing),
            pool: Arc::clone(&self.pool),
            docs_write_guard: Arc::clone(&self.docs_write_guard),
            callbacks,
            live_conns: Mutex::new(HashMap::new()),
            last_sync_at: Mutex::new(None),
        });

        let router = build_router(Arc::clone(&hub_state));
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);

        let serve_state = Arc::clone(&hub_state);
        tokio::spawn(async move {
            let mut maker = router.into_make_service();
            loop {
                tokio::select! {
                    changed = shutdown_rx.changed() => {
                        if changed.is_err() || *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accept = listener.accept() => {
                        let Ok((tcp, _peer)) = accept else {
                            continue;
                        };
                        let acceptor = acceptor.clone();
                        let svc = maker.call(()).await.expect("infallible axum make_service");
                        let mut conn_shutdown = shutdown_rx.clone();
                        tokio::spawn(async move {
                            let Ok(tls_stream) = acceptor.accept(tcp).await else {
                                return;
                            };
                            let io = TokioIo::new(tls_stream);
                            let hyper_svc = hyper::service::service_fn(move |req| {
                                let mut s = svc.clone();
                                async move { s.call(req).await }
                            });
                            let builder = HyperBuilder::new(TokioExecutor::new());
                            let conn = builder.serve_connection_with_upgrades(io, hyper_svc);
                            tokio::pin!(conn);
                            tokio::select! {
                                _ = &mut conn => {}
                                _ = conn_shutdown.changed() => {
                                    conn.as_mut().graceful_shutdown();
                                }
                            }
                        });
                    }
                }
            }
            let _ = serve_state;
        });

        hub_state.emit_activity("hub_started", None, None, None, 0);

        *self.running.lock().unwrap_or_else(|e| e.into_inner()) = Some(RunningHub {
            port: actual_port,
            urls,
            shutdown_tx,
            mdns,
            state: hub_state,
        });

        Ok(self.status())
    }

    pub fn stop(&self) {
        let stopped = self.running.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(hub) = stopped {
            let _ = hub.shutdown_tx.send(true);
            if let Some(mdns) = hub.mdns {
                mdns.shutdown();
            }
            // Kick all live WS connections so sockets close promptly.
            let dev_ids: Vec<String> = hub
                .state
                .live_conns
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .keys()
                .cloned()
                .collect();
            for id in dev_ids {
                hub.state.kick_device(&id);
            }
            hub.state.emit_activity("hub_stopped", None, None, None, 0);
        }
    }

    pub fn status(&self) -> LanSyncStatusDto {
        let identity = self.identity.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let paired_count = self
            .pairing
            .list_devices()
            .map(|list| list.into_iter().filter(|d| !d.revoked).count())
            .unwrap_or(0);

        let guard = self.running.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(hub) = guard.as_ref() {
            LanSyncStatusDto {
                running: true,
                port: hub.port,
                urls: hub.urls.clone(),
                tls_fingerprint: hub.state.identity.fingerprint.clone(),
                tls_fp_short: hub.state.identity.fp_short.clone(),
                mdns_active: hub.mdns.is_some(),
                hub_device_id: self.hub_device_id.clone(),
                hub_name: self.hub_name.clone(),
                connected_count: hub.state.connected_count(),
                paired_count,
                last_sync_at: *hub.state.last_sync_at.lock().unwrap_or_else(|e| e.into_inner()),
            }
        } else {
            LanSyncStatusDto {
                running: false,
                port: 27443,
                urls: Vec::new(),
                tls_fingerprint: identity.as_ref().map(|i| i.fingerprint.clone()).unwrap_or_default(),
                tls_fp_short: identity.as_ref().map(|i| i.fp_short.clone()).unwrap_or_default(),
                mdns_active: false,
                hub_device_id: self.hub_device_id.clone(),
                hub_name: self.hub_name.clone(),
                connected_count: 0,
                paired_count,
                last_sync_at: None,
            }
        }
    }

    pub fn create_pairing_qr(
        &self,
        allowed_vault_ids: Vec<String>,
        ttl_secs: u64,
    ) -> Result<PairingSessionDto, String> {
        let st = self.status();
        if !st.running {
            return Err("Start the LAN Sync Hub before generating a pairing QR code.".to_string());
        }
        let valid_vaults = self.pool.list_vault_ids();
        let filtered: Vec<String> = allowed_vault_ids
            .into_iter()
            .filter(|id| valid_vaults.iter().any(|v| v == id))
            .collect();
        self.pairing.create_pairing_session(
            &st.hub_device_id,
            &st.hub_name,
            st.urls,
            st.port,
            &st.tls_fingerprint,
            filtered,
            ttl_secs,
        )
    }

    pub fn list_paired_devices(&self) -> Result<Vec<PairedDeviceDto>, String> {
        let devices = self.pairing.list_devices()?;
        let guard = self.running.lock().unwrap_or_else(|e| e.into_inner());
        let state = guard.as_ref().map(|h| Arc::clone(&h.state));
        drop(guard);

        Ok(devices
            .into_iter()
            .map(|d| {
                let online = state
                    .as_ref()
                    .is_some_and(|s| !d.revoked && s.is_device_online(&d.device_id));
                PairedDeviceDto {
                    device_id: d.device_id,
                    device_name: d.device_name,
                    device_type: d.device_type,
                    allowed_vault_ids: d.allowed_vault_ids,
                    last_seen_at: d.last_seen_at,
                    last_sync_hlc: d.last_sync_hlc,
                    revoked: d.revoked,
                    online,
                }
            })
            .collect())
    }

    pub fn update_device_vaults(&self, device_id: &str, allowed_vault_ids: Vec<String>) -> Result<bool, String> {
        self.pairing.update_device_vaults(device_id, &allowed_vault_ids)
    }

    pub fn revoke_device(&self, device_id: &str) -> Result<bool, String> {
        let revoked = self.pairing.revoke_device(device_id)?;
        let state = self
            .running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .map(|h| Arc::clone(&h.state));
        if let Some(s) = state {
            s.kick_device(device_id);
            s.emit_activity("device_revoked", Some(device_id.to_string()), None, None, 0);
        }
        Ok(revoked)
    }

    pub fn diagnostics(&self) -> LanDiagnosticsDto {
        let st = self.status();
        network::collect_diagnostics(
            st.running,
            st.port,
            st.mdns_active,
            &st.tls_fingerprint,
            &st.tls_fp_short,
        )
    }

    /// Broadcasts newly committed local PC ops on `vault_id` to connected LAN clients.
    #[allow(dead_code)]
    pub fn broadcast_local_ops(&self, vault_id: &str, ops: &[SyncOp]) {
        let state = self
            .running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .map(|h| Arc::clone(&h.state));
        if let Some(s) = state {
            s.broadcast_ops(vault_id, ops, None);
        }
    }
}

fn build_router(state: Arc<LanSyncHubState>) -> Router {
    Router::new()
        .route("/api/v1/health", get(handle_health))
        .route("/api/v1/pair/complete", post(handle_pair_complete))
        .route("/api/v1/sync/snapshot/{vault_id}", get(handle_get_snapshot))
        .route("/api/v1/sync/delta", post(handle_sync_delta))
        .route(
            "/api/v1/blobs/{vault_id}/{sha256}",
            get(handle_get_blob).put(handle_put_blob),
        )
        .route("/api/v1/docs/{vault_id}/sync", post(handle_doc_sync))
        .route("/api/v1/sync/live", get(handle_ws_live))
        .layer(DefaultBodyLimit::max(MAX_BLOB_BYTES))
        .with_state(state)
}

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    raw.strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn err_resp(code: u16, msg: impl Into<String>) -> Response {
    let status = StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let safe_msg = redact_secrets(&msg.into());
    (status, Json(json!({ "error": safe_msg }))).into_response()
}

async fn handle_health(State(state): State<Arc<LanSyncHubState>>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "protocolVersion": 1,
        "hubDeviceId": state.hub_device_id,
        "hubName": state.hub_name,
        "fpShort": state.identity.fp_short,
        "connectedCount": state.connected_count(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairCompleteReq {
    token: String,
    device_id: Option<String>,
    device_name: String,
    device_type: String,
}

async fn handle_pair_complete(
    State(state): State<Arc<LanSyncHubState>>,
    Json(req): Json<PairCompleteReq>,
) -> Response {
    match state.pairing.consume_pairing_token(
        &req.token,
        req.device_id.as_deref(),
        &req.device_name,
        &req.device_type,
    ) {
        Ok((record, device_token)) => {
            let dto = PairedDeviceDto {
                device_id: record.device_id.clone(),
                device_name: record.device_name.clone(),
                device_type: record.device_type.clone(),
                allowed_vault_ids: record.allowed_vault_ids.clone(),
                last_seen_at: record.last_seen_at,
                last_sync_hlc: record.last_sync_hlc,
                revoked: false,
                online: false,
            };
            if let Some(cb) = &state.callbacks.on_paired {
                cb(dto);
            }
            state.emit_activity(
                "device_paired",
                Some(record.device_id.clone()),
                Some(record.device_name.clone()),
                None,
                0,
            );
            Json(json!({
                "deviceId": record.device_id,
                "deviceToken": device_token,
                "allowedVaultIds": record.allowed_vault_ids,
                "hubDeviceId": state.hub_device_id,
                "hubName": state.hub_name,
            }))
            .into_response()
        }
        Err((code, msg)) => err_resp(code, msg),
    }
}

async fn handle_get_snapshot(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    AxumPath(vault_id): AxumPath<String>,
) -> Response {
    let Some(token) = extract_bearer(&headers) else {
        return err_resp(401, "Missing Bearer token.");
    };
    let dev = match state.pairing.authenticate_device_for_vault(&token, &vault_id) {
        Ok(d) => d,
        Err((c, m)) => return err_resp(c, m),
    };
    let resolved = match state.pool.resolve(&vault_id) {
        Ok(r) => r,
        Err(e) => return err_resp(404, e),
    };
    let store = resolved.store;
    let root_dir = resolved.root_dir;
    let vid = resolved.vault_id;
    let res = tokio::task::spawn_blocking(move || {
        sync_v2::export_vault_snapshot(&store, &vid, Some(&root_dir))
    })
    .await;
    match res {
        Ok(Ok(bundle)) => {
            state.pairing.touch_device(&dev.device_id, Some(&bundle.hub_hlc));
            state.record_sync_now();
            Json(bundle).into_response()
        }
        Ok(Err(e)) => err_resp(500, e.to_string()),
        Err(e) => err_resp(500, e.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeltaReq {
    vault_id: String,
    #[serde(default)]
    since_seq: i64,
    #[serde(default)]
    ops: Vec<SyncOp>,
}

async fn handle_sync_delta(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    Json(req): Json<DeltaReq>,
) -> Response {
    let Some(token) = extract_bearer(&headers) else {
        return err_resp(401, "Missing Bearer token.");
    };
    let dev = match state
        .pairing
        .authenticate_device_for_vault(&token, &req.vault_id)
    {
        Ok(d) => d,
        Err((c, m)) => return err_resp(c, m),
    };
    let resolved = match state.pool.resolve(&req.vault_id) {
        Ok(r) => r,
        Err(e) => return err_resp(404, e),
    };
    let store = resolved.store;
    let is_active = resolved.is_active_ui_vault;
    let incoming = req.ops;
    let since_seq = req.since_seq;
    let dev_id = dev.device_id.clone();

    let result = tokio::task::spawn_blocking(move || {
        let report = store.sync_v2_apply_remote_ops(&incoming, SyncOrigin::Remote)?;
        let pulled = store.sync_v2_pull_ops(since_seq, Some(&dev_id), 1000)?;
        let latest = store.sync_v2_latest_seq()?;
        Ok::<_, ferro_core::CoreError>((report, pulled, latest))
    })
    .await;

    match result {
        Ok(Ok((report, pulled, latest))) => {
            let last_hlc = report.applied_ops.last().map(|o| o.hlc_ts.as_str());
            state.pairing.touch_device(&dev.device_id, last_hlc);
            state.record_sync_now();

            if report.applied > 0 {
                state.broadcast_ops(&req.vault_id, &report.applied_ops, Some(&dev.device_id));
                if is_active
                    && let Some(cb) = &state.callbacks.on_vault_changed
                {
                    cb(&req.vault_id, "lan_sync_delta");
                }
                state.emit_activity(
                    "delta_synced",
                    Some(dev.device_id),
                    Some(dev.device_name),
                    Some(req.vault_id.clone()),
                    report.applied,
                );
            }

            Json(json!({
                "vaultId": req.vault_id,
                "report": report,
                "ops": pulled,
                "latestSyncSeq": latest,
            }))
            .into_response()
        }
        Ok(Err(e)) => err_resp(500, e.to_string()),
        Err(e) => err_resp(500, e.to_string()),
    }
}

async fn handle_get_blob(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    AxumPath((vault_id, sha256)): AxumPath<(String, String)>,
) -> Response {
    let Some(token) = extract_bearer(&headers) else {
        return err_resp(401, "Missing Bearer token.");
    };
    if let Err((c, m)) = state.pairing.authenticate_device_for_vault(&token, &vault_id) {
        return err_resp(c, m);
    }
    let resolved = match state.pool.resolve(&vault_id) {
        Ok(r) => r,
        Err(e) => return err_resp(404, e),
    };
    match sync_v2::blobs::read_blob_bytes(&resolved.root_dir, &sha256) {
        Ok(Some(bytes)) => {
            let actual = sha256_hex(&bytes);
            if !actual.eq_ignore_ascii_case(sha256.trim()) {
                return err_resp(500, "Stored blob failed integrity check.");
            }
            (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "application/octet-stream")],
                bytes,
            )
                .into_response()
        }
        Ok(None) => err_resp(404, "Blob not found."),
        Err(e) => err_resp(400, e.to_string()),
    }
}

async fn handle_put_blob(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    AxumPath((vault_id, sha256)): AxumPath<(String, String)>,
    body: Bytes,
) -> Response {
    let Some(token) = extract_bearer(&headers) else {
        return err_resp(401, "Missing Bearer token.");
    };
    let dev = match state.pairing.authenticate_device_for_vault(&token, &vault_id) {
        Ok(d) => d,
        Err((c, m)) => return err_resp(c, m),
    };
    let resolved = match state.pool.resolve(&vault_id) {
        Ok(r) => r,
        Err(e) => return err_resp(404, e),
    };
    match sync_v2::blobs::store_verified_blob(&resolved.root_dir, &sha256, &body) {
        Ok(stored_sha) => {
            state.pairing.touch_device(&dev.device_id, None);
            Json(json!({ "ok": true, "sha256": stored_sha, "sizeBytes": body.len() })).into_response()
        }
        Err(e) => err_resp(400, e.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DocSyncReq {
    rel_path: String,
    content: String,
    base_sha256: Option<String>,
    date_ymd: String,
}

async fn handle_doc_sync(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    AxumPath(vault_id): AxumPath<String>,
    Json(req): Json<DocSyncReq>,
) -> Response {
    let Some(token) = extract_bearer(&headers) else {
        return err_resp(401, "Missing Bearer token.");
    };
    let dev = match state.pairing.authenticate_device_for_vault(&token, &vault_id) {
        Ok(d) => d,
        Err((c, m)) => return err_resp(c, m),
    };
    let resolved = match state.pool.resolve(&vault_id) {
        Ok(r) => r,
        Err(e) => return err_resp(404, e),
    };
    let docs_root = resolved.root_dir.join("Docs");
    let dev_name = dev.device_name.clone();
    let content_sha = sha256_hex(req.content.as_bytes());
    let guard_map = Arc::clone(&state.docs_write_guard);

    let res = tokio::task::spawn_blocking(move || {
        let sync_res = sync_v2::apply_remote_doc_sync(
            &docs_root,
            &req.rel_path,
            &req.content,
            req.base_sha256.as_deref(),
            &dev_name,
            &req.date_ymd,
        )?;
        // Register written file(s) in ReloadGuard so file watcher does not echo-loop.
        if let Ok(mut guard) = guard_map.lock() {
            let now = Instant::now();
            match &sync_res {
                DocSyncResult::Updated { rel_path, .. } => {
                    guard.insert(docs_root.join(rel_path), (content_sha.clone(), now));
                }
                DocSyncResult::ConflictCopyCreated { conflict_path, .. } => {
                    guard.insert(docs_root.join(conflict_path), (content_sha.clone(), now));
                }
                DocSyncResult::Unchanged { .. } => {}
            }
        }
        Ok::<_, ferro_core::CoreError>(sync_res)
    })
    .await;

    match res {
        Ok(Ok(doc_res)) => {
            state.pairing.touch_device(&dev.device_id, None);
            state.record_sync_now();
            if resolved.is_active_ui_vault
                && let Some(cb) = &state.callbacks.on_vault_changed
            {
                cb(&vault_id, "lan_sync_doc");
            }
            state.emit_activity("doc_synced", Some(dev.device_id), Some(dev.device_name), Some(vault_id), 1);
            Json(doc_res).into_response()
        }
        Ok(Err(e)) => err_resp(400, e.to_string()),
        Err(e) => err_resp(500, e.to_string()),
    }
}

#[derive(Deserialize)]
struct WsQuery {
    token: Option<String>,
}

async fn handle_ws_live(
    State(state): State<Arc<LanSyncHubState>>,
    headers: HeaderMap,
    Query(query): Query<WsQuery>,
    ws: WebSocketUpgrade,
) -> Response {
    let token = extract_bearer(&headers).or(query.token);
    let Some(token) = token else {
        return err_resp(401, "Missing Bearer token for WebSocket.");
    };
    let dev = match state.pairing.authenticate_device(&token) {
        Ok(d) => d,
        Err((c, m)) => return err_resp(c, m),
    };

    ws.max_message_size(MAX_WS_FRAME_BYTES)
        .max_frame_size(MAX_WS_FRAME_BYTES)
        .on_upgrade(move |socket| handle_ws_socket(state, dev.device_id, dev.device_name, socket))
}

async fn handle_ws_socket(
    state: Arc<LanSyncHubState>,
    device_id: String,
    device_name: String,
    socket: WebSocket,
) {
    let (mut sender, mut receiver) = socket.split();
    let (mut out_rx, mut kick_rx) = state.register_ws(&device_id);
    state.pairing.touch_device(&device_id, None);
    state.emit_activity(
        "device_connected",
        Some(device_id.clone()),
        Some(device_name.clone()),
        None,
        0,
    );

    let welcome = json!({
        "type": "hello",
        "hubDeviceId": state.hub_device_id,
        "hubName": state.hub_name,
        "deviceId": device_id,
    })
    .to_string();
    let _ = sender.send(Message::Text(welcome.into())).await;

    loop {
        tokio::select! {
            _ = kick_rx.recv() => {
                let _ = sender.send(Message::Close(None)).await;
                break;
            }
            Some(msg) = out_rx.recv() => {
                let WsOutbound::Text(txt) = msg;
                if txt.len() > MAX_WS_FRAME_BYTES {
                    continue;
                }
                if sender.send(Message::Text(txt.into())).await.is_err() {
                    break;
                }
            }
            incoming = receiver.next() => {
                let Some(Ok(frame)) = incoming else {
                    break;
                };
                match frame {
                    Message::Binary(_) => {
                        let _ = sender.send(Message::Text(
                            json!({"type": "error", "error": "Binary frames are forbidden on WebSocket. Use HTTPS /api/v1/blobs."}).to_string().into()
                        )).await;
                    }
                    Message::Text(raw) => {
                        if raw.len() > MAX_WS_FRAME_BYTES {
                            let _ = sender.send(Message::Text(
                                json!({"type": "error", "error": "Frame exceeds 64KB limit."}).to_string().into()
                            )).await;
                            continue;
                        }
                        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                            let msg_type = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");
                            if msg_type == "ping" {
                                let _ = sender.send(Message::Text(json!({"type": "pong"}).to_string().into())).await;
                            } else if msg_type == "delta" {
                                let vault_id = parsed.get("vaultId").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                let ops: Vec<SyncOp> = parsed
                                    .get("ops")
                                    .cloned()
                                    .and_then(|v| serde_json::from_value(v).ok())
                                    .unwrap_or_default();
                                // Re-verify revocation & ACL on every WS delta.
                                let allowed = state
                                    .pairing
                                    .list_devices()
                                    .ok()
                                    .and_then(|list| list.into_iter().find(|d| d.device_id == device_id))
                                    .is_some_and(|d| !d.revoked && d.allowed_vault_ids.iter().any(|v| v == &vault_id));
                                if !allowed {
                                    let _ = sender.send(Message::Text(
                                        json!({"type": "error", "error": "Forbidden vault or revoked device."}).to_string().into()
                                    )).await;
                                    continue;
                                }
                                if let Ok(resolved) = state.pool.resolve(&vault_id) {
                                    let store = resolved.store;
                                    let is_active = resolved.is_active_ui_vault;
                                    if let Ok(Ok(report)) = tokio::task::spawn_blocking(move || {
                                        store.sync_v2_apply_remote_ops(&ops, SyncOrigin::Remote)
                                    }).await {
                                        state.pairing.touch_device(&device_id, report.applied_ops.last().map(|o| o.hlc_ts.as_str()));
                                        state.record_sync_now();
                                        if report.applied > 0 {
                                            state.broadcast_ops(&vault_id, &report.applied_ops, Some(&device_id));
                                            if is_active
                                                && let Some(cb) = &state.callbacks.on_vault_changed
                                            {
                                                cb(&vault_id, "lan_sync_ws");
                                            }
                                            state.emit_activity(
                                                "delta_synced",
                                                Some(device_id.clone()),
                                                Some(device_name.clone()),
                                                Some(vault_id.clone()),
                                                report.applied,
                                            );
                                        }
                                        let ack = json!({
                                            "type": "ack",
                                            "vaultId": vault_id,
                                            "applied": report.applied,
                                            "skipped": report.skipped,
                                            "latestSyncSeq": report.latest_sync_seq,
                                        })
                                        .to_string();
                                        let _ = sender.send(Message::Text(ack.into())).await;
                                    }
                                }
                            }
                        }
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
        }
    }

    state.unregister_ws(&device_id);
    state.emit_activity(
        "device_disconnected",
        Some(device_id),
        Some(device_name),
        None,
        0,
    );
}
