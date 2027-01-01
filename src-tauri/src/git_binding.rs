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
}
