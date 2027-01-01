use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use ferro_core::DocIndexRecord;
use notify::{Event, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

pub type DocsWriteGuardMap = Arc<Mutex<HashMap<PathBuf, (String, Instant)>>>;

const WRITE_GUARD_TTL: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DocTreeNode {
    pub name: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_at: u64,
    pub children: Vec<DocTreeNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DocHeading {
    pub level: u8,
    pub text: String,
    pub slug: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DocChecklistItem {
    pub text: String,
    pub checked: bool,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IndexedDocSummary {
    pub title: String,
    pub content_hash: String,
    pub headings: Vec<DocHeading>,
    pub checklists: Vec<DocChecklistItem>,
    pub task_refs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocExternalChangedPayload {
    pub project_id: String,
    pub rel_path: String,
    pub content_hash: String,
}

pub fn sha256_hex(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Strictly validates that `rel_path` stays within `docs_root`, rejecting absolute paths,
/// drive prefixes, NUL bytes, `..` components, and symlinks escaping canonical `docs_root`.
pub fn resolve_safe_doc_path(docs_root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    if rel_path.is_empty() || rel_path.contains('\0') {
        return Err("Invalid document path.".to_string());
    }
    let normalized = rel_path.replace('\\', "/");
    let rel = Path::new(&normalized);
    if rel.is_absolute() {
        return Err("Absolute document paths are not allowed.".to_string());
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err("Path traversal is not allowed.".to_string());
            }
        }
    }

    fs::create_dir_all(docs_root)
        .map_err(|e| format!("Failed to access docs root {}: {e}", docs_root.display()))?;
    let canon_root = fs::canonicalize(docs_root)
        .map_err(|e| format!("Failed to canonicalize docs root: {e}"))?;
    let joined = canon_root.join(rel);

    if joined.exists() {
        let canon_target = fs::canonicalize(&joined)
            .map_err(|e| format!("Failed to canonicalize document path: {e}"))?;
        if !canon_target.starts_with(&canon_root) {
            return Err("Resolved path escapes docs directory.".to_string());
        }
        return Ok(canon_target);
    }

    // For new files, ensure deepest existing ancestor stays inside `canon_root`.
    let mut ancestor = joined.parent();
    while let Some(dir) = ancestor {
        if dir.exists() {
            let canon_anc = fs::canonicalize(dir)
                .map_err(|e| format!("Failed to canonicalize parent directory: {e}"))?;
            if !canon_anc.starts_with(&canon_root) {
                return Err("Target parent directory escapes docs directory.".to_string());
            }
            break;
        }
        ancestor = dir.parent();
    }

    Ok(joined)
}

/// Splits raw YAML frontmatter verbatim so round-tripping never corrupts Obsidian/VS Code metadata.
pub fn split_frontmatter(md: &str) -> (Option<String>, &str) {
    let trimmed_start = if md.starts_with("---\r\n") {
        5
    } else if md.starts_with("---\n") {
        4
    } else {
        return (None, md);
    };

    let rest = &md[trimmed_start..];
    let mut offset = 0usize;
    for line in rest.split_inclusive('\n') {
        let clean = line.trim_end_matches(&['\r', '\n'][..]);
        if clean == "---" || clean == "..." {
            let end_idx = trimmed_start + offset + line.len();
            return (Some(md[..end_idx].to_string()), &md[end_idx..]);
        }
        offset += line.len();
    }
    (None, md)
}

fn slugify(text: &str) -> String {
    let mut out = String::new();
    for ch in text.chars() {
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
        } else if (ch.is_whitespace() || ch == '-' || ch == '_') && !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    out.trim_matches('-').to_string()
}

fn extract_task_refs_from_line(line: &str, out: &mut Vec<String>) {
    let mut rest = line;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("]]") else {
            break;
        };
        let candidate = after[..end].trim();
        if is_task_code(candidate) && !out.iter().any(|c| c == candidate) {
            out.push(candidate.to_string());
        }
        rest = &after[end + 2..];
    }
}

fn is_task_code(raw: &str) -> bool {
    let Some((prefix, num)) = raw.split_once('-') else {
        return false;
    };
    !prefix.is_empty()
        && prefix.len() <= 12
        && prefix.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !num.is_empty()
        && num.bytes().all(|b| b.is_ascii_digit())
}

/// Extracts document title, `#`/`##`/`###` headings, checklist items, and `[[CODE]]` task refs
/// for AI Architect v1.3.0 readiness.
pub fn index_markdown_document(md: &str, fallback_title: &str) -> IndexedDocSummary {
    let (_fm, body) = split_frontmatter(md);
    let mut title: Option<String> = None;
    let mut headings = Vec::new();
    let mut checklists = Vec::new();
    let mut task_refs = Vec::new();
    let mut in_fence = false;

    for (idx, raw_line) in body.lines().enumerate() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        extract_task_refs_from_line(line, &mut task_refs);

        if let Some(h1) = trimmed.strip_prefix("# ") {
            let text = h1.trim().to_string();
            if title.is_none() && !text.is_empty() {
                title = Some(text.clone());
            }
            headings.push(DocHeading {
                level: 1,
                slug: slugify(&text),
                text,
                line: idx + 1,
            });
        } else if let Some(h2) = trimmed.strip_prefix("## ") {
            let text = h2.trim().to_string();
            headings.push(DocHeading {
                level: 2,
                slug: slugify(&text),
                text,
                line: idx + 1,
            });
        } else if let Some(h3) = trimmed.strip_prefix("### ") {
            let text = h3.trim().to_string();
            headings.push(DocHeading {
                level: 3,
                slug: slugify(&text),
                text,
                line: idx + 1,
            });
        } else if let Some(rest) = trimmed.strip_prefix("- [ ] ").or_else(|| trimmed.strip_prefix("* [ ] ")) {
            checklists.push(DocChecklistItem {
                text: rest.trim().to_string(),
                checked: false,
                line: idx + 1,
            });
        } else if let Some(rest) = trimmed
            .strip_prefix("- [x] ")
            .or_else(|| trimmed.strip_prefix("- [X] "))
            .or_else(|| trimmed.strip_prefix("* [x] "))
        {
            checklists.push(DocChecklistItem {
                text: rest.trim().to_string(),
                checked: true,
                line: idx + 1,
            });
        }
    }

    IndexedDocSummary {
        title: title.unwrap_or_else(|| fallback_title.to_string()),
        content_hash: sha256_hex(md),
        headings,
        checklists,
        task_refs,
    }
}

pub fn build_doc_index_record(project_id: &str, full_path: &Path, fallback_title: &str, md: &str) -> DocIndexRecord {
    let summary = index_markdown_document(md, fallback_title);
    DocIndexRecord {
        doc_path: full_path.to_string_lossy().into_owned(),
        project_id: project_id.to_string(),
        title: summary.title,
        content_hash: summary.content_hash,
        outline_json: serde_json::to_string(&summary.headings).unwrap_or_else(|_| "[]".to_string()),
        checklist_json: serde_json::to_string(&summary.checklists).unwrap_or_else(|_| "[]".to_string()),
        task_refs_json: serde_json::to_string(&summary.task_refs).unwrap_or_else(|_| "[]".to_string()),
        updated_at: crate::util::now_millis() as i64,
    }
}

pub fn record_write_guard(guard: &DocsWriteGuardMap, path: &Path, hash: &str) {
    if let Ok(mut map) = guard.lock() {
        let now = Instant::now();
        map.retain(|_, (_, ts)| now.duration_since(*ts) < WRITE_GUARD_TTL);
        map.insert(path.to_path_buf(), (hash.to_string(), now));
    }
}

/// Returns true if the disk content matches a recent app-initiated write (suppress reload loop).
pub fn should_ignore_watcher_reload(guard: &DocsWriteGuardMap, path: &Path, disk_hash: &str) -> bool {
    let Ok(map) = guard.lock() else {
        return false;
    };
    match map.get(path) {
        Some((saved_hash, ts)) => saved_hash == disk_hash && ts.elapsed() < WRITE_GUARD_TTL,
        None => false,
    }
}

pub fn atomic_write_text(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp, content.as_bytes())
        .map_err(|e| format!("Failed to write temporary doc file: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|_| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit doc file {}: {err}", path.display())
        })?;
    }
    Ok(())
}

