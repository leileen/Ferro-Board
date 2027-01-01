use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use ferro_core::ProjectStore;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use rand::RngCore;
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::commands::map_err;
use crate::util::{emit_state_changed, now_millis, read_json_or_default, write_bytes_atomic, write_json_atomic};

const FEED_FORMAT: &str = "ferro-sync-v1";
const KDF_NAME: &str = "argon2id-v19";
const SYNC_KEYRING_SERVICE: &str = "FerroBoard Sync";
const MAX_LOGS: usize = 50;
const EXPORT_BATCH_SIZE: u32 = 5_000;
const CLOUD_READ_RETRIES: usize = 3;
const CLOUD_READ_RETRY_DELAY: Duration = Duration::from_millis(300);

fn sync_mutex() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

struct SyncingGuard<'a> {
    flag: &'a AtomicBool,
}

impl<'a> SyncingGuard<'a> {
    fn acquire(flag: &'a AtomicBool) -> Self {
        flag.store(true, Ordering::SeqCst);
        Self { flag }
    }
}

impl Drop for SyncingGuard<'_> {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncPeerInfo {
    pub device_id: String,
    pub last_seen_at: u64,
    pub encrypted: bool,
    pub line_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncLogEntry {
    pub at: u64,
    pub status: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SyncStateFile {
    pub enabled: bool,
    pub folder_path: Option<String>,
    pub e2e_enabled: bool,
    pub last_synced_at: Option<u64>,
    pub last_error: Option<String>,
    pub peers: HashMap<String, SyncPeerInfo>,
    pub logs: Vec<SyncLogEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatusDto {
    pub enabled: bool,
    pub folder_path: Option<String>,
    pub e2e_enabled: bool,
    pub has_passphrase: bool,
    pub device_id: String,
    pub last_synced_at: Option<u64>,
    pub last_error: Option<String>,
    pub peers: Vec<SyncPeerInfo>,
    pub logs: Vec<SyncLogEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRunSummary {
    pub pushed_lines: usize,
    pub applied_lines: u32,
    pub skipped_lines: u32,
    pub older_lines: u32,
    pub refused_lines: u32,
    pub peers_seen: usize,
    pub errors: Vec<String>,
    pub feed_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedBlob {
    pub salt_b64: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncFeedEnvelope {
    pub format: String,
    pub device_id: String,
    pub updated_at: u64,
    pub encrypted: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kdf: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub salt_b64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nonce_b64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ciphertext_b64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<Vec<serde_json::Value>>,
}

// ── Keyring Passphrase Storage ──────────────────────────────────────────────

pub fn save_passphrase_for_vault(vault_id: &str, passphrase: &str) -> Result<(), String> {
    if passphrase.trim().is_empty() {
        return Err("Passphrase cannot be empty.".to_string());
    }
    let account = crate::vault::sync_keyring_account(vault_id);
    let entry = keyring::Entry::new(SYNC_KEYRING_SERVICE, &account)
        .map_err(|e| format!("Failed to open OS credential store: {e}"))?;
    entry
        .set_password(passphrase)
        .map_err(|e| format!("Failed to store sync passphrase in credential store: {e}"))
}

pub fn load_passphrase_for_vault(vault_id: &str) -> Result<Option<String>, String> {
    let account = crate::vault::sync_keyring_account(vault_id);
    let entry = keyring::Entry::new(SYNC_KEYRING_SERVICE, &account)
        .map_err(|e| format!("Failed to open OS credential store: {e}"))?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read sync passphrase: {e}")),
    }
}

pub fn delete_passphrase_for_vault(vault_id: &str) -> Result<(), String> {
    let account = crate::vault::sync_keyring_account(vault_id);
    let entry = keyring::Entry::new(SYNC_KEYRING_SERVICE, &account)
        .map_err(|e| format!("Failed to open OS credential store: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to delete sync passphrase: {e}")),
    }
}

pub fn has_passphrase_for_vault(vault_id: &str) -> bool {
    load_passphrase_for_vault(vault_id).ok().flatten().is_some()
}

#[allow(dead_code)]
pub fn save_passphrase(passphrase: &str) -> Result<(), String> {
    save_passphrase_for_vault(crate::vault::DEFAULT_VAULT_ID, passphrase)
}

#[allow(dead_code)]
pub fn load_passphrase() -> Result<Option<String>, String> {
    load_passphrase_for_vault(crate::vault::DEFAULT_VAULT_ID)
}

#[allow(dead_code)]
pub fn delete_passphrase() -> Result<(), String> {
    delete_passphrase_for_vault(crate::vault::DEFAULT_VAULT_ID)
}

#[allow(dead_code)]
pub fn has_passphrase() -> bool {
    has_passphrase_for_vault(crate::vault::DEFAULT_VAULT_ID)
}

// ── Argon2id + AES-256-GCM ──────────────────────────────────────────────────

pub fn derive_key_argon2id(passphrase: &str, salt: &[u8; 16]) -> Result<[u8; 32], String> {
    let params = Params::new(19_456, 2, 1, Some(32))
        .map_err(|e| format!("Invalid Argon2id parameters: {e}"))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; 32];
    argon2
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|e| format!("Key derivation failed: {e}"))?;
    Ok(key)
}

pub fn encrypt_payload(plaintext: &[u8], passphrase: &str) -> Result<EncryptedBlob, String> {
    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce_bytes);

    let key = derive_key_argon2id(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| format!("Failed to initialize AES-256-GCM: {e}"))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|_| "AES-256-GCM encryption failed.".to_string())?;

    Ok(EncryptedBlob {
        salt_b64: BASE64.encode(salt),
        nonce_b64: BASE64.encode(nonce_bytes),
        ciphertext_b64: BASE64.encode(ciphertext),
    })
}

