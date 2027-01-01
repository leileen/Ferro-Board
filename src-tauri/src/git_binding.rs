use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use ferro_core::{DomainEventBus, FerroDomainEvent};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};

const GIT_CMD_TIMEOUT: Duration = Duration::from_secs(3);
const MAX_COMMIT_SCAN: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalGitCommitSummary {
    pub sha: String,
    pub short_sha: String,
    pub message: String,
    pub author: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirtyTreeStatus {
    pub is_dirty: bool,
    pub changed_count: usize,
    pub sample_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TaskGitActivity {
    pub repo_path: Option<String>,
    pub current_branch: Option<String>,
    pub matching_branches: Vec<String>,
    pub commits: Vec<LocalGitCommitSummary>,
    pub dirty_status: DirtyTreeStatus,
    pub suggested_branch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchCreateResult {
    pub created: bool,
    pub branch_name: String,
    pub dirty_warning: Option<DirtyTreeStatus>,
    pub message: String,
}

/// Resolves the actual `.git` directory, supporting standard repos and worktree `.git` files.
pub fn resolve_git_dir(repo_path: &Path) -> Option<PathBuf> {
    let dot_git = repo_path.join(".git");
    if dot_git.is_dir() {
        return Some(dot_git);
    }
    if dot_git.is_file() {
        let raw = fs::read_to_string(&dot_git).ok()?;
        let line = raw.lines().find(|l| l.starts_with("gitdir:"))?;
        let target = line.trim_start_matches("gitdir:").trim();
        let target_path = Path::new(target);
        let resolved = if target_path.is_absolute() {
            target_path.to_path_buf()
        } else {
            repo_path.join(target_path)
        };
        if resolved.is_dir() {
            return Some(resolved);
        }
    }
    None
}

/// Reads the current branch directly from `.git/HEAD` in <1ms without spawning git.
pub fn read_current_branch(git_dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(git_dir.join("HEAD")).ok()?;
    let trimmed = raw.trim();
    if let Some(ref_path) = trimmed.strip_prefix("ref: ") {
        let branch = ref_path
            .strip_prefix("refs/heads/")
            .unwrap_or(ref_path)
            .trim();
        return if branch.is_empty() {
            None
        } else {
            Some(branch.to_string())
        };
    }
    if trimmed.len() >= 7 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Some(format!("HEAD@{}", &trimmed[..7]));
    }
    None
}

fn collect_refs_recursive(base: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_refs_recursive(base, &path, out);
        } else if path.is_file()
            && let Ok(rel) = path.strip_prefix(base)
        {
            let name = rel.to_string_lossy().replace('\\', "/");
            if !name.is_empty() && !out.iter().any(|x| x == &name) {
                out.push(name);
            }
        }
    }
}

/// Lists local branches directly from `.git/refs/heads` and `.git/packed-refs`.
pub fn list_local_branches(git_dir: &Path) -> Vec<String> {
    let mut branches = Vec::new();
    let heads = git_dir.join("refs").join("heads");
    if heads.is_dir() {
        collect_refs_recursive(&heads, &heads, &mut branches);
    }
    if let Ok(packed) = fs::read_to_string(git_dir.join("packed-refs")) {
        for line in packed.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('^') {
                continue;
            }
            if let Some((_sha, refname)) = trimmed.split_once(' ')
                && let Some(branch) = refname.strip_prefix("refs/heads/")
                && !branches.iter().any(|x| x == branch)
            {
                branches.push(branch.to_string());
            }
        }
    }
    branches.sort();
    branches
}

