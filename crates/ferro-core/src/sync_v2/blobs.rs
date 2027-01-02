//! Content-addressed Blob manifest helpers for WebP/image attachments.
//! Blobs are strictly transferred via HTTPS GET/PUT with SHA-256 verification (never WebSocket).

use std::path::Path;

use rusqlite::Connection;

use crate::error::CoreError;
use crate::ports::{BlobManifestEntry, BlobStorage, FsBlobStorage, sha256_hex};

/// Builds a SHA-256 manifest from the Vault's `attachment` table and ensures corresponding
/// files exist in `<vault_root>/blobs/<sha256>` so HTTPS streaming endpoints can serve them.
pub fn build_blob_manifest(
    conn: &Connection,
    attachments_dir: Option<&Path>,
    blobs_root: &Path,
) -> Result<Vec<BlobManifestEntry>, CoreError> {
    let storage = FsBlobStorage::new(blobs_root);
    let mut stmt = conn.prepare(
        "SELECT task_id, filename, storage_key, mime_type, size_bytes
         FROM attachment
         ORDER BY created_at ASC, id ASC",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut manifest = Vec::new();
    for (task_id, filename, storage_key, mime_type, size_bytes) in rows {
        let Some(att_dir) = attachments_dir else {
            continue;
        };
        let src_path = att_dir.join(&storage_key);
        if !src_path.is_file() {
            continue;
        }
        let bytes = std::fs::read(&src_path)?;
        let digest = sha256_hex(&bytes);
        storage.write_blob(&digest, &bytes)?;
        manifest.push(BlobManifestEntry {
            sha256: digest,
            filename,
            mime_type,
            size_bytes: size_bytes.max(0) as u64,
            task_id: Some(task_id),
            storage_key,
        });
    }
    Ok(manifest)
}

pub fn store_verified_blob(
    blobs_root: &Path,
    expected_sha256: &str,
    bytes: &[u8],
) -> Result<String, CoreError> {
    FsBlobStorage::new(blobs_root).write_blob(expected_sha256, bytes)
}

pub fn read_blob_bytes(blobs_root: &Path, sha256: &str) -> Result<Option<Vec<u8>>, CoreError> {
    FsBlobStorage::new(blobs_root).read_blob(sha256)
}
