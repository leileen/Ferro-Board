use std::collections::HashMap;
use std::fs;
use std::path::Path;

use ferro_core::{ArchitectCommitResult, ArchitectTaskDraft, ProjectStore};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::docs_hub;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchitectPlanPreview {
    pub epic_title: String,
    pub tasks: Vec<ArchitectTaskDraft>,
    pub removed_cycles: Vec<String>,
    pub repaired_json: bool,
    pub source_summary: String,
}

/// Strips markdown fences, extracts outer JSON object, and removes trailing commas
/// so smaller local models (7B–8B) succeed reliably.
pub fn repair_json_payload(raw: &str) -> (String, bool) {
    let mut repaired = false;
    let mut s = raw.trim().to_string();

    if s.starts_with("```") {
        repaired = true;
        if let Some(nl) = s.find('\n') {
            s = s[nl + 1..].to_string();
        }
        if let Some(end) = s.rfind("```") {
            s = s[..end].to_string();
        }
        s = s.trim().to_string();
    }

    if let (Some(start), Some(end)) = (s.find('{'), s.rfind('}'))
        && end > start
        && (start > 0 || end + 1 < s.len())
    {
        repaired = true;
        s = s[start..=end].to_string();
    }

    // Remove trailing commas before `}` or `]`
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut in_str = false;
    let mut escape = false;
    for i in 0..chars.len() {
        let ch = chars[i];
        if escape {
            out.push(ch);
            escape = false;
            continue;
        }
        if ch == '\\' && in_str {
            out.push(ch);
            escape = true;
            continue;
        }
        if ch == '"' {
            in_str = !in_str;
            out.push(ch);
            continue;
        }
        if !in_str && ch == ',' {
            let mut j = i + 1;
            while j < chars.len() && chars[j].is_whitespace() {
                j += 1;
            }
            if j < chars.len() && (chars[j] == '}' || chars[j] == ']') {
                repaired = true;
                continue;
            }
        }
        out.push(ch);
    }

    (out, repaired)
}

