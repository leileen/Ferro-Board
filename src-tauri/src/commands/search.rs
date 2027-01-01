use std::collections::{HashMap, HashSet};

use ferro_core::{Project, ProjectStore, TaskItem, TaskStatus};
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

const MAX_HISTORY_RESULTS: usize = 5;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotlightTaskHit {
    pub task: TaskItem,
    pub project_key: String,
    pub project_name: String,
    pub match_field: String,
    pub match_snippet: String,
    pub score: u32,
    pub labels: Vec<String>,
    pub subtask_total: usize,
    pub subtask_done: usize,
    pub attachment_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotlightHistoryHit {
    pub task_id: String,
    pub task_key: String,
    pub task_title: String,
    pub project_id: String,
    pub field: String,
    pub old_value: String,
    pub new_value: String,
    pub actor: String,
    pub at: i64,
    pub seq: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SpotlightSearchResponse {
    pub tasks: Vec<SpotlightTaskHit>,
    pub projects: Vec<Project>,
    pub history: Vec<SpotlightHistoryHit>,
}

/// Diacritic-insensitive Vietnamese + ASCII lowercase folding (zero external crates).
pub fn fold_vietnamese(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        let mapped = match lower {
            'à' | 'á' | 'ạ' | 'ả' | 'ã' | 'â' | 'ầ' | 'ấ' | 'ậ' | 'ẩ' | 'ẫ' | 'ă' | 'ằ' | 'ắ'
            | 'ặ' | 'ẳ' | 'ẵ' => 'a',
            'è' | 'é' | 'ẹ' | 'ẻ' | 'ẽ' | 'ê' | 'ề' | 'ế' | 'ệ' | 'ể' | 'ễ' => 'e',
            'ì' | 'í' | 'ị' | 'ỉ' | 'ĩ' => 'i',
            'ò' | 'ó' | 'ọ' | 'ỏ' | 'õ' | 'ô' | 'ồ' | 'ố' | 'ộ' | 'ổ' | 'ỗ' | 'ơ' | 'ờ' | 'ớ'
            | 'ợ' | 'ở' | 'ỡ' => 'o',
            'ù' | 'ú' | 'ụ' | 'ủ' | 'ũ' | 'ư' | 'ừ' | 'ứ' | 'ự' | 'ử' | 'ữ' => 'u',
            'ỳ' | 'ý' | 'ỵ' | 'ỷ' | 'ỹ' => 'y',
            'đ' => 'd',
            // Strip combining diacritical marks (handles NFD input as well as NFC)
            '\u{0300}'..='\u{036f}' => continue,
            other => other,
        };
        out.push(mapped);
    }
    out
}

fn truncate_snippet(text: &str, max_chars: usize) -> String {
    let cleaned = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = cleaned.chars();
    let collected: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{collected}…")
    } else {
        collected
    }
}

fn make_snippet(raw: &str, folded_query: &str) -> String {
    let folded_raw = fold_vietnamese(raw);
    if let Some(byte_pos) = folded_raw.find(folded_query) {
        let char_pos = folded_raw[..byte_pos].chars().count();
        let raw_chars: Vec<char> = raw.chars().collect();
        let start = char_pos.saturating_sub(28);
        let end = (char_pos + folded_query.chars().count() + 64).min(raw_chars.len());
        let slice: String = raw_chars[start..end].iter().collect();
        let prefix = if start > 0 { "…" } else { "" };
        let suffix = if end < raw_chars.len() { "…" } else { "" };
        return format!("{prefix}{}{suffix}", slice.split_whitespace().collect::<Vec<_>>().join(" "));
    }
    truncate_snippet(raw, 96)
}