pub fn decrypt_payload(blob: &EncryptedBlob, passphrase: &str) -> Result<Vec<u8>, String> {
    let salt_vec = BASE64
        .decode(&blob.salt_b64)
        .map_err(|_| "Corrupted sync feed: invalid salt encoding.".to_string())?;
    let nonce_vec = BASE64
        .decode(&blob.nonce_b64)
        .map_err(|_| "Corrupted sync feed: invalid nonce encoding.".to_string())?;
    let ciphertext = BASE64
        .decode(&blob.ciphertext_b64)
        .map_err(|_| "Corrupted sync feed: invalid ciphertext encoding.".to_string())?;

    let salt: [u8; 16] = salt_vec
        .try_into()
        .map_err(|_| "Corrupted sync feed: invalid salt length.".to_string())?;
    if nonce_vec.len() != 12 {
        return Err("Corrupted sync feed: invalid nonce length.".to_string());
    }

    let key = derive_key_argon2id(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| format!("Failed to initialize AES-256-GCM: {e}"))?;
    let nonce = Nonce::from_slice(&nonce_vec);
    cipher.decrypt(nonce, ciphertext.as_ref()).map_err(|_| {
        "Decryption failed: wrong passphrase or corrupted sync feed.".to_string()
    })
}

// ── State & Cloud Retry Helpers ─────────────────────────────────────────────

pub fn load_sync_state(path: &Path) -> Result<SyncStateFile, String> {
    read_json_or_default(path)
}

pub fn save_sync_state(path: &Path, state: &SyncStateFile) -> Result<(), String> {
    write_json_atomic(path, state)
}

fn push_log(state: &mut SyncStateFile, status: &str, message: impl Into<String>) {
    state.logs.insert(
        0,
        SyncLogEntry {
            at: now_millis(),
            status: status.to_string(),
            message: message.into(),
        },
    );
    if state.logs.len() > MAX_LOGS {
        state.logs.truncate(MAX_LOGS);
    }
}

fn is_transient_cloud_lock(err: &std::io::Error) -> bool {
    matches!(err.kind(), ErrorKind::PermissionDenied | ErrorKind::WouldBlock)
        || matches!(err.raw_os_error(), Some(32) | Some(33))
}

pub fn read_bytes_with_retry(
    path: &Path,
    max_retries: usize,
    delay: Duration,
) -> Result<Vec<u8>, String> {
    let mut attempt = 0usize;
    loop {
        match fs::read(path) {
            Ok(bytes) => return Ok(bytes),
            Err(err) if attempt < max_retries && is_transient_cloud_lock(&err) => {
                attempt += 1;
                thread::sleep(delay);
            }
            Err(err) => {
                return Err(format!("Failed to read sync feed {}: {err}", path.display()));
            }
        }
    }
}

