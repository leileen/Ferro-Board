//! Mock Mobile Client for live E2E verification against a running Ferro Board LAN Sync Hub.
//!
//! Usage:
//!   cargo run --example mock_lan_client -- \
//!     --url https://127.0.0.1:27443 --fp sha256:... --token <pair_token> \
//!     --vault default --device-name "Pixel 9 Pro" --device-type phone \
//!     --push-task "Live Task from Pixel 9 Pro" --hold-secs 25

use std::sync::Arc;
use std::time::Duration;

use ferro_core::sync_v2::{SyncOp, VaultSnapshotBundle};
use ferro_core::{ProjectStore, TaskStatus};
use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper::body::Bytes;
use hyper::{Method, Request};
use hyper_util::rt::TokioIo;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::Connector;

#[derive(Debug)]
struct PinVerifier {
    expected_fp: String,
    provider: Arc<rustls::crypto::CryptoProvider>,
}

impl PinVerifier {
    fn client_config(expected_fp: &str) -> Arc<ClientConfig> {
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let verifier = Arc::new(Self {
            expected_fp: expected_fp.trim().to_ascii_lowercase(),
            provider: Arc::clone(&provider),
        });
        Arc::new(
            ClientConfig::builder_with_provider(provider)
                .with_safe_default_protocol_versions()
                .unwrap()
                .dangerous()
                .with_custom_certificate_verifier(verifier)
                .with_no_client_auth(),
        )
    }
}

impl ServerCertVerifier for PinVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        let mut h = Sha256::new();
        h.update(end_entity.as_ref());
        let fp = format!("sha256:{}", hex::encode(h.finalize()));
        if fp == self.expected_fp {
            Ok(ServerCertVerified::assertion())
        } else {
            Err(RustlsError::General(format!("Pin mismatch: expected {}, got {fp}", self.expected_fp)))
        }
    }

    fn verify_tls12_signature(
        &self,
        msg: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(msg, cert, dss, &self.provider.signature_verification_algorithms)
    }

    fn verify_tls13_signature(
        &self,
        msg: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(msg, cert, dss, &self.provider.signature_verification_algorithms)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

async fn https_json(
    host_port: &str,
    tls_cfg: &Arc<ClientConfig>,
    method: Method,
    path: &str,
    bearer: Option<&str>,
    body: Option<Value>,
) -> (u16, Value) {
    let tcp = TcpStream::connect(host_port).await.expect("TCP connect failed");
    let connector = TlsConnector::from(Arc::clone(tls_cfg));
    let server_name = ServerName::try_from("ferroboard.local").unwrap();
    let tls = connector.connect(server_name, tcp).await.expect("TLS handshake failed");
    let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tls)).await.unwrap();
    tokio::spawn(async move {
        let _ = conn.await;
    });
    let payload = body.map(|v| v.to_string().into_bytes()).unwrap_or_default();
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("host", host_port)
        .header("content-type", "application/json");
    if let Some(t) = bearer {
        builder = builder.header("authorization", format!("Bearer {t}"));
    }
    let req = builder.body(Full::new(Bytes::from(payload))).unwrap();
    let resp = sender.send_request(req).await.unwrap();
    let status = resp.status().as_u16();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, val)
}

