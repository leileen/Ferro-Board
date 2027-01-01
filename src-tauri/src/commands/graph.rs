use std::collections::{HashMap, HashSet, VecDeque};
use std::path::Path;

use ferro_core::{LinkKind, Priority, TaskStatus};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;
use crate::util::{read_json_or_default, write_json_atomic};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NodePosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct GraphLayoutFile {
    pub projects: HashMap<String, HashMap<String, NodePosition>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub key: String,
    pub title: String,
    pub status: TaskStatus,
    pub priority: Priority,
    pub lane_id: String,
    pub due_date: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub is_blocked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CriticalPathResult {
    pub node_ids: Vec<String>,
    pub edge_ids: Vec<String>,
    pub length: usize,
}

pub fn load_graph_layout(path: &Path) -> Result<GraphLayoutFile, String> {
    read_json_or_default(path)
}

pub fn save_graph_layout_file(
    path: &Path,
    project_id: &str,
    positions: HashMap<String, NodePosition>,
) -> Result<(), String> {
    let mut data = load_graph_layout(path)?;
    data.projects.insert(project_id.to_string(), positions);
    write_json_atomic(path, &data)
}

/// Computes the longest blocking chain (critical path) on the DAG of unfinished tasks.
///
/// - `nodes`: `(task_id, is_done)`
/// - `edges`: `(edge_id, source_id, target_id)` representing directed `blocks` edges
pub fn compute_critical_path_dag(
    nodes: &[(String, bool)],
    edges: &[(String, String, String)],
) -> CriticalPathResult {
    let open_nodes: HashSet<&str> = nodes
        .iter()
        .filter(|(_, is_done)| !*is_done)
        .map(|(id, _)| id.as_str())
        .collect();

    if open_nodes.is_empty() {
        return CriticalPathResult {
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
            length: 0,
        };
    }

    let mut adj: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
    let mut indegree: HashMap<&str, usize> = HashMap::new();
    for &id in &open_nodes {
        indegree.insert(id, 0);
    }

    let mut active_edge_count = 0usize;
    for (edge_id, src, dst) in edges {
        if src == dst {
            continue;
        }
        if open_nodes.contains(src.as_str()) && open_nodes.contains(dst.as_str()) {
            adj.entry(src.as_str())
                .or_default()
                .push((dst.as_str(), edge_id.as_str()));
            *indegree.entry(dst.as_str()).or_insert(0) += 1;
            active_edge_count += 1;
        }
    }

    if active_edge_count == 0 {
        return CriticalPathResult {
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
            length: 0,
        };
    }

    // Kahn's topological sort
    let mut queue: VecDeque<&str> = indegree
        .iter()
        .filter(|(_, deg)| **deg == 0)
        .map(|(&id, _)| id)
        .collect();
    // Deterministic ordering for ties
    let mut initial: Vec<&str> = queue.drain(..).collect();
    initial.sort_unstable();
    queue.extend(initial);

    let mut topo: Vec<&str> = Vec::with_capacity(open_nodes.len());
    while let Some(u) = queue.pop_front() {
        topo.push(u);
        if let Some(neighbors) = adj.get(u) {
            for &(v, _) in neighbors {
                if let Some(deg) = indegree.get_mut(v) {
                    *deg = deg.saturating_sub(1);
                    if *deg == 0 {
                        queue.push_back(v);
                    }
                }
            }
        }
    }

    // Longest path DP over topologically ordered nodes (edges count as weight 1).
    let mut dist: HashMap<&str, usize> = HashMap::new();
    let mut pred: HashMap<&str, (&str, &str)> = HashMap::new();
    for &id in &topo {
        dist.insert(id, 0);
    }

    for &u in &topo {
        let d_u = dist.get(u).copied().unwrap_or(0);
        if let Some(neighbors) = adj.get(u) {
            for &(v, edge_id) in neighbors {
                let d_v = dist.get(v).copied().unwrap_or(0);
                if d_u + 1 > d_v {
                    dist.insert(v, d_u + 1);
                    pred.insert(v, (u, edge_id));
                }
            }
        }
    }

    let mut best_end: Option<&str> = None;
    let mut best_dist = 0usize;
    for &id in &topo {
        let d = dist.get(id).copied().unwrap_or(0);
        if d > best_dist || (d == best_dist && d > 0 && best_end.is_none_or(|b| id < b)) {
            best_dist = d;
            best_end = Some(id);
        }
    }

    let Some(mut curr) = best_end.filter(|_| best_dist > 0) else {
        return CriticalPathResult {
            node_ids: Vec::new(),
            edge_ids: Vec::new(),
            length: 0,
        };
    };

    let mut node_ids: Vec<String> = vec![curr.to_string()];
    let mut edge_ids: Vec<String> = Vec::new();
    let mut guard = 0usize;
    while let Some(&(prev, edge_id)) = pred.get(curr) {
        edge_ids.push(edge_id.to_string());
        node_ids.push(prev.to_string());
        curr = prev;
        guard += 1;
        if guard > open_nodes.len() {
            break;
        }
    }

    node_ids.reverse();
    edge_ids.reverse();
    let length = node_ids.len();

    CriticalPathResult {
        node_ids,
        edge_ids,
        length,
    }
}

#[tauri::command]
pub fn get_project_graph(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<ProjectGraphData, String> {
    let projects = state.store().projects(true).map_err(map_err)?;
    let project_key = projects
        .into_iter()
        .find(|p| p.id == project_id)
        .map(|p| p.key)
        .unwrap_or_else(|| "TASK".to_string());

    let tasks: Vec<_> = state
        .store()
        .tasks(project_id.clone())
        .map_err(map_err)?
        .into_iter()
        .filter(|t| t.archived_at.is_none())
        .collect();

    let task_ids: HashSet<String> = tasks.iter().map(|t| t.id.clone()).collect();
    let blocked_ids: HashSet<String> = state
        .store()
        .blocked_task_ids(Some(project_id.clone()))
        .map_err(map_err)?
        .into_iter()
        .collect();

    let layout = load_graph_layout(&state.graph_layout_path()).unwrap_or_default();
    let project_positions = layout.projects.get(&project_id);

    let nodes = tasks
        .into_iter()
        .map(|t| {
            let pos = project_positions.and_then(|m| m.get(&t.id));
            let key = format!("{project_key}-{}", t.number);
            let is_blocked = blocked_ids.contains(&t.id);
            GraphNode {
                id: t.id,
                key,
                title: t.title,
                status: t.status,
                priority: t.priority,
                lane_id: t.lane_id,
                due_date: t.due_date,
                x: pos.map(|p| p.x),
                y: pos.map(|p| p.y),
                is_blocked,
            }
        })
        .collect();

    let all_links = state.store().item_links(None).map_err(map_err)?;
    let mut edges = Vec::new();
    for link in all_links {
        let kind_str = match link.kind {
            LinkKind::Blocks => "blocks",
            LinkKind::Relates => "relates",
            LinkKind::Evidence => continue,
        };
        let Some(target) = link.target_item else {
            continue;
        };
        if task_ids.contains(&link.source_item) && task_ids.contains(&target) {
            edges.push(GraphEdge {
                id: link.id,
                source_id: link.source_item,
                target_id: target,
                kind: kind_str.to_string(),
            });
        }
    }

    Ok(ProjectGraphData { nodes, edges })
}

#[tauri::command]
pub fn save_graph_layout(
    state: State<'_, AppState>,
    project_id: String,
    positions: HashMap<String, NodePosition>,
) -> Result<(), String> {
    save_graph_layout_file(&state.graph_layout_path(), &project_id, positions)
}

#[tauri::command]
pub fn compute_critical_path(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<CriticalPathResult, String> {
    let tasks: Vec<_> = state
        .store()
        .tasks(project_id)
        .map_err(map_err)?
        .into_iter()
        .filter(|t| t.archived_at.is_none())
        .collect();

    let nodes: Vec<(String, bool)> = tasks
        .iter()
        .map(|t| (t.id.clone(), t.status == TaskStatus::Done))
        .collect();
    let task_ids: HashSet<String> = tasks.into_iter().map(|t| t.id).collect();

    let edges: Vec<(String, String, String)> = state
        .store()
        .item_links(None)
        .map_err(map_err)?
        .into_iter()
        .filter(|l| l.kind == LinkKind::Blocks)
        .filter_map(|l| {
            let target = l.target_item?;
            if task_ids.contains(&l.source_item) && task_ids.contains(&target) {
                Some((l.id, l.source_item, target))
            } else {
                None
            }
        })
        .collect();

    Ok(compute_critical_path_dag(&nodes, &edges))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn critical_path_picks_longest_unfinished_branch_in_diamond_dag() {
        // A -> B -> D (length 3)
        // A -> C -> E -> D (length 4)
        let nodes = vec![
            ("A".to_string(), false),
            ("B".to_string(), false),
            ("C".to_string(), false),
            ("D".to_string(), false),
            ("E".to_string(), false),
            ("Z".to_string(), false),
        ];
        let edges = vec![
            ("e1".to_string(), "A".to_string(), "B".to_string()),
            ("e2".to_string(), "B".to_string(), "D".to_string()),
            ("e3".to_string(), "A".to_string(), "C".to_string()),
            ("e4".to_string(), "C".to_string(), "E".to_string()),
            ("e5".to_string(), "E".to_string(), "D".to_string()),
        ];

        let result = compute_critical_path_dag(&nodes, &edges);
        assert_eq!(result.length, 4);
        assert_eq!(result.node_ids, vec!["A", "C", "E", "D"]);
        assert_eq!(result.edge_ids, vec!["e3", "e4", "e5"]);
    }

    #[test]
    fn critical_path_excludes_completed_nodes() {
        // A (done) -> B (open) -> C (open) => longest open chain is B -> C
        let nodes = vec![
            ("A".to_string(), true),
            ("B".to_string(), false),
            ("C".to_string(), false),
        ];
        let edges = vec![
            ("e1".to_string(), "A".to_string(), "B".to_string()),
            ("e2".to_string(), "B".to_string(), "C".to_string()),
        ];

        let result = compute_critical_path_dag(&nodes, &edges);
        assert_eq!(result.length, 2);
        assert_eq!(result.node_ids, vec!["B", "C"]);
        assert_eq!(result.edge_ids, vec!["e2"]);
    }

    #[test]
    fn graph_layout_round_trip_persists_per_project() {
        let dir = std::env::temp_dir().join(format!("ferro-graph-test-{}", uuid::Uuid::new_v4()));
        let path = dir.join("graph-layout.json");
        let mut pos_a = HashMap::new();
        pos_a.insert("t1".to_string(), NodePosition { x: 120.5, y: 240.0 });
        save_graph_layout_file(&path, "proj-a", pos_a).unwrap();

        let mut pos_b = HashMap::new();
        pos_b.insert("t2".to_string(), NodePosition { x: 300.0, y: 80.0 });
        save_graph_layout_file(&path, "proj-b", pos_b).unwrap();

        let loaded = load_graph_layout(&path).unwrap();
        assert_eq!(
            loaded.projects.get("proj-a").unwrap().get("t1"),
            Some(&NodePosition { x: 120.5, y: 240.0 })
        );
        assert_eq!(
            loaded.projects.get("proj-b").unwrap().get("t2"),
            Some(&NodePosition { x: 300.0, y: 80.0 })
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