fn export_all_local_changes(store: &ProjectStore) -> Result<Vec<serde_json::Value>, String> {
    let mut out = Vec::new();
    let mut cursor: i64 = 0;
    loop {
        let batch = store
            .export_device_changes(cursor, EXPORT_BATCH_SIZE)
            .map_err(map_err)?;
        if batch.is_empty() {
            break;
        }
        let max_seq = batch
            .iter()
            .filter_map(|r| r.get("seq").and_then(serde_json::Value::as_i64))
            .max();
        let count = batch.len();
        out.extend(batch);
        match max_seq {
            Some(seq) if seq > cursor && count == EXPORT_BATCH_SIZE as usize => {
                cursor = seq;
            }
            _ => break,
        }
    }
    Ok(out)
}

pub fn feeds_dir(sync_folder: &Path) -> PathBuf {
    sync_folder.join("feeds")
}

// ── Core Sync Cycle ─────────────────────────────────────────────────────────

#[allow(dead_code)]
pub fn sync_once_with_passphrase(
    store: &ProjectStore,
    state_path: &Path,
    is_syncing: &AtomicBool,
    passphrase_override: Option<&str>,
) -> Result<SyncRunSummary, String> {
    sync_once_with_passphrase_for_vault(
        crate::vault::DEFAULT_VAULT_ID,
        store,
        state_path,
        is_syncing,
        passphrase_override,
    )
}