fn arg(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let url = arg(&args, "--url").expect("--url required");
    let fp = arg(&args, "--fp").expect("--fp required");
    let token = arg(&args, "--token");
    let device_token_arg = arg(&args, "--device-token");
    let vault = arg(&args, "--vault").unwrap_or_else(|| "default".into());
    let device_name = arg(&args, "--device-name").unwrap_or_else(|| "Pixel 9 Pro".into());
    let device_type = arg(&args, "--device-type").unwrap_or_else(|| "phone".into());
    let push_task = arg(&args, "--push-task");
    let hold_secs: u64 = arg(&args, "--hold-secs").and_then(|s| s.parse().ok()).unwrap_or(20);

    let host_port = url.trim_start_matches("https://").trim_start_matches("http://").trim_end_matches('/');
    let tls_cfg = PinVerifier::client_config(&fp);

    // 1. Pair via QR single-use token (or use pre-issued --device-token for E2E harness)
    let device_token = if let Some(tok) = device_token_arg {
        println!("USING_DEVICE_TOKEN deviceName={device_name}");
        tok
    } else {
        let pair_tok = token.expect("--token or --device-token required");
        let (code, paired) = https_json(
            host_port,
            &tls_cfg,
            Method::POST,
            "/api/v1/pair/complete",
            None,
            Some(json!({ "token": pair_tok, "deviceName": device_name, "deviceType": device_type })),
        )
        .await;
        assert_eq!(code, 200, "Pairing failed: {paired}");
        let dt = paired["deviceToken"].as_str().unwrap().to_string();
        let did = paired["deviceId"].as_str().unwrap().to_string();
        println!("PAIRED deviceId={did} deviceName={device_name}");
        dt
    };

    // 2. Pull Snapshot Bootstrap
    let (snap_code, snap_val) = https_json(
        host_port,
        &tls_cfg,
        Method::GET,
        &format!("/api/v1/sync/snapshot/{vault}"),
        Some(&device_token),
        None,
    )
    .await;
    assert_eq!(snap_code, 200, "Snapshot failed: {snap_val}");
    let snapshot: VaultSnapshotBundle = serde_json::from_value(snap_val).unwrap();
    let local_store = ProjectStore::open(":memory:".into()).unwrap();
    local_store.sync_v2_import_snapshot(&snapshot).unwrap();
    println!("SNAPSHOT imported watermark={}", snapshot.snapshot_seq);

    // 3. Connect live WSS
    let ws_url = format!("wss://{host_port}/api/v1/sync/live");
    let mut req = ws_url.into_client_request().unwrap();
    req.headers_mut().insert("authorization", format!("Bearer {device_token}").parse().unwrap());
    let (mut ws, _) = tokio_tungstenite::connect_async_tls_with_config(
        req,
        None,
        false,
        Some(Connector::Rustls(Arc::clone(&tls_cfg))),
    )
    .await
    .expect("WSS connect failed");
    if let Some(Ok(hello)) = ws.next().await {
        println!("WS_CONNECTED {}", hello.to_text().unwrap_or(""));
    }

    // 4. Push real task delta over WSS
    if let Some(title) = push_task {
        let projects = local_store.projects(false).unwrap();
        if let Some(proj) = projects.first() {
            let lanes = local_store.lanes(proj.id.clone()).unwrap();
            let todo = lanes.iter().find(|l| l.status == TaskStatus::Todo).or_else(|| lanes.first()).unwrap();
            let created = local_store.create_task(todo.id.clone(), title.clone(), true).unwrap();
            let ops: Vec<SyncOp> = local_store.sync_v2_pull_ops(0, None, 100).unwrap();
            let payload = json!({ "type": "delta", "vaultId": vault, "ops": ops }).to_string();
            let t0 = std::time::Instant::now();
            ws.send(WsMessage::Text(payload.into())).await.unwrap();
            if let Some(Ok(ack)) = ws.next().await {
                println!("TASK_PUSHED id={} title={:?} rtt_ms={} ack={}", created.id, title, t0.elapsed().as_millis(), ack.to_text().unwrap_or(""));
            }
        } else {
            println!("NO_PROJECT_IN_VAULT");
        }
    }

    // Hold WSS open so desktop UI shows device Online real-time.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(hold_secs);
    while tokio::time::Instant::now() < deadline {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(5)) => {
                let _ = ws.send(WsMessage::Text(json!({"type": "ping"}).to_string().into())).await;
            }
            msg = ws.next() => {
                if msg.is_none() {
                    println!("WS_CLOSED_BY_HUB");
                    break;
                }
            }
        }
    }
    let _ = ws.close(None).await;
}