/// Validates AI Architect JSON output and runs 3-color DFS cycle detection over `blockedBy`,
/// removing circular edges so the Dry-Run Preview is guaranteed DAG-safe.
pub fn parse_and_validate_plan(raw_response: &str, source_summary: &str) -> Result<ArchitectPlanPreview, String> {
    let (json_text, repaired) = repair_json_payload(raw_response);
    let val: Value = serde_json::from_str(&json_text)
        .map_err(|e| format!("AI Architect returned invalid JSON even after repair: {e}"))?;

    let epic_title = val
        .get("epicTitle")
        .or_else(|| val.get("epic_title"))
        .or_else(|| val.get("title"))
        .and_then(Value::as_str)
        .unwrap_or("New Initiative")
        .trim()
        .to_string();

    let raw_tasks = val
        .get("tasks")
        .and_then(Value::as_array)
        .ok_or_else(|| "AI Architect JSON is missing the 'tasks' array.".to_string())?;

    let mut tasks: Vec<ArchitectTaskDraft> = Vec::new();
    for (idx, item) in raw_tasks.iter().enumerate() {
        let title = item
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_string();
        if title.is_empty() {
            continue;
        }
        let client_id = item
            .get("clientId")
            .or_else(|| item.get("client_id"))
            .or_else(|| item.get("id"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("T{}", idx + 1));

        let subtasks = item
            .get("subtasks")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .take(10)
                    .collect()
            })
            .unwrap_or_default();

        let blocked_by = item
            .get("blockedBy")
            .or_else(|| item.get("blocked_by"))
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();

        let start_date = item
            .get("startDate")
            .or_else(|| item.get("start_date"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let end_date = item
            .get("endDate")
            .or_else(|| item.get("end_date"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        tasks.push(ArchitectTaskDraft {
            client_id,
            title,
            notes: item.get("notes").and_then(Value::as_str).unwrap_or("").trim().to_string(),
            priority: item.get("priority").and_then(Value::as_str).map(str::to_string),
            start_date,
            end_date,
            subtasks,
            blocked_by,
            included: true,
        });
    }

    if tasks.is_empty() {
        return Err("AI Architect generated zero valid tasks.".to_string());
    }

    let removed_cycles = break_dependency_cycles(&mut tasks);

    Ok(ArchitectPlanPreview {
        epic_title,
        tasks,
        removed_cycles,
        repaired_json: repaired,
        source_summary: source_summary.to_string(),
    })
}

/// 3-color DFS cycle breaker over `task.blocked_by` edges.
pub fn break_dependency_cycles(tasks: &mut [ArchitectTaskDraft]) -> Vec<String> {
    let valid_ids: std::collections::HashSet<String> =
        tasks.iter().map(|t| t.client_id.clone()).collect();
    // Strip unknown IDs & self-references first.
    for t in tasks.iter_mut() {
        let own = t.client_id.clone();
        t.blocked_by.retain(|b| b != &own && valid_ids.contains(b));
    }

    let mut color: HashMap<String, u8> = HashMap::new(); // 0=unvisited, 1=visiting, 2=done
    let mut removed: Vec<String> = Vec::new();
    let idx_map: HashMap<String, usize> = tasks
        .iter()
        .enumerate()
        .map(|(i, t)| (t.client_id.clone(), i))
        .collect();

    fn dfs(
        node: &str,
        tasks: &mut [ArchitectTaskDraft],
        idx_map: &HashMap<String, usize>,
        color: &mut HashMap<String, u8>,
        removed: &mut Vec<String>,
    ) {
        color.insert(node.to_string(), 1);
        let Some(&idx) = idx_map.get(node) else {
            return;
        };
        let deps = tasks[idx].blocked_by.clone();
        let mut kept = Vec::with_capacity(deps.len());
        for dep in deps {
            match color.get(&dep).copied().unwrap_or(0) {
                1 => {
                    removed.push(format!("{dep} -> {node}"));
                }
                0 => {
                    dfs(&dep, tasks, idx_map, color, removed);
                    kept.push(dep);
                }
                _ => {
                    kept.push(dep);
                }
            }
        }
        tasks[idx].blocked_by = kept;
        color.insert(node.to_string(), 2);
    }

    let all_ids: Vec<String> = tasks.iter().map(|t| t.client_id.clone()).collect();
    for id in all_ids {
        if color.get(&id).copied().unwrap_or(0) == 0 {
            dfs(&id, tasks, &idx_map, &mut color, &mut removed);
        }
    }
    removed
}

pub fn architect_system_prompt(today: &str) -> String {
    format!(
        "You are Ferro AI Architect. Convert the provided project specification/PRD into a clean, actionable execution graph. \
Today is {today}. Reply ONLY with valid JSON matching this exact shape (no markdown fences, no commentary):\n\
{{\"epicTitle\":\"...\",\"tasks\":[{{\"clientId\":\"T1\",\"title\":\"...\",\"notes\":\"...\",\"priority\":\"high\",\"startDate\":\"YYYY-MM-DD\",\"endDate\":\"YYYY-MM-DD\",\"subtasks\":[\"...\"],\"blockedBy\":[]}}]}}\n\
Ensure blockedBy only references earlier clientId values with NO circular dependencies. Generate 3 to 8 concise tasks."
    )
}

pub fn commit_plan_with_optional_backlinks(
    store: &ProjectStore,
    project_id: &str,
    epic_title: &str,
    drafts: &[ArchitectTaskDraft],
    docs_root: Option<&Path>,
    doc_rel_path: Option<&str>,
    insert_backlinks: bool,
    write_guard: &docs_hub::DocsWriteGuardMap,
) -> Result<ArchitectCommitResult, String> {
    let result = store
        .apply_architect_graph_tx(project_id, epic_title, drafts)
        .map_err(|e| e.to_string())?;

    if insert_backlinks
        && let (Some(root), Some(rel)) = (docs_root, doc_rel_path.filter(|s| !s.trim().is_empty()))
        && let Ok(full_path) = docs_hub::resolve_safe_doc_path(root, rel)
        && let Ok(mut content) = fs::read_to_string(&full_path)
    {
        let mut section = String::from("\n\n---\n### Linked Ferro Board Tasks\n");
        for draft in drafts.iter().filter(|d| d.included) {
            if let Some(code) = result.task_codes_by_client_id.get(&draft.client_id) {
                section.push_str(&format!("- [[{code}]] {}\n", draft.title.trim()));
            }
        }
        content.push_str(&section);
        let hash = docs_hub::sha256_hex(&content);
        docs_hub::record_write_guard(write_guard, &full_path, &hash);
        let _ = fs::write(&full_path, content.as_bytes());
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repairs_fenced_json_with_trailing_commas_and_breaks_cycles() {
        let dirty = r#"Sure! Here is the plan:
```json
{
  "epicTitle": "Launch v1.3",
  "tasks": [
    {
      "clientId": "T1",
      "title": "Schema",
      "priority": "high",
      "subtasks": ["Add DDL",],
      "blockedBy": ["T2"],
    },
    {
      "clientId": "T2",
      "title": "UI",
      "blockedBy": ["T1", "MISSING"],
    },
  ],
}
```"#;
        let preview = parse_and_validate_plan(dirty, "spec.md").unwrap();
        assert!(preview.repaired_json);
        assert_eq!(preview.epic_title, "Launch v1.3");
        assert_eq!(preview.tasks.len(), 2);
        assert!(!preview.removed_cycles.is_empty(), "expected cycle to be detected and removed");
        // After cycle removal, T2 cannot still block T1 AND T1 block T2.
        let t1_blocks_t2 = preview.tasks[1].blocked_by.contains(&"T1".to_string());
        let t2_blocks_t1 = preview.tasks[0].blocked_by.contains(&"T2".to_string());
        assert!(!(t1_blocks_t2 && t2_blocks_t1));
        assert!(!preview.tasks[1].blocked_by.contains(&"MISSING".to_string()));
    }
}
