//! Safe Conflict Copy handling for Markdown Docs modified concurrently offline.
//! Preserves YAML Frontmatter verbatim and never overwrites diverged user edits.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::ports::sha256_hex;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum DocSyncResult {
    Unchanged {
        rel_path: String,
        content_sha256: String,
    },
    Updated {
        rel_path: String,
        content_sha256: String,
    },
    ConflictCopyCreated {
        original_path: String,
        conflict_path: String,
        content_sha256: String,
    },
}

/// Validates that `rel_path` stays inside `docs_root` (no traversal, drive prefix, or absolute paths).
pub fn resolve_safe_rel_path(docs_root: &Path, rel_path: &str) -> Result<PathBuf, CoreError> {
    if rel_path.trim().is_empty() || rel_path.contains('\0') {
        return Err(CoreError::invalid("Document relative path cannot be empty."));
    }
    let normalized = rel_path.replace('\\', "/");
    let rel = Path::new(&normalized);
    if rel.is_absolute() {
        return Err(CoreError::invalid("Absolute document paths are forbidden."));
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err(CoreError::invalid("Path traversal in document sync is forbidden."));
            }
        }
    }
    Ok(docs_root.join(rel))
}

fn sanitize_device_label(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "Device".to_string()
    } else {
        trimmed.chars().take(40).collect()
    }
}

fn conflict_rel_path(rel_path: &str, device_name: &str, date_ymd: &str) -> String {
    let normalized = rel_path.replace('\\', "/");
    let p = Path::new(&normalized);
    let parent = p
        .parent()
        .filter(|d| !d.as_os_str().is_empty())
        .map(|d| d.to_string_lossy().replace('\\', "/"));
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("doc");
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("md");
    let safe_dev = sanitize_device_label(device_name);
    let safe_date = if date_ymd.trim().is_empty() { "conflict" } else { date_ymd.trim() };
    let filename = format!("{stem} (Conflict - {safe_dev} {safe_date}).{ext}");
    match parent {
        Some(dir) => format!("{dir}/{filename}"),
        None => filename,
    }
}

fn write_atomic(target: &Path, content: &str) -> Result<(), CoreError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = target.with_file_name(format!(
        "{}.{}.tmp",
        target.file_name().and_then(|n| n.to_str()).unwrap_or("doc"),
        uuid::Uuid::new_v4().simple()
    ));
    std::fs::write(&tmp, content.as_bytes())?;
    if let Err(err) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(target);
        if let Err(err2) = std::fs::rename(&tmp, target) {
            let _ = std::fs::remove_file(&tmp);
            return Err(err2.into());
        }
        let _ = err;
    }
    Ok(())
}

/// Applies an incoming Markdown doc sync safely:
/// - Missing local or matching `remote_base_sha256`: fast-forward overwrite.
/// - Identical content hash: no-op.
/// - Diverged offline edit: keeps local untouched and saves `<stem> (Conflict - <Device> <Date>).md`
///   preserving the remote content (and its YAML Frontmatter) verbatim.
pub fn apply_remote_doc_sync(
    docs_root: &Path,
    rel_path: &str,
    remote_content: &str,
    remote_base_sha256: Option<&str>,
    remote_device_name: &str,
    date_ymd: &str,
) -> Result<DocSyncResult, CoreError> {
    let target = resolve_safe_rel_path(docs_root, rel_path)?;
    let normalized_rel = rel_path.replace('\\', "/");
    let remote_hash = sha256_hex(remote_content.as_bytes());

    if !target.exists() {
        write_atomic(&target, remote_content)?;
        return Ok(DocSyncResult::Updated {
            rel_path: normalized_rel,
            content_sha256: remote_hash,
        });
    }

    let local_content = std::fs::read_to_string(&target)?;
    let local_hash = sha256_hex(local_content.as_bytes());

    if local_hash == remote_hash {
        return Ok(DocSyncResult::Unchanged {
            rel_path: normalized_rel,
            content_sha256: remote_hash,
        });
    }

    let fast_forward = remote_base_sha256
        .map(|b| b.trim().eq_ignore_ascii_case(&local_hash))
        .unwrap_or(false);

    if fast_forward {
        write_atomic(&target, remote_content)?;
        return Ok(DocSyncResult::Updated {
            rel_path: normalized_rel,
            content_sha256: remote_hash,
        });
    }

    let mut conflict_rel = conflict_rel_path(&normalized_rel, remote_device_name, date_ymd);
    let mut conflict_abs = resolve_safe_rel_path(docs_root, &conflict_rel)?;
    if conflict_abs.exists() {
        let p = Path::new(&normalized_rel);
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("doc");
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("md");
        let suffix = &uuid::Uuid::new_v4().simple().to_string()[..6];
        let parent = p
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .map(|d| d.to_string_lossy().replace('\\', "/"));
        let filename = format!(
            "{stem} (Conflict - {} {date_ymd} {suffix}).{ext}",
            sanitize_device_label(remote_device_name)
        );
        conflict_rel = match parent {
            Some(dir) => format!("{dir}/{filename}"),
            None => filename,
        };
        conflict_abs = resolve_safe_rel_path(docs_root, &conflict_rel)?;
    }

    write_atomic(&conflict_abs, remote_content)?;
    Ok(DocSyncResult::ConflictCopyCreated {
        original_path: normalized_rel,
        conflict_path: conflict_rel,
        content_sha256: remote_hash,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_conflict_copy_preserving_yaml_frontmatter_when_diverged() {
        let root = std::env::temp_dir().join(format!("ferro-doc-conflict-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();

        let base_doc = "---\ntitle: Spec\ntags: [lan, sync]\n---\n# Spec\nBase line\n";
        let base_hash = sha256_hex(base_doc.as_bytes());
        let local_doc = "---\ntitle: Spec\ntags: [lan, sync]\n---\n# Spec\nEdited on PC\n";
        let remote_doc = "---\ntitle: Spec\ntags: [lan, sync]\n---\n# Spec\nEdited on Phone\n";

        std::fs::create_dir_all(root.join("guides")).unwrap();
        std::fs::write(root.join("guides/spec.md"), local_doc).unwrap();

        let res = apply_remote_doc_sync(
            &root,
            "guides/spec.md",
            remote_doc,
            Some(&base_hash),
            "Pixel 9 Pro",
            "2027-01-02",
        )
        .unwrap();

        match res {
            DocSyncResult::ConflictCopyCreated { original_path, conflict_path, .. } => {
                assert_eq!(original_path, "guides/spec.md");
                assert_eq!(conflict_path, "guides/spec (Conflict - Pixel 9 Pro 2027-01-02).md");
                assert_eq!(std::fs::read_to_string(root.join(&original_path)).unwrap(), local_doc);
                assert_eq!(std::fs::read_to_string(root.join(&conflict_path)).unwrap(), remote_doc);
            }
            other => panic!("Expected ConflictCopyCreated, got {other:?}"),
        }

        // Traversal blocked
        assert!(apply_remote_doc_sync(&root, "../escape.md", "x", None, "Dev", "2027-01-02").is_err());

        // Matching base hash fast-forwards cleanly
        let local_hash = sha256_hex(local_doc.as_bytes());
        let ff = apply_remote_doc_sync(
            &root,
            "guides/spec.md",
            remote_doc,
            Some(&local_hash),
            "Pixel 9 Pro",
            "2027-01-02",
        )
        .unwrap();
        assert!(matches!(ff, DocSyncResult::Updated { .. }));
        assert_eq!(std::fs::read_to_string(root.join("guides/spec.md")).unwrap(), remote_doc);

        let _ = std::fs::remove_dir_all(&root);
    }
}