pub fn sync_once_with_passphrase_for_vault(
    vault_id: &str,
    store: &ProjectStore,
    state_path: &Path,
    is_syncing: &AtomicBool,
    passphrase_override: Option<&str>,
) -> Result<SyncRunSummary, String> {
    let _guard = sync_mutex()
        .lock()
        .unwrap_or_else(|e| e.into_inner());

    let mut state = load_sync_state(state_path)?;
    let Some(folder_str) = state.folder_path.clone().filter(|s| !s.trim().is_empty()) else {
        return Err("Sync folder path is not configured.".to_string());
    };
    let folder = PathBuf::from(&folder_str);
    let feeds_path = feeds_dir(&folder);
    fs::create_dir_all(&feeds_path)
        .map_err(|e| format!("Failed to create sync feeds directory {}: {e}", feeds_path.display()))?;

    let local_device = store.device_id().map_err(map_err)?;
    let passphrase: Option<String> = match passphrase_override {
        Some(pw) => Some(pw.to_string()),
        None => load_passphrase_for_vault(vault_id).ok().flatten(),
    };

    let mut summary = SyncRunSummary {
        pushed_lines: 0,
        applied_lines: 0,
        skipped_lines: 0,
        older_lines: 0,
        refused_lines: 0,
        peers_seen: 0,
        errors: Vec::new(),
        feed_file: None,
    };

    // 1. PUSH: Write strictly this device's own feed file atomically (.tmp -> rename).
    let local_lines = export_all_local_changes(store)?;
    summary.pushed_lines = local_lines.len();
    let local_feed_path = feeds_path.join(format!("{local_device}.ferro-feed"));

    let envelope = if state.e2e_enabled {
        let Some(ref pw) = passphrase else {
            let msg = "E2E encryption is enabled, but no sync passphrase is saved.".to_string();
            state.last_error = Some(msg.clone());
            push_log(&mut state, "error", msg.clone());
            save_sync_state(state_path, &state)?;
            return Err(msg);
        };
        let payload = serde_json::to_vec(&local_lines)
            .map_err(|e| format!("Failed to serialize sync payload: {e}"))?;
        let blob = encrypt_payload(&payload, pw)?;
        SyncFeedEnvelope {
            format: FEED_FORMAT.to_string(),
            device_id: local_device.clone(),
            updated_at: now_millis(),
            encrypted: true,
            kdf: Some(KDF_NAME.to_string()),
            salt_b64: Some(blob.salt_b64),
            nonce_b64: Some(blob.nonce_b64),
            ciphertext_b64: Some(blob.ciphertext_b64),
            lines: None,
        }
    } else {
        SyncFeedEnvelope {
            format: FEED_FORMAT.to_string(),
            device_id: local_device.clone(),
            updated_at: now_millis(),
            encrypted: false,
            kdf: None,
            salt_b64: None,
            nonce_b64: None,
            ciphertext_b64: None,
            lines: Some(local_lines),
        }
    };

    let env_bytes = serde_json::to_vec(&envelope)
        .map_err(|e| format!("Failed to serialize sync envelope: {e}"))?;
    write_bytes_atomic(&local_feed_path, &env_bytes)?;
    summary.feed_file = Some(local_feed_path.to_string_lossy().into_owned());

    // 2. PULL: Read peer feed files (with cloud-lock retry) and apply via HLC/LWW.
    let entries = fs::read_dir(&feeds_path)
        .map_err(|e| format!("Failed to list sync feeds directory: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("ferro-feed") {
            continue;
        }
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        if stem.is_empty() || stem == local_device {
            continue;
        }

        let raw = match read_bytes_with_retry(&path, CLOUD_READ_RETRIES, CLOUD_READ_RETRY_DELAY) {
            Ok(bytes) => bytes,
            Err(err) => {
                summary.errors.push(err);
                continue;
            }
        };

        let env: SyncFeedEnvelope = match serde_json::from_slice(&raw) {
            Ok(e) => e,
            Err(err) => {
                summary.errors.push(format!(
                    "Skipped malformed peer feed {}: {err}",
                    path.file_name().and_then(|n| n.to_str()).unwrap_or("?")
                ));
                continue;
            }
        };

        if env.device_id == local_device {
            continue;
        }

        let lines: Vec<serde_json::Value> = if env.encrypted {
            let Some(ref pw) = passphrase else {
                summary.errors.push(format!(
                    "Encrypted feed from {} requires a sync passphrase.",
                    env.device_id
                ));
                continue;
            };
            let blob = EncryptedBlob {
                salt_b64: env.salt_b64.clone().unwrap_or_default(),
                nonce_b64: env.nonce_b64.clone().unwrap_or_default(),
                ciphertext_b64: env.ciphertext_b64.clone().unwrap_or_default(),
            };
            match decrypt_payload(&blob, pw) {
                Ok(plaintext) => match serde_json::from_slice(&plaintext) {
                    Ok(parsed) => parsed,
                    Err(err) => {
                        summary.errors.push(format!(
                            "Decrypted payload from {} is invalid JSON: {err}",
                            env.device_id
                        ));
                        continue;
                    }
                },
                Err(err) => {
                    summary.errors.push(format!("Peer {}: {err}", env.device_id));
                    continue;
                }
            }
        } else {
            env.lines.unwrap_or_default()
        };

        summary.peers_seen += 1;
        state.peers.insert(
            env.device_id.clone(),
            SyncPeerInfo {
                device_id: env.device_id.clone(),
                last_seen_at: env.updated_at,
                encrypted: env.encrypted,
                line_count: lines.len(),
            },
        );

        // Guard: suppress Automation Engine while applying synced changes!
        let apply_result = {
            let _syncing = SyncingGuard::acquire(is_syncing);
            store.apply_sync_changes(&lines)
        };

        match apply_result {
            Ok(res) => {
                summary.applied_lines += res.applied;
                summary.skipped_lines += res.skipped;
                summary.older_lines += res.older;
                summary.refused_lines += res.refused;
            }
            Err(err) => {
                summary.errors.push(format!(
                    "Failed applying feed from {}: {err}",
                    env.device_id
                ));
            }
        }
    }

    state.last_synced_at = Some(now_millis());
    if summary.errors.is_empty() {
        state.last_error = None;
        push_log(
            &mut state,
            "ok",
            format!(
                "Synced: pushed {}, applied {}, peers {}",
                summary.pushed_lines, summary.applied_lines, summary.peers_seen
            ),
        );
    } else {
        let combined = summary.errors.join(" | ");
        state.last_error = Some(combined.clone());
        push_log(&mut state, "error", combined);
    }

    save_sync_state(state_path, &state)?;
    Ok(summary)
}

pub fn build_status_for_vault(
    vault_id: &str,
    store: &ProjectStore,
    state_path: &Path,
) -> Result<SyncStatusDto, String> {
    let state = load_sync_state(state_path)?;
    let device_id = store.device_id().map_err(map_err)?;
    let mut peers: Vec<SyncPeerInfo> = state.peers.into_values().collect();
    peers.sort_by(|a, b| b.last_seen_at.cmp(&a.last_seen_at));
    Ok(SyncStatusDto {
        enabled: state.enabled,
        folder_path: state.folder_path,
        e2e_enabled: state.e2e_enabled,
        has_passphrase: has_passphrase_for_vault(vault_id),
        device_id,
        last_synced_at: state.last_synced_at,
        last_error: state.last_error,
        peers,
        logs: state.logs,
    })
}