/// Case-insensitive word-boundary match so `FB-4` never falsely matches `FB-42`.
pub fn match_task_code(text: &str, task_code: &str) -> bool {
    let code = task_code.trim().to_ascii_lowercase();
    if code.is_empty() {
        return false;
    }
    let hay = text.to_ascii_lowercase();
    let hb = hay.as_bytes();
    let cb = code.as_bytes();
    let mut start = 0usize;
    while let Some(pos) = hay[start..].find(&code) {
        let abs = start + pos;
        let end = abs + cb.len();
        let left_ok = abs == 0 || !hb[abs - 1].is_ascii_alphanumeric();
        let right_ok = end >= hb.len() || !hb[end].is_ascii_alphanumeric();
        if left_ok && right_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

/// Builds a sanitized git branch name such as `feat/fb-42-fix-login`.
pub fn build_branch_slug(prefix: &str, task_code: &str, title: &str) -> String {
    let raw_prefix = prefix.trim().trim_matches('/');
    let safe_prefix = if raw_prefix.is_empty() {
        "feat".to_string()
    } else {
        raw_prefix
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/'))
            .collect::<String>()
            .trim_matches('/')
            .to_string()
    };

    let code_slug: String = task_code
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string();

    let mut title_slug = String::new();
    let mut prev_dash = true;
    for ch in title.to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            title_slug.push(ch);
            prev_dash = false;
        } else if !prev_dash && title_slug.len() < 32 {
            title_slug.push('-');
            prev_dash = true;
        }
        if title_slug.len() >= 36 {
            break;
        }
    }
    let title_slug = title_slug.trim_matches('-');

    let leaf = if title_slug.is_empty() {
        code_slug
    } else if code_slug.is_empty() {
        title_slug.to_string()
    } else {
        format!("{code_slug}-{title_slug}")
    };
    let clean = format!("{safe_prefix}/{leaf}").replace("..", "-");
    if clean.starts_with('-') || clean.ends_with('/') {
        format!("feat/{}", leaf.trim_start_matches('-'))
    } else {
        clean
    }
}

fn run_git_command(repo_path: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().starts_with("GIT_") {
            cmd.env_remove(k);
        }
    }
    let out = cmd
        .args(["--no-pager", "-C", repo_path])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|e| format!("Failed to start git: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Git command failed.".to_string()
        } else {
            stderr
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

fn scan_commits_sync(repo_path: &str, task_code: &str, limit: usize) -> Result<Vec<LocalGitCommitSummary>, String> {
    let cap = limit.clamp(1, MAX_COMMIT_SCAN);
    let n_arg = format!("-n{cap}");
    let out = run_git_command(
        repo_path,
        &[
            "log",
            &n_arg,
            "--no-merges",
            "--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI",
        ],
    )?;
    let mut hits = Vec::new();
    for line in out.lines() {
        let parts: Vec<&str> = line.split('\x1f').collect();
        if parts.len() < 5 {
            continue;
        }
        let msg = parts[2];
        if match_task_code(msg, task_code) {
            hits.push(LocalGitCommitSummary {
                sha: parts[0].to_string(),
                short_sha: parts[1].to_string(),
                message: msg.to_string(),
                author: parts[3].to_string(),
                date: parts[4].to_string(),
            });
        }
    }
    Ok(hits)
}

fn check_dirty_sync(repo_path: &str) -> DirtyTreeStatus {
    let Ok(out) = run_git_command(repo_path, &["status", "--porcelain"]) else {
        return DirtyTreeStatus {
            is_dirty: false,
            changed_count: 0,
            sample_files: Vec::new(),
        };
    };
    let lines: Vec<String> = out
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_string)
        .collect();
    let changed_count = lines.len();
    DirtyTreeStatus {
        is_dirty: changed_count > 0,
        changed_count,
        sample_files: lines.into_iter().take(6).collect(),
    }
}

pub async fn scan_recent_commits_for_task(
    repo_path: String,
    task_code: String,
    limit: usize,
) -> Result<Vec<LocalGitCommitSummary>, String> {
    let task = tokio::task::spawn_blocking(move || scan_commits_sync(&repo_path, &task_code, limit));
    match tokio::time::timeout(GIT_CMD_TIMEOUT, task).await {
        Ok(Ok(res)) => res,
        Ok(Err(e)) => Err(format!("Git scan worker panicked: {e}")),
        Err(_) => Err("Git commit scan timed out after 3s.".to_string()),
    }
}

pub async fn check_dirty_working_tree(repo_path: String) -> DirtyTreeStatus {
    let task = tokio::task::spawn_blocking(move || check_dirty_sync(&repo_path));
    match tokio::time::timeout(GIT_CMD_TIMEOUT, task).await {
        Ok(Ok(res)) => res,
        _ => DirtyTreeStatus {
            is_dirty: false,
            changed_count: 0,
            sample_files: Vec::new(),
        },
    }
}

