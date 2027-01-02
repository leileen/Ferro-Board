//! Platform ports so `ferro-core` stays 100% pure cross-platform Rust.
//! Desktop plugs in OS `keyring` / local disk; Flutter Mobile plugs in Keystore / Keychain / sandbox fs.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::CoreError;

/// Cross-platform secret storage port.
pub trait SecretStore: Send + Sync {
    fn get_secret(&self, service: &str, account: &str) -> Result<Option<String>, CoreError>;
    fn set_secret(&self, service: &str, account: &str, value: &str) -> Result<(), CoreError>;
    fn delete_secret(&self, service: &str, account: &str) -> Result<(), CoreError>;
}

/// Thread-safe in-memory `SecretStore` for unit tests and ephemeral sandboxes.
#[derive(Default)]
pub struct InMemorySecretStore {
    entries: Mutex<HashMap<(String, String), String>>,
}

impl InMemorySecretStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SecretStore for InMemorySecretStore {
    fn get_secret(&self, service: &str, account: &str) -> Result<Option<String>, CoreError> {
        let map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        Ok(map.get(&(service.to_string(), account.to_string())).cloned())
    }

    fn set_secret(&self, service: &str, account: &str, value: &str) -> Result<(), CoreError> {
        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        map.insert((service.to_string(), account.to_string()), value.to_string());
        Ok(())
    }

    fn delete_secret(&self, service: &str, account: &str) -> Result<(), CoreError> {
        let mut map = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        map.remove(&(service.to_string(), account.to_string()));
        Ok(())
    }
}

/// Metadata entry for a content-addressed blob synced via HTTPS (never over WebSocket).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BlobManifestEntry {
    pub sha256: String,
    pub filename: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub task_id: Option<String>,
    pub storage_key: String,
}

/// Cross-platform content-addressed blob storage port (`blobs/<sha256>`).
pub trait BlobStorage: Send + Sync {
    fn blob_exists(&self, sha256: &str) -> Result<bool, CoreError>;
    fn read_blob(&self, sha256: &str) -> Result<Option<Vec<u8>>, CoreError>;
    fn write_blob(&self, expected_sha256: &str, bytes: &[u8]) -> Result<String, CoreError>;
    fn list_blobs(&self) -> Result<Vec<BlobManifestEntry>, CoreError>;
}

/// Validates that `raw` is a strict 64-character lowercase hex SHA-256 digest (blocks path traversal).
pub fn validate_sha256_hex(raw: &str) -> Result<String, CoreError> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.len() != 64 || !trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(CoreError::invalid(format!("Invalid SHA-256 digest: '{raw}'")));
    }
    Ok(trimmed)
}

/// Computes lowercase hex SHA-256 digest for raw bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

/// Pure-Rust filesystem implementation storing blobs atomically under `<root>/blobs/<sha256>`.
#[derive(Debug, Clone)]
pub struct FsBlobStorage {
    blobs_dir: PathBuf,
}

impl FsBlobStorage {
    pub fn new(root: &Path) -> Self {
        Self { blobs_dir: root.join("blobs") }
    }

    pub fn blobs_dir(&self) -> &Path {
        &self.blobs_dir
    }

    fn path_for(&self, sha256: &str) -> Result<PathBuf, CoreError> {
        let digest = validate_sha256_hex(sha256)?;
        Ok(self.blobs_dir.join(digest))
    }
}

impl BlobStorage for FsBlobStorage {
    fn blob_exists(&self, sha256: &str) -> Result<bool, CoreError> {
        Ok(self.path_for(sha256)?.is_file())
    }

    fn read_blob(&self, sha256: &str) -> Result<Option<Vec<u8>>, CoreError> {
        let path = self.path_for(sha256)?;
        match std::fs::read(&path) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(err.into()),
        }
    }

    fn write_blob(&self, expected_sha256: &str, bytes: &[u8]) -> Result<String, CoreError> {
        let expected = validate_sha256_hex(expected_sha256)?;
        let actual = sha256_hex(bytes);
        if actual != expected {
            return Err(CoreError::invalid(format!(
                "Blob SHA-256 mismatch: expected {expected}, got {actual}"
            )));
        }
        std::fs::create_dir_all(&self.blobs_dir)?;
        let target = self.blobs_dir.join(&actual);
        if target.is_file() {
            return Ok(actual);
        }
        let tmp = self.blobs_dir.join(format!("{actual}.{}.tmp", uuid::Uuid::new_v4().simple()));
        std::fs::write(&tmp, bytes)?;
        if let Err(err) = std::fs::rename(&tmp, &target) {
            let _ = std::fs::remove_file(&tmp);
            if !target.is_file() {
                return Err(err.into());
            }
        }
        Ok(actual)
    }

    fn list_blobs(&self) -> Result<Vec<BlobManifestEntry>, CoreError> {
        if !self.blobs_dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        for entry in std::fs::read_dir(&self.blobs_dir)? {
            let entry = entry?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Ok(sha) = validate_sha256_hex(name) else {
                continue;
            };
            let size_bytes = entry.metadata()?.len();
            out.push(BlobManifestEntry {
                sha256: sha.clone(),
                filename: sha.clone(),
                mime_type: "application/octet-stream".to_string(),
                size_bytes,
                task_id: None,
                storage_key: sha,
            });
        }
        out.sort_by(|a, b| a.sha256.cmp(&b.sha256));
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fs_blob_storage_verifies_sha256_and_blocks_traversal() {
        let root = std::env::temp_dir().join(format!("ferro-ports-test-{}", uuid::Uuid::new_v4()));
        let store = FsBlobStorage::new(&root);
        let data = b"RIFF....WEBPfake";
        let digest = sha256_hex(data);

        assert!(store.write_blob("../evil", data).is_err());
        assert!(store.write_blob(&sha256_hex(b"other"), data).is_err());
        assert!(!store.blob_exists(&digest).unwrap());

        assert_eq!(store.write_blob(&digest, data).unwrap(), digest);
        assert!(store.blob_exists(&digest).unwrap());
        assert_eq!(store.read_blob(&digest).unwrap().as_deref(), Some(&data[..]));
        assert_eq!(store.list_blobs().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&root);
    }
}
