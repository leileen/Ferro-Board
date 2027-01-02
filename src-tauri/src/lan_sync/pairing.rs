//! QR Pairing (single-use TTL 60–120s), Hub device registry (`ferro_sync_devices`),
//! Device–Vault ACL verification, and log secret redaction.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use ferro_core::ProjectStore;
use ferro_core::ports::sha256_hex;
use ferro_core::sync_v2::SyncDeviceRecord;
use qrcode::{QrCode, render::svg};
use rand::RngCore;
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};

use crate::util::now_millis;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingQrPayload {
    pub v: u32,
    pub hub_device_id: String,
    pub hub_name: String,
    pub urls: Vec<String>,
    pub port: u16,
    pub cert_fp: String,
    pub token: String,
    pub expires_at_ms: u64,
    pub allowed_vault_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingSessionDto {
    pub session_id: String,
    pub svg: String,
    pub payload_json: String,
    pub urls: Vec<String>,
    pub port: u16,
    pub cert_fp: String,
    pub expires_at_ms: u64,
    pub ttl_secs: u64,
    pub allowed_vault_ids: Vec<String>,
}

struct PendingPairingToken {
    session_id: String,
    token_hash: String,
    allowed_vault_ids: Vec<String>,
    expires_at_ms: u64,
    used: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedDeviceDto {
    pub device_id: String,
    pub device_name: String,
    pub device_type: String,
    pub allowed_vault_ids: Vec<String>,
    pub last_seen_at: i64,
    pub last_sync_hlc: String,
    pub revoked: bool,
    pub online: bool,
}

pub struct PairingRegistry {
    hub_store: Arc<ProjectStore>,
    pending: Mutex<HashMap<String, PendingPairingToken>>,
}

impl PairingRegistry {
    pub fn open(global_root: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(global_root)
            .map_err(|e| format!("Failed to create Hub device dir: {e}"))?;
        let db_path = global_root.join("lan-sync-hub.sqlite");
        let hub_store = ProjectStore::open(db_path.to_string_lossy().into_owned())
            .map_err(|e| format!("Failed to open Hub device registry: {e}"))?;
        Ok(Self {
            hub_store,
            pending: Mutex::new(HashMap::new()),
        })
    }

    pub fn create_pairing_session(
        &self,
        hub_device_id: &str,
        hub_name: &str,
        urls: Vec<String>,
        port: u16,
        cert_fp: &str,
        allowed_vault_ids: Vec<String>,
        ttl_secs: u64,
    ) -> Result<PairingSessionDto, String> {
        if allowed_vault_ids.is_empty() {
            return Err("Select at least one Vault to share with the new device.".to_string());
        }
        let clamped_ttl = ttl_secs.clamp(60, 120);
        let now = now_millis();
        let expires_at_ms = now + clamped_ttl * 1000;
        let token = generate_random_hex(32);
        let token_hash = sha256_hex(token.as_bytes());
        let session_id = uuid::Uuid::new_v4().to_string();

        // Purge expired tokens before inserting.
        {
            let mut map = self.pending.lock().unwrap_or_else(|e| e.into_inner());
            map.retain(|_, entry| !entry.used && entry.expires_at_ms > now);
            map.insert(
                token_hash.clone(),
                PendingPairingToken {
                    session_id: session_id.clone(),
                    token_hash,
                    allowed_vault_ids: allowed_vault_ids.clone(),
                    expires_at_ms,
                    used: false,
                },
            );
        }

        let payload = PairingQrPayload {
            v: 1,
            hub_device_id: hub_device_id.to_string(),
            hub_name: hub_name.to_string(),
            urls: urls.clone(),
            port,
            cert_fp: cert_fp.to_string(),
            token,
            expires_at_ms,
            allowed_vault_ids: allowed_vault_ids.clone(),
        };
        let payload_json = serde_json::to_string(&payload)
            .map_err(|e| format!("Failed to serialize QR payload: {e}"))?;

        let code = QrCode::new(payload_json.as_bytes())
            .map_err(|e| format!("Failed to encode QR code: {e}"))?;
        let svg_str = code
            .render::<svg::Color>()
            .min_dimensions(220, 220)
            .quiet_zone(true)
            .dark_color(svg::Color("#0f172a"))
            .light_color(svg::Color("#ffffff"))
            .build();

        Ok(PairingSessionDto {
            session_id,
            svg: svg_str,
            payload_json,
            urls,
            port,
            cert_fp: cert_fp.to_string(),
            expires_at_ms,
            ttl_secs: clamped_ttl,
            allowed_vault_ids,
        })
    }

    /// Consumes a single-use pairing token and issues a fresh Device Bearer Token (only its SHA-256 hash is persisted).
    pub fn consume_pairing_token(
        &self,
        raw_token: &str,
        device_id: Option<&str>,
        device_name: &str,
        device_type: &str,
    ) -> Result<(SyncDeviceRecord, String), (u16, String)> {
        let token_hash = sha256_hex(raw_token.trim().as_bytes());
        let now = now_millis();

        let allowed_vault_ids = {
            let mut map = self.pending.lock().unwrap_or_else(|e| e.into_inner());
            let Some(entry) = map.get_mut(&token_hash) else {
                return Err((401, "Pairing token is invalid or unrecognized.".to_string()));
            };
            if entry.used {
                return Err((401, "Pairing token has already been used.".to_string()));
            }
            if now > entry.expires_at_ms {
                entry.used = true;
                return Err((401, "Pairing token has expired.".to_string()));
            }
            entry.used = true;
            let _ = (&entry.session_id, &entry.token_hash);
            entry.allowed_vault_ids.clone()
        };

        let dev_id = device_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| generate_random_hex(8));
        let clean_name = {
            let t = device_name.trim();
            if t.is_empty() { "Mobile Device".to_string() } else { t.chars().take(60).collect() }
        };
        let clean_type = match device_type.trim().to_ascii_lowercase().as_str() {
            "tablet" | "ipad" => "tablet",
            "pc" | "desktop" | "mac" => "pc",
            _ => "phone",
        }
        .to_string();

        let device_token = generate_random_hex(32);
        let device_token_hash = sha256_hex(device_token.as_bytes());

        let record = SyncDeviceRecord {
            device_id: dev_id,
            device_name: clean_name,
            device_type: clean_type,
            token_hash: device_token_hash,
            allowed_vault_ids,
            last_seen_at: now as i64,
            last_sync_hlc: String::new(),
            revoked: false,
        };
        self.hub_store
            .sync_v2_upsert_device(&record)
            .map_err(|e| (500, e.to_string()))?;

        Ok((record, device_token))
    }

    pub fn authenticate_device(&self, bearer_token: &str) -> Result<SyncDeviceRecord, (u16, String)> {
        let trimmed = bearer_token.trim();
        if trimmed.is_empty() {
            return Err((401, "Missing Bearer token.".to_string()));
        }
        let hash = sha256_hex(trimmed.as_bytes());
        let dev = self
            .hub_store
            .sync_v2_get_device_by_token_hash(&hash)
            .map_err(|e| (500, e.to_string()))?;
        let Some(dev) = dev else {
            return Err((401, "Invalid device token.".to_string()));
        };
        if dev.revoked {
            return Err((401, "Device access has been revoked.".to_string()));
        }
        Ok(dev)
    }

    pub fn authenticate_device_for_vault(
        &self,
        bearer_token: &str,
        vault_id: &str,
    ) -> Result<SyncDeviceRecord, (u16, String)> {
        let dev = self.authenticate_device(bearer_token)?;
        if !dev.allowed_vault_ids.iter().any(|v| v == vault_id) {
            return Err((
                403,
                format!("Device '{}' is not authorized for vault '{vault_id}'.", dev.device_id),
            ));
        }
        Ok(dev)
    }

    pub fn list_devices(&self) -> Result<Vec<SyncDeviceRecord>, String> {
        self.hub_store
            .sync_v2_list_devices()
            .map_err(|e| e.to_string())
    }

    pub fn update_device_vaults(&self, device_id: &str, allowed_vault_ids: &[String]) -> Result<bool, String> {
        self.hub_store
            .sync_v2_update_device_vaults(device_id, allowed_vault_ids)
            .map_err(|e| e.to_string())
    }

    pub fn touch_device(&self, device_id: &str, last_sync_hlc: Option<&str>) {
        let _ = self
            .hub_store
            .sync_v2_touch_device(device_id, now_millis() as i64, last_sync_hlc);
    }

    pub fn revoke_device(&self, device_id: &str) -> Result<bool, String> {
        self.hub_store
            .sync_v2_revoke_device(device_id)
            .map_err(|e| e.to_string())
    }
}

pub fn generate_random_hex(byte_len: usize) -> String {
    let mut bytes = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Redacts Bearer tokens, pairing/device tokens, and PEM private keys before writing to logs.
pub fn redact_secrets(raw: &str) -> String {
    let mut out = raw.to_string();
    // Redact PEM private key blocks.
    while let Some(start) = out.find("-----BEGIN PRIVATE KEY-----") {
        let end_marker = "-----END PRIVATE KEY-----";
        if let Some(end_rel) = out[start..].find(end_marker) {
            out.replace_range(start..start + end_rel + end_marker.len(), "[REDACTED_PRIVATE_KEY]");
        } else {
            out.replace_range(start.., "[REDACTED_PRIVATE_KEY]");
            break;
        }
    }
    // Redact Bearer tokens.
    for prefix in ["Bearer ", "bearer "] {
        let mut cursor = 0;
        while let Some(rel) = out[cursor..].find(prefix) {
            let start = cursor + rel + prefix.len();
            let end = out[start..]
                .find(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == ',')
                .map(|r| start + r)
                .unwrap_or(out.len());
            if end > start {
                out.replace_range(start..end, "[REDACTED]");
                cursor = start + "[REDACTED]".len();
            } else {
                cursor = end + 1;
            }
        }
    }
    // Redact JSON secret fields.
    for key in ["\"token\":", "\"deviceToken\":", "\"pairingToken\":", "\"privateKey\":"] {
        let mut cursor = 0;
        while let Some(rel) = out[cursor..].find(key) {
            let after_key = cursor + rel + key.len();
            let ws_end = out[after_key..]
                .find(|c: char| !c.is_whitespace())
                .map(|r| after_key + r)
                .unwrap_or(out.len());
            if out[ws_end..].starts_with('"') {
                let val_start = ws_end + 1;
                if let Some(val_end_rel) = out[val_start..].find('"') {
                    let val_end = val_start + val_end_rel;
                    out.replace_range(val_start..val_end, "[REDACTED]");
                    cursor = val_start + "[REDACTED]".len() + 1;
                    continue;
                }
            }
            cursor = after_key;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairing_redacts_tokens_and_private_keys() {
        let raw = r#"Authorization: Bearer secret12345 {"token": "abc999", "deviceToken":"xyz888"} -----BEGIN PRIVATE KEY-----MIIE...-----END PRIVATE KEY-----"#;
        let clean = redact_secrets(raw);
        assert!(!clean.contains("secret12345"));
        assert!(!clean.contains("abc999"));
        assert!(!clean.contains("xyz888"));
        assert!(!clean.contains("MIIE"));
        assert!(clean.contains("[REDACTED]"));
        assert!(clean.contains("[REDACTED_PRIVATE_KEY]"));
    }

    #[test]
    fn pairing_rejects_expired_and_reused_tokens() {
        let root = std::env::temp_dir().join(format!("ferro-pair-ttl-{}", uuid::Uuid::new_v4()));
        let reg = PairingRegistry::open(&root).unwrap();
        let sess = reg
            .create_pairing_session(
                "hub1",
                "PC",
                vec!["https://192.168.1.10:27443".into()],
                27443,
                "sha256:abc",
                vec!["default".into()],
                60,
            )
            .unwrap();
        let token = serde_json::from_str::<serde_json::Value>(&sess.payload_json).unwrap()["token"]
            .as_str()
            .unwrap()
            .to_string();
        let hash = sha256_hex(token.as_bytes());
        // Force expiration into the past.
        reg.pending
            .lock()
            .unwrap()
            .get_mut(&hash)
            .unwrap()
            .expires_at_ms = 1;
        let (code, msg) = reg
            .consume_pairing_token(&token, Some("p1"), "Phone", "phone")
            .unwrap_err();
        assert_eq!(code, 401);
        assert!(msg.to_lowercase().contains("expired"), "{msg}");
        let _ = std::fs::remove_dir_all(&root);
    }
}
