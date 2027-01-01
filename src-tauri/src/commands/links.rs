use std::collections::{HashMap, HashSet};

use ferro_core::{ItemLink, LinkKind, ProjectStore, TaskItem, TaskStatus};
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

fn status_str(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskLinkView {
    pub id: String,
    pub direction: String,
    pub kind: LinkKind,
    pub other_task_id: Option<String>,
    pub other_task_key: Option<String>,
    pub other_task_title: Option<String>,
    pub other_task_status: Option<String>,
    pub target_ref: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskBlockerInfo {
    pub task_id: String,
    pub task_key: String,
    pub title: String,
    pub status: String,
}

/// Explicit DFS cycle detection for directed `blocks` edges (`source -> target`).
/// Returns `true` if adding `source -> target` would introduce a self-loop or cycle.
pub fn has_blocks_cycle_dfs(edges: &[(String, String)], source: &str, target: &str) -> bool {
    if source == target {
        return true;
    }
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for (u, v) in edges {
        adj.entry(u.as_str()).or_default().push(v.as_str());
    }

    let mut visited: HashSet<&str> = HashSet::new();
    let mut stack: Vec<&str> = vec![target];

    while let Some(node) = stack.pop() {
        if node == source {
            return true;
        }
        if !visited.insert(node) {
            continue;
        }
        if let Some(neighbors) = adj.get(node) {
            for &next in neighbors {
                if !visited.contains(next) {
                    stack.push(next);
                }
            }
        }
    }
    false
}

pub fn list_task_links_from_store(
    store: &ProjectStore,
    task_id: &str,
) -> Result<Vec<TaskLinkView>, String> {
    let links = store.item_links(Some(task_id.to_string())).map_err(map_err)?;
    let projects = store.projects(true).map_err(map_err)?;
    let proj_keys: HashMap<String, String> = projects
        .into_iter()
        .map(|p| (p.id, p.key))
        .collect();
    let tasks = store.all_tasks().map_err(map_err)?;
    let task_map: HashMap<String, TaskItem> = tasks
        .into_iter()
        .map(|t| (t.id.clone(), t))
        .collect();

    let format_task = |id: &str| -> (Option<String>, Option<String>, Option<String>) {
        let Some(task) = task_map.get(id) else {
            return (None, None, None);
        };
        let key = proj_keys
            .get(&task.project_id)
            .map(|pk| format!("{pk}-{}", task.number))
            .unwrap_or_else(|| format!("TASK-{}", task.number));
        (
            Some(key),
            Some(task.title.clone()),
            Some(status_str(task.status).to_string()),
        )
    };

    let mut views = Vec::with_capacity(links.len());
    for link in links {
        match link.kind {
            LinkKind::Blocks => {
                if link.source_item == task_id {
                    let other_id = link.target_item.clone();
                    let (key, title, status) = other_id
                        .as_deref()
                        .map(format_task)
                        .unwrap_or((None, None, None));
                    views.push(TaskLinkView {
                        id: link.id,
                        direction: "blocks".to_string(),
                        kind: link.kind,
                        other_task_id: other_id,
                        other_task_key: key,
                        other_task_title: title,
                        other_task_status: status,
                        target_ref: None,
                        created_at: link.created_at,
                    });
                } else {
                    let other_id = Some(link.source_item.clone());
                    let (key, title, status) = format_task(&link.source_item);
                    views.push(TaskLinkView {
                        id: link.id,
                        direction: "blocked_by".to_string(),
                        kind: link.kind,
                        other_task_id: other_id,
                        other_task_key: key,
                        other_task_title: title,
                        other_task_status: status,
                        target_ref: None,
                        created_at: link.created_at,
                    });
                }
            }
            LinkKind::Relates => {
                let other = if link.source_item == task_id {
                    link.target_item.clone()
                } else {
                    Some(link.source_item.clone())
                };
                let (key, title, status) = other
                    .as_deref()
                    .map(format_task)
                    .unwrap_or((None, None, None));
                views.push(TaskLinkView {
                    id: link.id,
                    direction: "relates".to_string(),
                    kind: link.kind,
                    other_task_id: other,
                    other_task_key: key,
                    other_task_title: title,
                    other_task_status: status,
                    target_ref: None,
                    created_at: link.created_at,
                });
            }
            LinkKind::Evidence => {
                views.push(TaskLinkView {
                    id: link.id,
                    direction: "evidence".to_string(),
                    kind: link.kind,
                    other_task_id: None,
                    other_task_key: None,
                    other_task_title: None,
                    other_task_status: None,
                    target_ref: link.target_ref,
                    created_at: link.created_at,
                });
            }
        }
    }

    Ok(views)
}

pub fn add_task_link_in_store(
    store: &ProjectStore,
    from_id: &str,
    to_id: &str,
    link_type: &str,
) -> Result<ItemLink, String> {
    let normalized = link_type.trim().to_ascii_lowercase();
    let (source, target, kind) = match normalized.as_str() {
        "blocks" => (from_id, to_id, LinkKind::Blocks),
        "blocked_by" | "blocked-by" => (to_id, from_id, LinkKind::Blocks),
        "relates" | "relates_to" | "relates-to" => (from_id, to_id, LinkKind::Relates),
        other => {
            return Err(format!(
                "Unsupported link type '{other}'. Use blocks, blocked_by, or relates."
            ));
        }
    };

    if source == target {
        return Err("A task cannot link to itself.".to_string());
    }

    if kind == LinkKind::Blocks {
        let all_links = store.item_links(None).map_err(map_err)?;
        let edges: Vec<(String, String)> = all_links
            .into_iter()
            .filter(|l| l.kind == LinkKind::Blocks)
            .filter_map(|l| l.target_item.map(|t| (l.source_item, t)))
            .collect();
        if has_blocks_cycle_dfs(&edges, source, target) {
            return Err(
                "Circular dependency detected: adding this blocking link would create a cycle."
                    .to_string(),
            );
        }
    }

    store
        .create_item_link(source.to_string(), kind, Some(target.to_string()), None)
        .map_err(map_err)
}

pub fn list_task_blockers_from_store(
    store: &ProjectStore,
    task_id: &str,
) -> Result<Vec<TaskBlockerInfo>, String> {
    let views = list_task_links_from_store(store, task_id)?;
    Ok(views
        .into_iter()
        .filter(|v| {
            v.direction == "blocked_by"
                && v.other_task_status.as_deref().is_some_and(|s| s != "done")
        })
        .filter_map(|v| {
            Some(TaskBlockerInfo {
                task_id: v.other_task_id?,
                task_key: v.other_task_key.unwrap_or_else(|| "TASK".to_string()),
                title: v.other_task_title.unwrap_or_default(),
                status: v.other_task_status.unwrap_or_default(),
            })
        })
        .collect())
}

#[tauri::command]
pub fn list_task_links(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<TaskLinkView>, String> {
    list_task_links_from_store(&state.store(), &task_id)
}

#[tauri::command]
pub fn add_task_link(
    state: State<'_, AppState>,
    from_id: String,
    to_id: String,
    link_type: String,
) -> Result<ItemLink, String> {
    add_task_link_in_store(&state.store(), &from_id, &to_id, &link_type)
}

#[tauri::command]
pub fn remove_task_link(state: State<'_, AppState>, link_id: String) -> Result<(), String> {
    state.store().delete_item_link(link_id).map_err(map_err)
}

#[tauri::command]
pub fn list_task_blockers(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<TaskBlockerInfo>, String> {
    list_task_blockers_from_store(&state.store(), &task_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dfs_detects_direct_transitive_and_self_cycles() {
        let edges = vec![
            ("A".to_string(), "B".to_string()),
            ("B".to_string(), "C".to_string()),
        ];

        assert!(has_blocks_cycle_dfs(&edges, "A", "A"));
        assert!(has_blocks_cycle_dfs(&edges, "B", "A"));
        assert!(has_blocks_cycle_dfs(&edges, "C", "A"));
        assert!(!has_blocks_cycle_dfs(&edges, "A", "C"));
        assert!(!has_blocks_cycle_dfs(&edges, "C", "D"));
    }

    #[test]
    fn add_task_link_blocks_cycles_and_normalizes_blocked_by() {
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("Deps".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();
        let a = store.create_task(todo.id.clone(), "Task A".into(), false).unwrap();
        let b = store.create_task(todo.id.clone(), "Task B".into(), false).unwrap();
        let c = store.create_task(todo.id, "Task C".into(), false).unwrap();

        // Self-link refused
        assert!(add_task_link_in_store(&store, &a.id, &a.id, "blocks").is_err());

        // A blocks B
        add_task_link_in_store(&store, &a.id, &b.id, "blocks").unwrap();
        // C blocked_by B  <=>  B blocks C
        add_task_link_in_store(&store, &c.id, &b.id, "blocked_by").unwrap();

        // Direct cycle B -> A refused
        let err = add_task_link_in_store(&store, &b.id, &a.id, "blocks").unwrap_err();
        assert!(err.to_lowercase().contains("cycle"));

        // Transitive cycle C -> A refused
        let err2 = add_task_link_in_store(&store, &c.id, &a.id, "blocks").unwrap_err();
        assert!(err2.to_lowercase().contains("cycle"));

        // Relates link is allowed
        add_task_link_in_store(&store, &c.id, &a.id, "relates").unwrap();

        let b_blockers = list_task_blockers_from_store(&store, &b.id).unwrap();
        assert_eq!(b_blockers.len(), 1);
        assert_eq!(b_blockers[0].task_id, a.id);

        // Once A is Done, B is no longer actively blocked
        store.set_task_status(a.id, TaskStatus::Done).unwrap();
        assert!(list_task_blockers_from_store(&store, &b.id).unwrap().is_empty());
    }
}