/// Reads a bounded (max 64 KB) local git diff for Mission Control review.
pub async fn read_local_git_diff(
    repo_path: String,
    branch_name: Option<String>,
) -> Result<String, String> {
    let task = tokio::task::spawn_blocking(move || {
        let work_diff = run_git_command(&repo_path, &["diff", "HEAD"]).unwrap_or_default();
        let raw = if !work_diff.trim().is_empty() {
            work_diff
        } else if let Some(branch) = branch_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let safe_branch = if branch.starts_with('-') || branch.contains("..") {
                return Err("Invalid branch name for diff.".to_string());
            } else {
                branch
            };
            run_git_command(&repo_path, &["show", "--stat", "-p", "-n1", safe_branch])
                .or_else(|_| run_git_command(&repo_path, &["show", "--stat", "-p", "-n1", "HEAD"]))?
        } else {
            run_git_command(&repo_path, &["show", "--stat", "-p", "-n1", "HEAD"])?
        };
        const MAX_DIFF_BYTES: usize = 64 * 1024;
        if raw.len() > MAX_DIFF_BYTES {
            let mut end = MAX_DIFF_BYTES;
            while !raw.is_char_boundary(end) {
                end -= 1;
            }
            Ok(format!("{}\n\n... [diff truncated at 64 KB]", &raw[..end]))
        } else {
            Ok(raw)
        }
    });
    match tokio::time::timeout(GIT_CMD_TIMEOUT, task).await {
        Ok(Ok(res)) => res,
        Ok(Err(e)) => Err(format!("Git diff worker failed: {e}")),
        Err(_) => Err("Git diff timed out after 3s.".to_string()),
    }
}

/// Extracts all unique `KEY-NUM` task codes (e.g. `feat/fb-42-auth` -> `["FB-42"]`).
pub fn extract_all_task_codes(text: &str) -> Vec<String> {
    let bytes = text.as_bytes();
    let mut codes = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_alphabetic() {
            let start = i;
            if start > 0 && bytes[start - 1].is_ascii_alphanumeric() {
                i += 1;
                continue;
            }
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') && bytes[i] != b'-' {
                i += 1;
            }
            let key_len = i - start;
            if key_len >= 1 && key_len <= 12 && i < bytes.len() && bytes[i] == b'-' {
                let num_start = i + 1;
                let mut j = num_start;
                while j < bytes.len() && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                let right_ok = j >= bytes.len() || !bytes[j].is_ascii_alphanumeric();
                if j > num_start && right_ok {
                    let code = text[start..j].to_ascii_uppercase();
                    if !codes.contains(&code) {
                        codes.push(code);
                    }
                    i = j;
                    continue;
                }
            }
        }
        i += 1;
    }
    codes
}