pub fn spawn_sync_worker(
    app_handle: AppHandle,
    vault: crate::vault::VaultHandle,
    is_syncing: Arc<AtomicBool>,
    background_paused: Arc<AtomicBool>,
    is_importing: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-sync-worker".into())
        .spawn(move || {
            let dirty = Arc::new(AtomicBool::new(false));
            let mut watched_dir: Option<PathBuf> = None;
            let mut _watcher: Option<RecommendedWatcher> = None;
            let mut last_periodic = Instant::now();
            let mut last_change_at: Option<Instant> = None;
            let mut last_vault_id = String::new();

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_millis(500));
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                if background_paused.load(Ordering::Relaxed)
                    || is_importing.load(Ordering::Relaxed)
                {
                    continue;
                }

                let snap = crate::vault::snapshot_vault(&vault);
                if snap.vault_id != last_vault_id {
                    last_vault_id = snap.vault_id.clone();
                    watched_dir = None;
                    _watcher = None;
                    last_change_at = None;
                }
                let state_path = snap.root_dir.join("sync-state.json");
                let Ok(cfg) = load_sync_state(&state_path) else {
                    continue;
                };
                if !cfg.enabled {
                    if watched_dir.is_some() {
                        watched_dir = None;
                        _watcher = None;
                    }
                    continue;
                }
                let Some(folder_str) = cfg.folder_path.filter(|s| !s.trim().is_empty()) else {
                    continue;
                };
                let target_feeds = feeds_dir(Path::new(&folder_str));
                if watched_dir.as_ref() != Some(&target_feeds) {
                    let _ = fs::create_dir_all(&target_feeds);
                    let dirty_cb = Arc::clone(&dirty);
                    let watcher_res =
                        notify::recommended_watcher(move |res: notify::Result<Event>| {
                            if let Ok(event) = res {
                                let relevant = event.paths.iter().any(|p| {
                                    p.extension().and_then(|e| e.to_str()) == Some("ferro-feed")
                                });
                                if relevant {
                                    dirty_cb.store(true, Ordering::Relaxed);
                                }
                            }
                        });
                    if let Ok(mut w) = watcher_res {
                        if w.watch(&target_feeds, RecursiveMode::NonRecursive).is_ok() {
                            watched_dir = Some(target_feeds);
                            _watcher = Some(w);
                        }
                    }
                }

                if dirty.swap(false, Ordering::Relaxed) {
                    last_change_at = Some(Instant::now());
                }

                let debounced_ready = last_change_at
                    .is_some_and(|t| t.elapsed() >= Duration::from_millis(1500));
                let periodic_ready = last_periodic.elapsed() >= Duration::from_secs(30);

                if debounced_ready || periodic_ready {
                    last_change_at = None;
                    last_periodic = Instant::now();
                    if let Ok(summary) = sync_once_with_passphrase_for_vault(
                        &snap.vault_id,
                        &snap.store,
                        &state_path,
                        &is_syncing,
                        None,
                    ) && summary.applied_lines > 0
                    {
                        emit_state_changed(&app_handle, &snap.store, "sync", "peer_feed_applied");
                    }
                }
            }
        });

    stop
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::TaskStatus;
    use uuid::Uuid;

    #[test]
    fn e2e_argon2id_aes256gcm_round_trip_and_unique_nonces() {
        let plaintext = br#"[{"entity":"task","title":"Top Secret Roadmap"}]"#;
        let pw = "correct-horse-battery-staple";

        let blob1 = encrypt_payload(plaintext, pw).unwrap();
        let blob2 = encrypt_payload(plaintext, pw).unwrap();
        assert_ne!(blob1.nonce_b64, blob2.nonce_b64, "nonce must be random per write");
        assert_ne!(blob1.salt_b64, blob2.salt_b64, "salt must be random per write");

        let decrypted = decrypt_payload(&blob1, pw).unwrap();
        assert_eq!(decrypted, plaintext);

        let wrong_pw = decrypt_payload(&blob1, "wrong-passphrase");
        assert!(wrong_pw.is_err());

        let mut tampered = blob1.clone();
        tampered.ciphertext_b64.push('A');
        assert!(decrypt_payload(&tampered, pw).is_err());
    }

    #[test]
    fn two_devices_sync_hlc_lww_plaintext_and_e2e_encrypted() {
        let root = std::env::temp_dir().join(format!("ferro-sync-test-{}", Uuid::new_v4()));
        let sync_dir = root.join("cloud-sync");
        let dir_a = root.join("device-a");
        let dir_b = root.join("device-b");
        fs::create_dir_all(&dir_a).unwrap();
        fs::create_dir_all(&dir_b).unwrap();

        let store_a = ProjectStore::open(dir_a.join("A.sqlite").to_string_lossy().into_owned()).unwrap();
        let store_b = ProjectStore::open(dir_b.join("B.sqlite").to_string_lossy().into_owned()).unwrap();
        store_a.set_actor("device-a");
        store_b.set_actor("device-b");

        let state_a = dir_a.join("sync-state.json");
        let state_b = dir_b.join("sync-state.json");
        let pw = "shared-sync-secret-2026";

        for p in [&state_a, &state_b] {
            save_sync_state(
                p,
                &SyncStateFile {
                    enabled: true,
                    folder_path: Some(sync_dir.to_string_lossy().into_owned()),
                    e2e_enabled: true,
                    ..Default::default()
                },
            )
            .unwrap();
        }

        // Device A creates a project and a secret task
        let proj = store_a.create_project("Alpha Sync".into()).unwrap();
        let lanes = store_a.lanes(proj.id.clone()).unwrap();
        let todo = lanes.iter().find(|l| l.status == TaskStatus::Todo).unwrap();
        let task = store_a
            .create_task(todo.id.clone(), "CONFIDENTIAL_PROJECT_OMEGA".into(), false)
            .unwrap();

        let is_syncing = AtomicBool::new(false);
        let push_a = sync_once_with_passphrase(&store_a, &state_a, &is_syncing, Some(pw)).unwrap();
        assert!(push_a.pushed_lines > 0);
        assert!(!is_syncing.load(Ordering::SeqCst));

        // Verify feed file is encrypted on disk (no plaintext task title)
        let feed_path = PathBuf::from(push_a.feed_file.unwrap());
        let feed_raw = fs::read_to_string(&feed_path).unwrap();
        assert!(
            !feed_raw.contains("CONFIDENTIAL_PROJECT_OMEGA"),
            "encrypted feed must not leak plaintext"
        );

        // Wrong passphrase on Device B fails gracefully and keeps DB untouched
        let wrong =
            sync_once_with_passphrase(&store_b, &state_b, &is_syncing, Some("wrong-pw")).unwrap();
        assert!(!wrong.errors.is_empty());
        assert!(store_b.projects(true).unwrap().is_empty());

        // Correct passphrase on Device B merges everything cleanly via HLC/LWW
        let pull_b = sync_once_with_passphrase(&store_b, &state_b, &is_syncing, Some(pw)).unwrap();
        assert!(pull_b.errors.is_empty());
        assert!(pull_b.applied_lines > 0);
        let b_projects = store_b.projects(true).unwrap();
        assert_eq!(b_projects.len(), 1);
        assert_eq!(b_projects[0].name, "Alpha Sync");
        let b_task = store_b.task(task.id.clone()).unwrap().unwrap();
        assert_eq!(b_task.title, "CONFIDENTIAL_PROJECT_OMEGA");

        // Device B updates title, Device A pulls it back via LWW
        let mut edited = b_task;
        edited.title = "RENAMED_ON_DEVICE_B".into();
        store_b.update_task(edited).unwrap();
        sync_once_with_passphrase(&store_b, &state_b, &is_syncing, Some(pw)).unwrap();
        let pull_a = sync_once_with_passphrase(&store_a, &state_a, &is_syncing, Some(pw)).unwrap();
        assert!(pull_a.errors.is_empty());
        assert_eq!(
            store_a.task(task.id).unwrap().unwrap().title,
            "RENAMED_ON_DEVICE_B"
        );

        // Confirm separate feed file per device (zero conflict copies)
        let feed_files: Vec<_> = fs::read_dir(feeds_dir(&sync_dir))
            .unwrap()
            .flatten()
            .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("ferro-feed"))
            .collect();
        assert_eq!(feed_files.len(), 2);

        let _ = fs::remove_dir_all(&root);
    }
}
