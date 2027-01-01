use std::path::Path;

use ferro_core::{CommitDetails, FerroDomainEvent, GitLinkConfig};
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::git_binding::{
    BranchCreateResult, DirtyTreeStatus, TaskGitActivity, build_branch_slug,
    check_dirty_working_tree, create_and_checkout_branch, list_local_branches,
    match_task_code, read_current_branch, resolve_git_dir, scan_recent_commits_for_task,
};
use crate::platform;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct GitCommitDto {
    pub id: String,
    pub timestamp: String,
}

#[tauri::command]
pub fn project_repository(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Option<String>, String> {
    state.store.project_repository(project_id).map_err(map_err)
}

#[tauri::command]
pub fn set_project_repository(
    state: State<'_, AppState>,
    project_id: String,
    path: Option<String>,
) -> Result<(), String> {
    state
        .store
        .set_project_repository(project_id, path)
        .map_err(map_err)
}

#[tauri::command]
pub fn resolve_commit(
    state: State<'_, AppState>,
    project_id: String,
    id: String,
) -> Result<GitCommitDto, String> {
    let commit = state.store.resolve_commit(project_id, id).map_err(map_err)?;
    Ok(GitCommitDto {
        id: commit.id,
        timestamp: commit.timestamp,
    })
}

#[tauri::command]
pub fn commit_details(
    state: State<'_, AppState>,
    project_id: String,
    id: String,
) -> Result<CommitDetails, String> {
    state.store.commit_details(project_id, id).map_err(map_err)
}

#[tauri::command]
pub fn get_git_link_config(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Option<GitLinkConfig>, String> {
    let store = state.vault_store();
    store.get_git_link_config(&project_id).map_err(map_err)
}

#[tauri::command]
pub fn upsert_git_link_config(
    state: State<'_, AppState>,
    config: GitLinkConfig,
) -> Result<GitLinkConfig, String> {
    let store = state.vault_store();
    let saved = store.upsert_git_link_config(&config).map_err(map_err)?;
    let opt_repo = if saved.repo_path.trim().is_empty() {
        None
    } else {
        Some(saved.repo_path.clone())
    };
    let _ = store.set_project_repository(saved.project_id.clone(), opt_repo);
    Ok(saved)
}

#[tauri::command]
pub async fn get_task_git_activity(
    state: State<'_, AppState>,
    project_id: String,
    task_code: String,
    task_title: String,
) -> Result<TaskGitActivity, String> {
    // Drop vault lock immediately before any async Git I/O.
    let (repo_path, prefix) = {
        let store = state.vault_store();
        let cfg = store.get_git_link_config(&project_id).map_err(map_err)?;
        let legacy = store.project_repository(project_id.clone()).map_err(map_err)?;
        let repo = cfg
            .as_ref()
            .map(|c| c.repo_path.clone())
            .filter(|s| !s.trim().is_empty())
            .or(legacy);
        let pfx = cfg
            .map(|c| c.branch_prefix)
            .unwrap_or_else(|| "feat/".to_string());
        (repo, pfx)
    };

    let suggested_branch = build_branch_slug(&prefix, &task_code, &task_title);
    let Some(repo) = repo_path.filter(|s| !s.trim().is_empty()) else {
        return Ok(TaskGitActivity {
            repo_path: None,
            current_branch: None,
            matching_branches: Vec::new(),
            commits: Vec::new(),
            dirty_status: DirtyTreeStatus {
                is_dirty: false,
                changed_count: 0,
                sample_files: Vec::new(),
            },
            suggested_branch,
        });
    };

    let git_dir = resolve_git_dir(Path::new(&repo));
    let current_branch = git_dir.as_deref().and_then(read_current_branch);
    let matching_branches = git_dir
        .as_deref()
        .map(list_local_branches)
        .unwrap_or_default()
        .into_iter()
        .filter(|b| match_task_code(b, &task_code))
        .collect();

    let commits = scan_recent_commits_for_task(repo.clone(), task_code, 150)
        .await
        .unwrap_or_default();
    let dirty_status = check_dirty_working_tree(repo.clone()).await;

    Ok(TaskGitActivity {
        repo_path: Some(repo),
        current_branch,
        matching_branches,
        commits,
        dirty_status,
        suggested_branch,
    })
}

#[tauri::command]
pub async fn create_task_git_branch(
    state: State<'_, AppState>,
    project_id: String,
    branch_name: String,
    force_if_dirty: Option<bool>,
) -> Result<BranchCreateResult, String> {
    let repo_path = {
        let store = state.vault_store();
        let cfg = store.get_git_link_config(&project_id).map_err(map_err)?;
        let legacy = store.project_repository(project_id.clone()).map_err(map_err)?;
        cfg.map(|c| c.repo_path)
            .filter(|s| !s.trim().is_empty())
            .or(legacy)
            .ok_or_else(|| "No local Git repository linked to this project.".to_string())?
    };

    let res = create_and_checkout_branch(repo_path, branch_name, force_if_dirty.unwrap_or(false)).await?;
    if res.created {
        state.event_bus.publish(FerroDomainEvent::GitHeadChanged {
            project_id,
            branch: res.branch_name.clone(),
        });
    }
    Ok(res)
}

#[tauri::command]
pub fn open_project_repo_in_ide(
    state: State<'_, AppState>,
    project_id: String,
    ide: Option<String>,
) -> Result<(), String> {
    let repo_path = {
        let store = state.vault_store();
        let cfg = store.get_git_link_config(&project_id).map_err(map_err)?;
        let legacy = store.project_repository(project_id).map_err(map_err)?;
        cfg.map(|c| c.repo_path)
            .filter(|s| !s.trim().is_empty())
            .or(legacy)
            .ok_or_else(|| "No local Git repository linked to this project.".to_string())?
    };

    if ide.as_deref() == Some("explorer") {
        return platform::reveal_in_file_manager(&repo_path);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "code", &repo_path])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| format!("Could not launch VS Code: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("code")
            .arg(&repo_path)
            .spawn()
            .map_err(|e| format!("Could not launch VS Code: {e}"))?;
        Ok(())
    }
}