fn read_head_oid(repo_path: &str) -> Option<String> {
    run_git_command(repo_path, &["rev-parse", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 7)
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct GitAutomationScanReport {
    pub seeded_initial: bool,
    pub storm_skipped: bool,
    pub checkout_events: usize,
    pub commit_events: usize,
    pub merge_events: usize,
}

/// Processes a local `.git` repository update with strict Anti-Pull/Rebase Storm guards:
/// - Initial attach seeds `last_processed_oid` and fires 0 historical rules.
/// - Rebase/force-push or >20 commits arriving at once advances the marker without storming.
pub fn process_git_repo_change(
    store: &ferro_core::ProjectStore,
    automations_path: &Path,
    is_syncing: &AtomicBool,
    vault_id: &str,
    project_id: &str,
    repo_path: &str,
    event_bus: &DomainEventBus,
) -> Result<GitAutomationScanReport, String> {
    let mut report = GitAutomationScanReport::default();
    let Some(git_dir) = resolve_git_dir(Path::new(repo_path)) else {
        return Ok(report);
    };
    let current_branch = read_current_branch(&git_dir).unwrap_or_default();
    let head_oid = read_head_oid(repo_path);
    let repo_key = format!("{vault_id}::{repo_path}");

    let existing = store
        .get_git_automation_state(&repo_key)
        .map_err(|e| e.to_string())?;

    // First attach: seed HEAD & branch without firing any historical automation rules.
    let Some(prev) = existing else {
        let rec = ferro_core::GitAutomationStateRecord {
            repo_key,
            project_id: project_id.to_string(),
            repo_path: repo_path.to_string(),
            last_branch: Some(current_branch),
            last_processed_oid: head_oid,
            updated_at: crate::util::now_millis() as i64,
        };
        store
            .upsert_git_automation_state(&rec)
            .map_err(|e| e.to_string())?;
        report.seeded_initial = true;
        return Ok(report);
    };

    let tasks = store.tasks(project_id.to_string()).unwrap_or_default();
    let project_key = store
        .projects(true)
        .unwrap_or_default()
        .into_iter()
        .find(|p| p.id == project_id)
        .map(|p| p.key)
        .unwrap_or_default();

    let find_task_by_code = |code: &str| {
        tasks
            .iter()
            .find(|t| format!("{project_key}-{}", t.number).eq_ignore_ascii_case(code))
            .cloned()
    };

    // 1. Branch checkout detection
    if prev.last_branch.as_deref() != Some(current_branch.as_str()) && !current_branch.is_empty() {
        event_bus.publish(FerroDomainEvent::GitHeadChanged {
            project_id: project_id.to_string(),
            branch: current_branch.clone(),
        });
        for code in extract_all_task_codes(&current_branch) {
            if let Some(task) = find_task_by_code(&code) {
                let _ = crate::automation::evaluate_event(
                    store,
                    automations_path,
                    is_syncing,
                    crate::automation::AutomationEvent::GitBranchCheckedOut {
                        task,
                        branch: current_branch.clone(),
                    },
                    None,
                );
                report.checkout_events += 1;
            }
        }
    }

    // 2. New commit detection with Anti-Pull/Rebase Storm Guard
    if let (Some(prev_oid), Some(cur_oid)) = (prev.last_processed_oid.as_deref(), head_oid.as_deref())
        && prev_oid != cur_oid
    {
        let ancestor_ok = run_git_command(repo_path, &["merge-base", "--is-ancestor", prev_oid, cur_oid]).is_ok();
        if !ancestor_ok {
            report.storm_skipped = true;
        } else {
            let range = format!("{prev_oid}..{cur_oid}");
            let raw = run_git_command(
                repo_path,
                &["log", "-n25", "--format=%H%x1f%P%x1f%s", &range],
            )
            .unwrap_or_default();
            let lines: Vec<&str> = raw.lines().filter(|l| !l.trim().is_empty()).collect();
            if lines.len() > 20 {
                // Bulk pull storm guard: advance marker without firing rules.
                report.storm_skipped = true;
            } else {
                let is_main = matches!(current_branch.as_str(), "main" | "master");
                for line in lines.into_iter().rev() {
                    let parts: Vec<&str> = line.split('\x1f').collect();
                    if parts.len() < 3 {
                        continue;
                    }
                    let sha = parts[0].trim();
                    let parents: Vec<&str> = parts[1].split_whitespace().collect();
                    let msg = parts[2].trim();
                    let is_merge = parents.len() >= 2 || msg.to_ascii_lowercase().starts_with("merge ");

                    for code in extract_all_task_codes(msg) {
                        event_bus.publish(FerroDomainEvent::GitCommitDetected {
                            project_id: project_id.to_string(),
                            task_code: code.clone(),
                            sha: sha.to_string(),
                            message: msg.to_string(),
                        });
                        if let Some(task) = find_task_by_code(&code) {
                            let _ = crate::automation::evaluate_event(
                                store,
                                automations_path,
                                is_syncing,
                                crate::automation::AutomationEvent::GitCommitMentioned {
                                    task: task.clone(),
                                    sha: sha.to_string(),
                                    message: msg.to_string(),
                                    branch: current_branch.clone(),
                                },
                                None,
                            );
                            report.commit_events += 1;

                            if is_main && is_merge {
                                let _ = crate::automation::evaluate_event(
                                    store,
                                    automations_path,
                                    is_syncing,
                                    crate::automation::AutomationEvent::GitBranchMerged {
                                        task,
                                        branch: current_branch.clone(),
                                        target_branch: current_branch.clone(),
                                        sha: sha.to_string(),
                                    },
                                    None,
                                );
                                report.merge_events += 1;
                            }
                        }
                    }
                }
            }
        }
    }

    let next_rec = ferro_core::GitAutomationStateRecord {
        repo_key,
        project_id: project_id.to_string(),
        repo_path: repo_path.to_string(),
        last_branch: Some(current_branch),
        last_processed_oid: head_oid,
        updated_at: crate::util::now_millis() as i64,
    };
    store
        .upsert_git_automation_state(&next_rec)
        .map_err(|e| e.to_string())?;
    Ok(report)
}

/// Spawns a lightweight background loop polling linked git repos every 4s (zero CPU when idle).
pub fn spawn_git_automation_poller(
    vault: crate::vault::VaultHandle,
    event_bus: Arc<DomainEventBus>,
    is_syncing: Arc<AtomicBool>,
    background_paused: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_clone = Arc::clone(&stop);
    let _ = std::thread::Builder::new()
        .name("ferro-git-automation".to_string())
        .spawn(move || {
            while !stop_clone.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_secs(4));
                if stop_clone.load(Ordering::Relaxed) || background_paused.load(Ordering::Relaxed) {
                    continue;
                }
                let snap = crate::vault::snapshot_vault(&vault);
                let automations_path = snap.root_dir.join("automations.json");
                let Ok(projects) = snap.store.projects(false) else {
                    continue;
                };
                for p in projects {
                    if let Ok(Some(cfg)) = snap.store.get_git_link_config(&p.id)
                        && cfg.auto_scan
                        && !cfg.repo_path.trim().is_empty()
                    {
                        let _ = process_git_repo_change(
                            &snap.store,
                            &automations_path,
                            &is_syncing,
                            &snap.vault_id,
                            &p.id,
                            &cfg.repo_path,
                            &event_bus,
                        );
                    }
                }
            }
        });
    stop
}