pub fn spotlight_search_store(
    store: &ProjectStore,
    query: &str,
    limit: u32,
) -> Result<SpotlightSearchResponse, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(SpotlightSearchResponse::default());
    }
    let folded_query = fold_vietnamese(trimmed);
    let words: Vec<String> = folded_query
        .split_whitespace()
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect();
    if words.is_empty() {
        return Ok(SpotlightSearchResponse::default());
    }

    let projects = store.projects(false).map_err(map_err)?;
    let proj_map: HashMap<String, &Project> =
        projects.iter().map(|p| (p.id.clone(), p)).collect();

    let mut matched_projects = Vec::new();
    for p in &projects {
        let hay = fold_vietnamese(&format!("{} {} {}", p.name, p.key, p.notes));
        if words.iter().all(|w| hay.contains(w.as_str())) {
            matched_projects.push(p.clone());
        }
    }

    // Load all active tasks per non-archived project, labels, subtasks, and attachments
    let mut task_map: HashMap<String, TaskItem> = HashMap::new();
    let mut labels_by_project: HashMap<String, HashMap<String, String>> = HashMap::new();
    let mut subtasks_by_parent: HashMap<String, Vec<TaskItem>> = HashMap::new();
    let mut attachments_by_task: HashMap<String, Vec<String>> = HashMap::new();
    let mut active_tasks: Vec<TaskItem> = Vec::new();

    for p in &projects {
        let labels: HashMap<String, String> = store
            .labels(p.id.clone())
            .map_err(map_err)?
            .into_iter()
            .map(|l| (l.id, l.name))
            .collect();
        labels_by_project.insert(p.id.clone(), labels);

        for task in store.tasks(p.id.clone()).map_err(map_err)? {
            if let Some(ref pid) = task.parent_id {
                subtasks_by_parent.entry(pid.clone()).or_default().push(task.clone());
            }
            if let Ok(atts) = store.attachments(task.id.clone())
                && !atts.is_empty()
            {
                attachments_by_task.insert(
                    task.id.clone(),
                    atts.into_iter().map(|a| a.filename).collect(),
                );
            }
            task_map.insert(task.id.clone(), task.clone());
            active_tasks.push(task);
        }
    }

    // Load recent task history (for both ranking fallback and top-5 history list)
    let recent_changes = store.recent_task_changes(200).unwrap_or_default();
    let mut history_hits: Vec<SpotlightHistoryHit> = Vec::new();
    let mut history_text_by_task: HashMap<String, Vec<(String, i64)>> = HashMap::new();

    for change in recent_changes {
        let Some(task) = task_map.get(&change.task_id) else {
            continue;
        };
        let Some(proj) = proj_map.get(&task.project_id) else {
            continue;
        };
        let combined = format!(
            "{} {} {} {}",
            change.field, change.old_value, change.new_value, change.actor
        );
        let folded_change = fold_vietnamese(&combined);
        if words.iter().all(|w| folded_change.contains(w.as_str())) {
            history_text_by_task
                .entry(change.task_id.clone())
                .or_default()
                .push((format!("{}: {}", change.field, change.new_value), change.at));
            if history_hits.len() < MAX_HISTORY_RESULTS {
                history_hits.push(SpotlightHistoryHit {
                    task_id: task.id.clone(),
                    task_key: format!("{}-{}", proj.key, task.number),
                    task_title: task.title.clone(),
                    project_id: task.project_id.clone(),
                    field: change.field,
                    old_value: change.old_value,
                    new_value: change.new_value,
                    actor: change.actor,
                    at: change.at,
                    seq: change.seq,
                });
            }
        }
    }

    let mut scored: Vec<SpotlightTaskHit> = Vec::new();
    let mut seen_history_task_ids: HashSet<String> = HashSet::new();

    for task in active_tasks {
        let Some(proj) = proj_map.get(&task.project_id) else {
            continue;
        };
        let task_key = format!("{}-{}", proj.key, task.number);
        let folded_key = fold_vietnamese(&task_key);
        let folded_title = fold_vietnamese(&task.title);
        let folded_notes = fold_vietnamese(&task.notes);
        let label_names: Vec<String> = labels_by_project
            .get(&task.project_id)
            .map(|m| {
                task.label_ids
                    .iter()
                    .filter_map(|id| m.get(id).cloned())
                    .collect()
            })
            .unwrap_or_default();
        let folded_labels: Vec<String> = label_names.iter().map(|s| fold_vietnamese(s)).collect();
        let subs = subtasks_by_parent.get(&task.id).cloned().unwrap_or_default();
        let subtask_total = subs.len();
        let subtask_done = subs.iter().filter(|s| s.status == TaskStatus::Done).count();
        let folded_subtasks: Vec<(String, String)> = subs
            .iter()
            .map(|s| (s.title.clone(), fold_vietnamese(&s.title)))
            .collect();
        let att_names = attachments_by_task.get(&task.id).cloned().unwrap_or_default();
        let folded_atts: Vec<(String, String)> = att_names
            .iter()
            .map(|a| (a.clone(), fold_vietnamese(a)))
            .collect();

        let mut best_score: u32 = 0;
        let mut match_field = String::new();
        let mut match_snippet = String::new();

        // Exact key or exact title match (120)
        if folded_key == folded_query || folded_title == folded_query {
            best_score = 120;
            match_field = if folded_key == folded_query {
                "key".into()
            } else {
                "title".into()
            };
            match_snippet = task.title.clone();
        } else if words
            .iter()
            .all(|w| folded_key.contains(w.as_str()) || folded_title.contains(w.as_str()))
        {
            // Word-prefix boost (75) vs contains (60)
            let is_prefix = words.iter().all(|w| {
                folded_key.starts_with(w.as_str())
                    || folded_title
                        .split(|c: char| !c.is_alphanumeric())
                        .any(|part| part.starts_with(w.as_str()))
            });
            best_score = if is_prefix { 75 } else { 60 };
            match_field = "title".into();
            match_snippet = task.title.clone();
        } else if let Some((raw_sub, _)) = folded_subtasks
            .iter()
            .find(|(_, folded)| words.iter().all(|w| folded.contains(w.as_str())))
        {
            best_score = 45;
            match_field = "subtask".into();
            match_snippet = truncate_snippet(raw_sub, 96);
        } else if words
            .iter()
            .all(|w| folded_labels.iter().any(|l| l.contains(w.as_str())))
        {
            best_score = 40;
            match_field = "label".into();
            match_snippet = label_names.join(", ");
        } else if !folded_notes.is_empty() && words.iter().all(|w| folded_notes.contains(w.as_str()))
        {
            best_score = 25;
            match_field = "notes".into();
            match_snippet = make_snippet(&task.notes, words[0].as_str());
        } else if let Some((raw_att, _)) = folded_atts
            .iter()
            .find(|(_, folded)| words.iter().all(|w| folded.contains(w.as_str())))
        {
            best_score = 18;
            match_field = "attachment".into();
            match_snippet = raw_att.clone();
        } else if let Some(entries) = history_text_by_task.get(&task.id)
            && seen_history_task_ids.len() < MAX_HISTORY_RESULTS
            && let Some((snippet, _)) = entries.first()
        {
            best_score = 10;
            match_field = "history".into();
            match_snippet = truncate_snippet(snippet, 96);
            seen_history_task_ids.insert(task.id.clone());
        }

        if best_score > 0 {
            let open_boost = if task.status != TaskStatus::Done { 2 } else { 0 };
            scored.push(SpotlightTaskHit {
                task,
                project_key: proj.key.clone(),
                project_name: proj.name.clone(),
                match_field,
                match_snippet,
                score: best_score + open_boost,
                labels: label_names,
                subtask_total,
                subtask_done,
                attachment_names: att_names,
            });
        }
    }

    scored.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then(b.task.created_at.cmp(&a.task.created_at))
            .then(b.task.number.cmp(&a.task.number))
    });
    scored.truncate(limit.clamp(1, 50) as usize);

    Ok(SpotlightSearchResponse {
        tasks: scored,
        projects: matched_projects,
        history: history_hits,
    })
}