pub fn list_docs_tree(docs_root: &Path) -> Result<Vec<DocTreeNode>, String> {
    fs::create_dir_all(docs_root)
        .map_err(|e| format!("Failed to create docs dir {}: {e}", docs_root.display()))?;
    let canon_root = fs::canonicalize(docs_root)
        .map_err(|e| format!("Failed to canonicalize docs dir: {e}"))?;
    walk_dir_nodes(&canon_root, &canon_root)
}

fn walk_dir_nodes(root: &Path, current: &Path) -> Result<Vec<DocTreeNode>, String> {
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    let entries = fs::read_dir(current)
        .map_err(|e| format!("Failed to read directory {}: {e}", current.display()))?;

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.ends_with(".tmp") {
            continue;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let modified_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        if meta.is_dir() {
            let children = walk_dir_nodes(root, &path).unwrap_or_default();
            dirs.push(DocTreeNode {
                name,
                rel_path: rel,
                is_dir: true,
                size_bytes: 0,
                modified_at,
                children,
            });
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        {
            files.push(DocTreeNode {
                name,
                rel_path: rel,
                is_dir: false,
                size_bytes: meta.len(),
                modified_at,
                children: Vec::new(),
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    Ok(dirs)
}

/// Spawns a debounced (400ms) `notify` watcher for the active project's Docs folder with SHA-256 loop guard.
pub fn spawn_docs_watcher(
    app: AppHandle,
    project_id: String,
    docs_root: PathBuf,
    write_guard: DocsWriteGuardMap,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-docs-watcher".into())
        .spawn(move || {
            let pending: Arc<Mutex<HashMap<PathBuf, Instant>>> =
                Arc::new(Mutex::new(HashMap::new()));
            let pending_cb = Arc::clone(&pending);
            let watcher_res = notify::recommended_watcher(move |res: notify::Result<Event>| {
                if let Ok(event) = res
                    && let Ok(mut map) = pending_cb.lock()
                {
                    let now = Instant::now();
                    for p in event.paths {
                        if p.extension()
                            .and_then(|e| e.to_str())
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
                        {
                            map.insert(p, now);
                        }
                    }
                }
            });
            let Ok(mut watcher) = watcher_res else {
                return;
            };
            let Ok(canon_root) = fs::canonicalize(&docs_root) else {
                return;
            };
            if watcher.watch(&canon_root, RecursiveMode::Recursive).is_err() {
                return;
            }

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_millis(120));
                let ready: Vec<PathBuf> = pending
                    .lock()
                    .map(|mut map| {
                        let now = Instant::now();
                        let done: Vec<PathBuf> = map
                            .iter()
                            .filter(|(_, ts)| now.duration_since(**ts) >= Duration::from_millis(400))
                            .map(|(p, _)| p.clone())
                            .collect();
                        for p in &done {
                            map.remove(p);
                        }
                        done
                    })
                    .unwrap_or_default();

                for path in ready {
                    let Ok(canon_path) = fs::canonicalize(&path) else {
                        continue;
                    };
                    if !canon_path.starts_with(&canon_root) {
                        continue;
                    }
                    let Ok(content) = fs::read_to_string(&canon_path) else {
                        continue;
                    };
                    let hash = sha256_hex(&content);
                    if should_ignore_watcher_reload(&write_guard, &canon_path, &hash) {
                        continue;
                    }
                    let rel_path = canon_path
                        .strip_prefix(&canon_root)
                        .unwrap_or(&canon_path)
                        .to_string_lossy()
                        .replace('\\', "/");
                    let _ = app.emit(
                        "ferro:doc-external-changed",
                        DocExternalChangedPayload {
                            project_id: project_id.clone(),
                            rel_path,
                            content_hash: hash,
                        },
                    );
                }
            }
        });

    stop
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_safe_paths_and_blocks_traversal() {
        let root = std::env::temp_dir().join(format!("ferro-docs-guard-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("sub/note.md"), "# Hello").unwrap();

        assert!(resolve_safe_doc_path(&root, "sub/note.md").is_ok());
        assert!(resolve_safe_doc_path(&root, "new-doc.md").is_ok());
        assert!(resolve_safe_doc_path(&root, "../secret.md").is_err());
        assert!(resolve_safe_doc_path(&root, "sub/../../secret.md").is_err());
        assert!(resolve_safe_doc_path(&root, "").is_err());
        #[cfg(windows)]
        assert!(resolve_safe_doc_path(&root, "C:\\Windows\\win.ini").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn preserves_yaml_frontmatter_verbatim_and_indexes_sections() {
        let md = "---\ntags: [prd, v1.2]\ncustom_key: \"keep me\"\n---\n\n# Product Spec\n\n## Goals\n- [ ] Ship Multi-Vault [[FB-10]]\n- [x] Build Table [[FB-11]]\n\n### Risks\nCheck [[FB-10]] again.\n";
        let (fm, body) = split_frontmatter(md);
        let fm_raw = fm.expect("frontmatter should be preserved");
        assert!(fm_raw.starts_with("---\n"));
        assert!(fm_raw.contains("custom_key: \"keep me\""));
        assert_eq!(format!("{fm_raw}{body}"), md);

        let idx = index_markdown_document(md, "fallback");
        assert_eq!(idx.title, "Product Spec");
        assert_eq!(idx.headings.len(), 3);
        assert_eq!(idx.headings[1].level, 2);
        assert_eq!(idx.headings[1].slug, "goals");
        assert_eq!(idx.checklists.len(), 2);
        assert!(!idx.checklists[0].checked);
        assert!(idx.checklists[1].checked);
        assert_eq!(idx.task_refs, vec!["FB-10", "FB-11"]);
    }

    #[test]
    fn write_guard_prevents_self_reload_loop_by_sha256() {
        let guard: DocsWriteGuardMap = Arc::new(Mutex::new(HashMap::new()));
        let path = PathBuf::from("docs/spec.md");
        let h1 = sha256_hex("# v1");
        let h2 = sha256_hex("# v2 external edit");
        record_write_guard(&guard, &path, &h1);

        assert!(should_ignore_watcher_reload(&guard, &path, &h1));
        assert!(!should_ignore_watcher_reload(&guard, &path, &h2));
    }
}