pub async fn create_and_checkout_branch(
    repo_path: String,
    branch_name: String,
    force_if_dirty: bool,
) -> Result<BranchCreateResult, String> {
    let clean = branch_name.trim().to_string();
    if clean.is_empty() || clean.starts_with('-') || clean.contains("..") || clean.contains(' ') {
        return Err("Invalid branch name.".to_string());
    }

    let dirty = check_dirty_working_tree(repo_path.clone()).await;
    if dirty.is_dirty && !force_if_dirty {
        return Ok(BranchCreateResult {
            created: false,
            branch_name: clean,
            dirty_warning: Some(dirty),
            message: "Working tree has uncommitted changes.".to_string(),
        });
    }

    let repo_clone = repo_path.clone();
    let branch_clone = clean.clone();
    let task = tokio::task::spawn_blocking(move || {
        // If branch already exists, switch to it; otherwise create it.
        if run_git_command(
            &repo_clone,
            &["rev-parse", "--verify", &format!("refs/heads/{branch_clone}")],
        )
        .is_ok()
        {
            run_git_command(&repo_clone, &["checkout", &branch_clone])?;
            Ok(false)
        } else {
            run_git_command(&repo_clone, &["checkout", "-b", &branch_clone])?;
            Ok(true)
        }
    });

    match tokio::time::timeout(GIT_CMD_TIMEOUT, task).await {
        Ok(Ok(Ok(created_new))) => Ok(BranchCreateResult {
            created: true,
            branch_name: clean.clone(),
            dirty_warning: None,
            message: if created_new {
                format!("Created and switched to branch {clean}.")
            } else {
                format!("Switched to existing branch {clean}.")
            },
        }),
        Ok(Ok(Err(err))) => Err(err),
        Ok(Err(e)) => Err(format!("Branch worker failed: {e}")),
        Err(_) => Err("Git branch operation timed out.".to_string()),
    }
}

