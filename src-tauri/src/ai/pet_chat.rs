use chrono::Local;
use ferro_core::{ProjectStore, TaskStatus};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetChatAction {
    pub kind: String, // "create_task" | "start_focus" | "filter_tasks"
    pub label: String,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetChatReply {
    pub reply: String,
    pub source: String, // "ai" | "local"
    pub action: Option<PetChatAction>,
}

/// Builds a concise Vault snapshot for Pet Chat system prompts.
pub fn build_vault_context(store: &ProjectStore, vault_name: &str, project_id: Option<&str>) -> String {
    let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
    let projects = store.projects(false).unwrap_or_default();
    let mut lines = Vec::new();
    let mut overdue = 0usize;
    let mut due_today = 0usize;
    let mut doing_titles = Vec::new();
    let mut focus_candidates = Vec::new();

    for p in &projects {
        if project_id.is_some_and(|pid| !pid.is_empty() && pid != p.id) {
            continue;
        }
        let tasks = store.tasks(p.id.clone()).unwrap_or_default();
        for t in tasks {
            if t.archived_at.is_some() || t.status == TaskStatus::Done {
                continue;
            }
            let code = format!("{}-{}", p.key, t.number);
            if let Some(ref d) = t.due_date {
                if d.as_str() < today.as_str() {
                    overdue += 1;
                } else if d.as_str() == today.as_str() {
                    due_today += 1;
                }
            }
            if t.status == TaskStatus::Doing {
                doing_titles.push(format!("{code}: {}", t.title));
            } else if focus_candidates.len() < 8 {
                focus_candidates.push(format!("{code}: {}", t.title));
            }
        }
    }

    lines.push(format!("Vault: {vault_name} | Today: {today}"));
    lines.push(format!("Overdue: {overdue} | Due Today: {due_today} | In Progress: {}", doing_titles.len()));
    if !doing_titles.is_empty() {
        lines.push(format!("In Progress tasks: {}", doing_titles.join("; ")));
    }
    if !focus_candidates.is_empty() {
        lines.push(format!("Next tasks: {}", focus_candidates.join("; ")));
    }
    lines.join("\n")
}

/// Deterministic zero-latency fallback when AI provider is offline or disabled.
pub fn try_local_intent(store: &ProjectStore, message: &str, locale: &str) -> PetChatReply {
    let lower = message.trim().to_ascii_lowercase();
    let is_vi = locale == "vi";
    let today = Local::now().date_naive().format("%Y-%m-%d").to_string();

    // Quick create task intent
    for prefix in ["/task ", "tạo task ", "create task ", "add task "] {
        if let Some(rest) = lower.strip_prefix(prefix)
            && !rest.trim().is_empty()
        {
            let original_title = message
                .trim()
                .chars()
                .skip(prefix.chars().count())
                .collect::<String>()
                .trim()
                .to_string();
            return PetChatReply {
                reply: if is_vi {
                    format!("Mình đã sẵn sàng tạo thẻ \"{original_title}\". Bấm xác nhận bên dưới nhé!")
                } else {
                    format!("Ready to create task \"{original_title}\". Confirm below!")
                },
                source: "local".to_string(),
                action: Some(PetChatAction {
                    kind: "create_task".to_string(),
                    label: if is_vi { format!("Tạo thẻ: {original_title}") } else { format!("Create: {original_title}") },
                    payload: json!({ "title": original_title, "dueDate": today }),
                }),
            };
        }
    }

    let projects = store.projects(false).unwrap_or_default();
    let mut overdue = Vec::new();
    let mut due_today = Vec::new();
    let mut doing = Vec::new();
    let mut first_open: Option<(String, String)> = None;

    for p in &projects {
        for t in store.tasks(p.id.clone()).unwrap_or_default() {
            if t.archived_at.is_some() || t.status == TaskStatus::Done {
                continue;
            }
            if first_open.is_none() {
                first_open = Some((t.id.clone(), t.title.clone()));
            }
            let code = format!("{}-{}", p.key, t.number);
            if t.status == TaskStatus::Doing {
                doing.push(format!("{code} {}", t.title));
            }
            if let Some(ref d) = t.due_date {
                if d.as_str() < today.as_str() {
                    overdue.push(format!("{code} {}", t.title));
                } else if d.as_str() == today.as_str() {
                    due_today.push(format!("{code} {}", t.title));
                }
            }
        }
    }

    if lower.contains("focus") || lower.contains("tập trung") || lower.contains("pomodoro") {
        if let Some((tid, title)) = first_open {
            return PetChatReply {
                reply: if is_vi {
                    format!("Bắt đầu phiên Focus 25 phút với \"{title}\" nhé?")
                } else {
                    format!("Start a 25-minute Focus session on \"{title}\"?")
                },
                source: "local".to_string(),
                action: Some(PetChatAction {
                    kind: "start_focus".to_string(),
                    label: if is_vi { "Bật Focus (25p)".to_string() } else { "Start Focus (25m)".to_string() },
                    payload: json!({ "taskId": tid, "minutes": 25 }),
                }),
            };
        }
    }

    let summary = if is_vi {
        let mut s = format!(
            "Tóm tắt nhanh hôm nay ({today}): {} quá hạn · {} đến hạn hôm nay · {} đang làm.",
            overdue.len(),
            due_today.len(),
            doing.len()
        );
        if let Some(top) = overdue.first().or_else(|| due_today.first()).or_else(|| doing.first()) {
            s.push_str(&format!("\nNên ưu tiên trước: {top}"));
        }
        s.push_str("\n(Mẹo: gõ `/task <tên>` để tạo thẻ nhanh hoặc bật Local AI / BYOK API trong Settings để hỏi đáp sâu hơn.)");
        s
    } else {
        let mut s = format!(
            "Quick briefing ({today}): {} overdue · {} due today · {} in progress.",
            overdue.len(),
            due_today.len(),
            doing.len()
        );
        if let Some(top) = overdue.first().or_else(|| due_today.first()).or_else(|| doing.first()) {
            s.push_str(&format!("\nSuggested priority: {top}"));
        }
        s.push_str("\n(Tip: type `/task <title>` to quick-create, or enable Local AI / BYOK API in Settings for full chat.)");
        s
    };

    PetChatReply {
        reply: summary,
        source: "local".to_string(),
        action: None,
    }
}