#[tauri::command]
pub fn spotlight_search(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> Result<SpotlightSearchResponse, String> {
    spotlight_search_store(&state.store(), &query, limit.unwrap_or(20))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::{TaskItem, TaskStatus};
    use uuid::Uuid;

    #[test]
    fn fold_vietnamese_handles_diacritics_and_d_stroke() {
        assert_eq!(fold_vietnamese("Báo cáo tài chính"), "bao cao tai chinh");
        assert_eq!(fold_vietnamese("Đường dẫn mới"), "duong dan moi");
        assert_eq!(fold_vietnamese("Kế hoạch tuần sau"), "ke hoach tuan sau");
    }

    #[test]
    fn spotlight_ranks_by_weight_folds_diacritics_and_caps_history_at_5() {
        let dir = std::env::temp_dir().join(format!("ferro-spotlight-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("FerroBoard.sqlite");
        let store = ProjectStore::open(db.to_string_lossy().into_owned()).unwrap();
        store.set_actor("spotlight-test");

        let proj = store.create_project("Vận hành".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        // 1. Exact title match ("Báo cáo")
        let t_exact = store.create_task(todo.id.clone(), "Báo cáo".into(), false).unwrap();

        // 2. Title contains match
        let t_title = store
            .create_task(todo.id.clone(), "Tổng hợp báo cáo quý".into(), false)
            .unwrap();

        // 3. Subtask match
        let t_sub_parent = store
            .create_task(todo.id.clone(), "Chốt dữ liệu".into(), false)
            .unwrap();
        store
            .create_task_with_parent(
                todo.id.clone(),
                "Xuất báo cáo PDF".into(),
                false,
                Some(t_sub_parent.id.clone()),
            )
            .unwrap();

        // 4. Label match
        let lbl = store
            .create_label(proj.id.clone(), "Báo cáo".into(), "#ff0000".into())
            .unwrap();
        let t_label = store.create_task(todo.id.clone(), "Kiểm tra số".into(), false).unwrap();
        store.set_task_labels(t_label.id.clone(), vec![lbl.id]).unwrap();

        // 5. Notes match
        let t_notes = store.create_task(todo.id.clone(), "Việc khác".into(), false).unwrap();
        store
            .update_task(TaskItem {
                notes: "Nhớ gửi báo cáo cho team".into(),
                ..t_notes.clone()
            })
            .unwrap();

        // 6. Attachment match
        let att_path = dir.join("bao-cao-2026.txt");
        std::fs::write(&att_path, b"hello").unwrap();
        let t_att = store.create_task(todo.id.clone(), "Lưu trữ file".into(), false).unwrap();
        store
            .add_attachment(t_att.id.clone(), att_path.to_string_lossy().into_owned(), None)
            .unwrap();

        // 7. History-only matches (create 7 tasks whose old title had "bao cao")
        for i in 0..7 {
            let h = store
                .create_task(todo.id.clone(), format!("Báo cáo cũ {i}"), false)
                .unwrap();
            store
                .update_task(TaskItem {
                    title: format!("Đã đổi tên {i}"),
                    ..h
                })
                .unwrap();
        }

        let res = spotlight_search_store(&store, "bao cao", 30).unwrap();
        let ids: Vec<&str> = res.tasks.iter().map(|h| h.task.id.as_str()).collect();
        let pos = |id: &str| ids.iter().position(|x| *x == id).unwrap();

        assert!(pos(&t_exact.id) < pos(&t_title.id), "exact title > title contains");
        assert!(pos(&t_title.id) < pos(&t_sub_parent.id), "title > subtask");
        assert!(pos(&t_sub_parent.id) < pos(&t_label.id), "subtask > label");
        assert!(pos(&t_label.id) < pos(&t_notes.id), "label > notes");
        assert!(pos(&t_notes.id) < pos(&t_att.id), "notes > attachment");
        assert!(res.history.len() <= MAX_HISTORY_RESULTS, "history hits capped at 5");
        let history_task_hits = res.tasks.iter().filter(|h| h.match_field == "history").count();
        assert!(history_task_hits <= MAX_HISTORY_RESULTS, "history task fallbacks capped at 5");

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