/// Lightweight `.git/HEAD` & `.git/refs/heads/` watcher with 500ms debounce.
#[allow(dead_code)]
pub fn spawn_git_watcher(
    project_id: String,
    repo_path: PathBuf,
    event_bus: Arc<DomainEventBus>,
) -> Option<Arc<AtomicBool>> {
    let git_dir = resolve_git_dir(&repo_path)?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_clone = Arc::clone(&stop);

    let _ = std::thread::Builder::new()
        .name(format!("ferro-git-watch-{project_id}"))
        .spawn(move || {
            let (tx, rx) = std::sync::mpsc::channel::<notify::Result<Event>>();
            let Ok(mut watcher) = RecommendedWatcher::new(tx, notify::Config::default()) else {
                return;
            };
            let _ = watcher.watch(&git_dir.join("HEAD"), RecursiveMode::NonRecursive);
            let refs_dir = git_dir.join("refs").join("heads");
            if refs_dir.is_dir() {
                let _ = watcher.watch(&refs_dir, RecursiveMode::Recursive);
            }

            let mut last_branch = read_current_branch(&git_dir);
            let mut last_emit = Instant::now() - Duration::from_secs(1);

            while !stop_clone.load(Ordering::Relaxed) {
                if let Ok(Ok(_)) = rx.recv_timeout(Duration::from_millis(400)) {
                    if last_emit.elapsed() < Duration::from_millis(500) {
                        continue;
                    }
                    last_emit = Instant::now();
                    let cur = read_current_branch(&git_dir);
                    if cur != last_branch
                        && let Some(ref b) = cur
                    {
                        event_bus.publish(FerroDomainEvent::GitHeadChanged {
                            project_id: project_id.clone(),
                            branch: b.clone(),
                        });
                        last_branch = cur;
                    }
                }
            }
        });

    Some(stop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_code_matcher_respects_boundaries_and_case() {
        assert!(match_task_code("feat: implement FB-42 login flow", "fb-42"));
        assert!(match_task_code("[FB-42] done", "FB-42"));
        assert!(!match_task_code("fix FB-420 typo", "FB-42"));
        assert!(!match_task_code("fix FB-420 typo", "FB-4"));
        assert!(match_task_code("refs (fb-4), done", "FB-4"));
    }

    #[test]
    fn branch_slug_is_sanitized_and_safe() {
        let slug = build_branch_slug("feat/", "FB-42", "Fix Login & OAuth.. v2!");
        assert!(slug.starts_with("feat/fb-42-"));
        assert!(!slug.contains(".."));
        assert!(!slug.contains(' '));
        assert!(!slug.contains('&'));
    }

    #[test]
    fn reads_head_scans_commits_and_guards_dirty_tree() {
        let dir = std::env::temp_dir().join(format!("ferro-git-bind-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let repo = dir.to_string_lossy().to_string();

        run_git_command(&repo, &["init", "--quiet", "-b", "main"]).unwrap();
        run_git_command(&repo, &["config", "user.name", "Ferro Test"]).unwrap();
        run_git_command(&repo, &["config", "user.email", "test@ferro.invalid"]).unwrap();
        fs::write(dir.join("a.txt"), "hello").unwrap();
        run_git_command(&repo, &["add", "."]).unwrap();
        run_git_command(&repo, &["commit", "--quiet", "-m", "feat: FB-42 initial commit"]).unwrap();

        let git_dir = resolve_git_dir(&dir).unwrap();
        assert_eq!(read_current_branch(&git_dir).as_deref(), Some("main"));
        assert!(list_local_branches(&git_dir).contains(&"main".to_string()));

        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap();
        rt.block_on(async {
            let commits = scan_recent_commits_for_task(repo.clone(), "FB-42".into(), 50)
                .await
                .unwrap();
            assert_eq!(commits.len(), 1);
            assert!(commits[0].message.contains("FB-42"));

            // Make working tree dirty -> create branch MUST refuse without force_if_dirty
            fs::write(dir.join("a.txt"), "uncommitted").unwrap();
            let blocked = create_and_checkout_branch(repo.clone(), "feat/fb-42-next".into(), false)
                .await
                .unwrap();
            assert!(!blocked.created);
            assert!(blocked.dirty_warning.is_some());
            assert_eq!(read_current_branch(&git_dir).as_deref(), Some("main"));

            // With force_if_dirty=true it proceeds safely
            let ok = create_and_checkout_branch(repo.clone(), "feat/fb-42-next".into(), true)
                .await
                .unwrap();
            assert!(ok.created);
            assert_eq!(read_current_branch(&git_dir).as_deref(), Some("feat/fb-42-next"));
        });

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn git_automation_seeds_initial_oid_and_prevents_pull_storm() {
        let dir = std::env::temp_dir().join(format!("ferro-git-auto-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let repo = dir.to_string_lossy().to_string();
        run_git_command(&repo, &["init", "--quiet", "-b", "main"]).unwrap();
        run_git_command(&repo, &["config", "user.name", "Ferro Test"]).unwrap();
        run_git_command(&repo, &["config", "user.email", "test@ferro.invalid"]).unwrap();

        fs::write(dir.join("f.txt"), "0").unwrap();
        run_git_command(&repo, &["add", "."]).unwrap();
        run_git_command(&repo, &["commit", "--quiet", "-m", "init FB-1"]).unwrap();

        let store = ferro_core::ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project_from(ferro_core::NewProject {
            name: "Ferro".into(),
            key: "FB".into(),
            icon: String::new(),
            color: String::new(),
            theme_colors: vec![],
            theme_mode: ferro_core::ThemeMode::Auto,
            theme_intensity: 0,
            theme_grain: 0,
        }).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == ferro_core::TaskStatus::Todo)
            .unwrap();
        let task = store.create_task(todo.id, "Implement Git Hook".into(), false).unwrap();
        assert_eq!(extract_all_task_codes("feat/fb-1-git-hook"), vec!["FB-1"]);

        let auto_path = dir.join("automations.json");
        crate::automation::save_automations(
            &auto_path,
            &crate::automation::AutomationStoreData {
                rules: vec![crate::automation::AutomationRule {
                    id: "git-checkout".into(),
                    name: "Checkout -> Doing".into(),
                    enabled: true,
                    project_id: None,
                    trigger: crate::automation::AutomationTrigger::GitBranchCheckedOut {
                        branch_pattern: None,
                    },
                    action: crate::automation::AutomationAction::MoveToLane {
                        target_lane_id: None,
                        target_status: Some(ferro_core::TaskStatus::Doing),
                    },
                    last_run_at: None,
                    run_count: 0,
                }],
                logs: vec![],
            },
        )
        .unwrap();

        let bus = DomainEventBus::new(16);
        let syncing = AtomicBool::new(false);

        // Initial attach MUST seed without firing.
        let r1 = process_git_repo_change(&store, &auto_path, &syncing, "v1", &proj.id, &repo, &bus).unwrap();
        assert!(r1.seeded_initial);
        assert_eq!(r1.commit_events, 0);

        // Checkout feat/fb-1 -> task moves to Doing automatically.
        run_git_command(&repo, &["checkout", "--quiet", "-b", "feat/fb-1-demo"]).unwrap();
        let r2 = process_git_repo_change(&store, &auto_path, &syncing, "v1", &proj.id, &repo, &bus).unwrap();
        assert_eq!(r2.checkout_events, 1);
        assert_eq!(
            store.task(task.id.clone()).unwrap().unwrap().status,
            ferro_core::TaskStatus::Doing
        );

        // Bulk pull (>20 commits) MUST skip storm without firing 22 commit events.
        for i in 1..=22 {
            fs::write(dir.join("f.txt"), format!("{i}")).unwrap();
            run_git_command(&repo, &["add", "."]).unwrap();
            run_git_command(&repo, &["commit", "--quiet", "-m", &format!("bulk FB-1 #{i}")]).unwrap();
        }
        let r3 = process_git_repo_change(&store, &auto_path, &syncing, "v1", &proj.id, &repo, &bus).unwrap();
        assert!(r3.storm_skipped);
        assert_eq!(r3.commit_events, 0);

        let _ = fs::remove_dir_all(&dir);
    }
}
