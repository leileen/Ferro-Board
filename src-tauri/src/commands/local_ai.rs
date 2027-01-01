use std::future::Future;
use std::time::Duration;

use chrono::Utc;
use ferro_core::{Priority, ProjectStore, TaskStatus};

fn status_str(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

fn priority_str(priority: Priority) -> &'static str {
    match priority {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}
use serde::Serialize;
use serde_json::{Value, json};
use tauri::State;

use crate::commands::map_err;
use crate::settings::LocalAiSettings;
use crate::state::AppState;

pub trait LocalAiTransport {
    fn get_json(
        &self,
        url: &str,
        timeout_secs: u64,
    ) -> impl Future<Output = Result<Value, String>> + Send;

    fn post_json(
        &self,
        url: &str,
        body: &Value,
        timeout_secs: u64,
    ) -> impl Future<Output = Result<Value, String>> + Send;
}

pub struct ReqwestTransport;

fn friendly_http_error(url: &str, err: reqwest::Error) -> String {
    if err.is_timeout() {
        return format!(
            "Local AI request timed out while connecting to {url}. Check that Ollama or LM Studio has finished loading the model."
        );
    }
    if err.is_connect() {
        return format!(
            "Could not connect to Local AI at {url}. Make sure Ollama (port 11434) or LM Studio (port 1234) is running locally."
        );
    }
    format!("Local AI request failed ({url}): {err}")
}

impl LocalAiTransport for ReqwestTransport {
    async fn get_json(&self, url: &str, timeout_secs: u64) -> Result<Value, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(timeout_secs.clamp(5, 180)))
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

        let response = client
            .get(url)
            .send()
            .await
            .map_err(|e| friendly_http_error(url, e))?;

        let status = response.status();
        let text = response
            .text()
            .await
            .map_err(|e| format!("Failed to read Local AI response: {e}"))?;

        if !status.is_success() {
            return Err(format!(
                "Local AI returned HTTP {} from {url}: {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            ));
        }

        serde_json::from_str(&text)
            .map_err(|e| format!("Local AI returned invalid JSON ({e})."))
    }

    async fn post_json(
        &self,
        url: &str,
        body: &Value,
        timeout_secs: u64,
    ) -> Result<Value, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(timeout_secs.clamp(5, 180)))
            .build()
            .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

        let response = client
            .post(url)
            .json(body)
            .send()
            .await
            .map_err(|e| friendly_http_error(url, e))?;

        let status = response.status();
        let text = response
            .text()
            .await
            .map_err(|e| format!("Failed to read Local AI response: {e}"))?;

        if !status.is_success() {
            return Err(format!(
                "Local AI returned HTTP {} from {url}: {}",
                status.as_u16(),
                text.chars().take(200).collect::<String>()
            ));
        }

        serde_json::from_str(&text)
            .map_err(|e| format!("Local AI returned invalid JSON ({e})."))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAiConnectionResult {
    pub ok: bool,
    pub provider: String,
    pub base_url: String,
    pub models: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiBreakdownResult {
    pub task_id: String,
    pub subtasks: Vec<String>,
    pub raw_response: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSummaryResult {
    pub title: String,
    pub markdown: String,
    pub task_count: usize,
    pub model: String,
}

fn normalized_base_url(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        "http://127.0.0.1:11434".to_string()
    } else {
        trimmed.to_string()
    }
}

fn is_openai_compatible(config: &LocalAiSettings) -> bool {
    config.provider.eq_ignore_ascii_case("lmstudio")
        || config.provider.eq_ignore_ascii_case("openai")
        || config.base_url.contains("/v1")
}

pub async fn test_connection_with<T: LocalAiTransport>(
    config: &LocalAiSettings,
    transport: &T,
) -> Result<LocalAiConnectionResult, String> {
    let base = normalized_base_url(&config.base_url);
    let timeout = config.timeout_secs.clamp(5, 180);

    if is_openai_compatible(config) {
        let base_no_v1 = base.trim_end_matches("/v1");
        let url = format!("{base_no_v1}/v1/models");
        let data = transport.get_json(&url, timeout).await?;
        let models = data
            .get("data")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.get("id").and_then(Value::as_str).map(ToOwned::to_owned))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(LocalAiConnectionResult {
            ok: true,
            provider: config.provider.clone(),
            base_url: base,
            message: format!("Connected ({} model(s) detected).", models.len()),
            models,
        })
    } else {
        let url = format!("{base}/api/tags");
        let data = transport.get_json(&url, timeout).await?;
        let models = data
            .get("models")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.get("name").and_then(Value::as_str).map(ToOwned::to_owned))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(LocalAiConnectionResult {
            ok: true,
            provider: config.provider.clone(),
            base_url: base,
            message: format!("Connected ({} model(s) detected).", models.len()),
            models,
        })
    }
}

pub async fn chat_with<T: LocalAiTransport>(
    config: &LocalAiSettings,
    system_prompt: &str,
    user_prompt: &str,
    transport: &T,
) -> Result<String, String> {
    let base = normalized_base_url(&config.base_url);
    let model = config.model.trim();
    if model.is_empty() {
        return Err("No Local AI model configured. Enter a model name in Settings → Local AI.".to_string());
    }
    let timeout = config.timeout_secs.clamp(5, 180);

    if is_openai_compatible(config) {
        let base_no_v1 = base.trim_end_matches("/v1");
        let url = format!("{base_no_v1}/v1/chat/completions");
        let payload = json!({
            "model": model,
            "temperature": 0.3,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        });
        let resp = transport.post_json(&url, &payload, timeout).await?;
        resp.get("choices")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|choice| choice.get("message"))
            .and_then(|msg| msg.get("content"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
            .ok_or_else(|| "Local AI returned an unexpected OpenAI-compatible response shape.".to_string())
    } else {
        let url = format!("{base}/api/chat");
        let payload = json!({
            "model": model,
            "stream": false,
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_prompt }
            ]
        });
        let resp = transport.post_json(&url, &payload, timeout).await?;
        resp.get("message")
            .and_then(|msg| msg.get("content"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
            .ok_or_else(|| "Local AI returned an unexpected Ollama response shape.".to_string())
    }
}

fn strip_code_fences(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(after_open) = trimmed.strip_prefix("```") {
        let after_lang = after_open
            .find('\n')
            .map(|idx| &after_open[idx + 1..])
            .unwrap_or(after_open);
        if let Some(end_idx) = after_lang.rfind("```") {
            return after_lang[..end_idx].trim();
        }
    }
    trimmed
}

fn clean_subtask_line(line: &str) -> String {
    let mut s = line.trim();
    // Strip markdown bullet prefixes
    for prefix in ["- [ ] ", "- [x] ", "- [X] ", "- ", "* ", "• "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            s = rest.trim();
            break;
        }
    }
    // Strip numbered prefixes like "1. " or "2) "
    if let Some(pos) = s.find(['.', ')'])
        && pos > 0
        && pos <= 3
        && s[..pos].chars().all(|c| c.is_ascii_digit())
    {
        s = s[pos + 1..].trim();
    }
    s.trim_matches('"').trim_matches('\'').trim().to_string()
}

pub fn parse_subtasks_from_content(content: &str) -> Vec<String> {
    let candidate = strip_code_fences(content);
    let mut items: Vec<String> = Vec::new();

    if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(candidate) {
        for v in arr {
            if let Some(s) = v.as_str() {
                items.push(s.trim().to_string());
            } else if let Some(s) = v.get("title").and_then(Value::as_str) {
                items.push(s.trim().to_string());
            }
        }
    } else if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(candidate)
        && let Some(Value::Array(arr)) = map.get("subtasks").or_else(|| map.get("items"))
    {
        for v in arr {
            if let Some(s) = v.as_str() {
                items.push(s.trim().to_string());
            } else if let Some(s) = v.get("title").and_then(Value::as_str) {
                items.push(s.trim().to_string());
            }
        }
    } else if let (Some(start), Some(end)) = (candidate.find('['), candidate.rfind(']'))
        && end > start
        && let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&candidate[start..=end])
    {
        for v in arr {
            if let Some(s) = v.as_str() {
                items.push(s.trim().to_string());
            }
        }
    }

    // Fallback: parse markdown bullet or numbered lines
    if items.is_empty() {
        for line in candidate.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty()
                || trimmed.starts_with('#')
                || trimmed.starts_with('{')
                || trimmed.starts_with('}')
            {
                continue;
            }
            let cleaned = clean_subtask_line(trimmed);
            if cleaned.len() >= 3 {
                items.push(cleaned);
            }
        }
    }

    let mut deduped = Vec::new();
    for item in items {
        if item.is_empty() {
            continue;
        }
        if !deduped
            .iter()
            .any(|existing: &String| existing.eq_ignore_ascii_case(&item))
        {
            deduped.push(item);
        }
        if deduped.len() >= 7 {
            break;
        }
    }
    deduped
}

pub fn build_weekly_summary_context(
    store: &ProjectStore,
    project_id: Option<&str>,
    cycle_id: Option<&str>,
) -> Result<(String, usize, String), String> {
    let projects = store.projects(true).map_err(map_err)?;
    let now_ms = Utc::now().timestamp_millis();
    let seven_days_ms = 7 * 24 * 60 * 60 * 1000_i64;
    let cutoff = now_ms - seven_days_ms;

    let selected_projects: Vec<_> = projects
        .into_iter()
        .filter(|p| project_id.is_none_or(|pid| p.id == pid))
        .collect();

    let mut lines = Vec::new();
    let mut task_count = 0usize;
    let title = if let Some(cid) = cycle_id {
        let mut cycle_name = cid.to_string();
        for p in &selected_projects {
            if let Ok(cycles) = store.cycles(p.id.clone())
                && let Some(found) = cycles.into_iter().find(|c| c.id == cid)
            {
                cycle_name = format!("{} — {}", p.name, found.name);
                break;
            }
        }
        cycle_name
    } else if selected_projects.len() == 1 {
        format!("{} — Weekly Summary", selected_projects[0].name)
    } else {
        "Workspace — Weekly Summary".to_string()
    };

    for project in &selected_projects {
        let tasks = store.tasks(project.id.clone()).map_err(map_err)?;
        for task in tasks {
            if task.archived_at.is_some() {
                continue;
            }
            let include = if let Some(cid) = cycle_id {
                task.cycle_id.as_deref() == Some(cid)
            } else {
                task.status == TaskStatus::Done
                    && task.completed_at.is_some_and(|done_at| done_at >= cutoff)
            };
            if include {
                task_count += 1;
                lines.push(format!(
                    "- {}-{} [{}] ({}): {}",
                    project.key,
                    task.number,
                    status_str(task.status),
                    priority_str(task.priority),
                    task.title
                ));
            }
        }
    }

    Ok((title, task_count, lines.join("\n")))
}

fn resolve_effective_config(
    state: &State<'_, AppState>,
    override_cfg: Option<LocalAiSettings>,
) -> LocalAiSettings {
    override_cfg.unwrap_or_else(|| {
        state
            .settings
            .read()
            .map(|g| g.local_ai.clone())
            .unwrap_or_default()
    })
}

#[tauri::command]
pub async fn test_local_ai_connection(
    config: LocalAiSettings,
) -> Result<LocalAiConnectionResult, String> {
    let transport = ReqwestTransport;
    test_connection_with(&config, &transport).await
}

#[tauri::command]
pub async fn ai_breakdown_task(
    state: State<'_, AppState>,
    task_id: String,
    config: Option<LocalAiSettings>,
) -> Result<AiBreakdownResult, String> {
    let cfg = resolve_effective_config(&state, config);
    if !cfg.enabled {
        return Err(
            "Local AI Helper is currently disabled. Enable it in Settings → Local AI to break down tasks."
                .to_string(),
        );
    }
    let task = state
        .store()
        .task(task_id.clone())
        .map_err(map_err)?
        .ok_or_else(|| "Task not found.".to_string())?;

    let system_prompt = "You are a concise project planning assistant. Break the given task into 3 to 7 short actionable subtasks. Reply ONLY with a valid JSON array of strings, for example: [\"Subtask 1\", \"Subtask 2\"].";
    let user_prompt = format!(
        "Task title: {}\n\nDescription:\n{}",
        task.title,
        if task.notes.trim().is_empty() {
            "(no description)"
        } else {
            task.notes.trim()
        }
    );

    let transport = ReqwestTransport;
    let raw_response = chat_with(&cfg, system_prompt, &user_prompt, &transport).await?;
    let subtasks = parse_subtasks_from_content(&raw_response);
    if subtasks.is_empty() {
        return Err("Local AI responded, but no actionable subtasks could be parsed.".to_string());
    }

    Ok(AiBreakdownResult {
        task_id,
        subtasks,
        raw_response,
    })
}

#[tauri::command]
pub async fn ai_weekly_summary(
    state: State<'_, AppState>,
    project_id: Option<String>,
    cycle_id: Option<String>,
    config: Option<LocalAiSettings>,
) -> Result<AiSummaryResult, String> {
    let cfg = resolve_effective_config(&state, config);
    if !cfg.enabled {
        return Err(
            "Local AI Helper is currently disabled. Enable it in Settings → Local AI to generate reports."
                .to_string(),
        );
    }
    let (title, task_count, context) = build_weekly_summary_context(
        &state.store(),
        project_id.as_deref(),
        cycle_id.as_deref(),
    )?;

    if task_count == 0 {
        return Ok(AiSummaryResult {
            title,
            markdown: "No completed tasks found in the selected period yet. Complete a few tasks and try again."
                .to_string(),
            task_count: 0,
            model: cfg.model,
        });
    }

    let system_prompt = "You are a sharp engineering & product manager. Write a concise Markdown progress report with sections: Highlights, Completed Work, and Next Focus. Keep bullet points crisp and grounded strictly in the provided tasks.";
    let user_prompt = format!("Report scope: {title}\nTasks ({task_count}):\n{context}");

    let transport = ReqwestTransport;
    let markdown = chat_with(&cfg, system_prompt, &user_prompt, &transport).await?;

    Ok(AiSummaryResult {
        title,
        markdown,
        task_count,
        model: cfg.model,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct MockTransport {
        get_result: Mutex<Option<Result<Value, String>>>,
        post_result: Mutex<Option<Result<Value, String>>>,
    }

    impl MockTransport {
        fn with_get(result: Result<Value, String>) -> Self {
            Self {
                get_result: Mutex::new(Some(result)),
                post_result: Mutex::new(None),
            }
        }

        fn with_post(result: Result<Value, String>) -> Self {
            Self {
                get_result: Mutex::new(None),
                post_result: Mutex::new(Some(result)),
            }
        }
    }

    impl LocalAiTransport for MockTransport {
        async fn get_json(&self, _url: &str, _timeout_secs: u64) -> Result<Value, String> {
            self.get_result
                .lock()
                .unwrap()
                .take()
                .unwrap_or_else(|| Err("No mock GET response".to_string()))
        }

        async fn post_json(
            &self,
            _url: &str,
            _body: &Value,
            _timeout_secs: u64,
        ) -> Result<Value, String> {
            self.post_result
                .lock()
                .unwrap()
                .take()
                .unwrap_or_else(|| Err("No mock POST response".to_string()))
        }
    }

    #[test]
    fn parses_json_fenced_and_markdown_subtask_responses() {
        let json_resp = r#"["Write API spec", "Implement handler", "Add unit tests"]"#;
        assert_eq!(parse_subtasks_from_content(json_resp).len(), 3);

        let fenced = "```json\n{\"subtasks\": [\"Draft schema\", \"Build UI\"]}\n```";
        assert_eq!(
            parse_subtasks_from_content(fenced),
            vec!["Draft schema", "Build UI"]
        );

        let md = "- Define DTO structs\n* Hook Tauri commands\n3. Verify dark mode\n3. Verify dark mode";
        assert_eq!(
            parse_subtasks_from_content(md),
            vec![
                "Define DTO structs",
                "Hook Tauri commands",
                "Verify dark mode"
            ]
        );
    }

    #[test]
    fn mock_transport_handles_ollama_and_lmstudio_protocols() {
        tauri::async_runtime::block_on(async {
            let ollama_cfg = LocalAiSettings {
                enabled: true,
                provider: "ollama".into(),
                base_url: "http://127.0.0.1:11434".into(),
                model: "llama3.2".into(),
                timeout_secs: 15,
            };

            let tags_mock = MockTransport::with_get(Ok(json!({
                "models": [{ "name": "llama3.2:latest" }, { "name": "qwen2.5:7b" }]
            })));
            let conn = test_connection_with(&ollama_cfg, &tags_mock).await.unwrap();
            assert!(conn.ok);
            assert_eq!(conn.models, vec!["llama3.2:latest", "qwen2.5:7b"]);

            let chat_mock = MockTransport::with_post(Ok(json!({
                "message": { "content": "[\"Step 1\", \"Step 2\", \"Step 3\"]" }
            })));
            let content = chat_with(&ollama_cfg, "sys", "usr", &chat_mock).await.unwrap();
            assert_eq!(parse_subtasks_from_content(&content).len(), 3);

            let lm_cfg = LocalAiSettings {
                enabled: true,
                provider: "lmstudio".into(),
                base_url: "http://127.0.0.1:1234".into(),
                model: "mistral-7b".into(),
                timeout_secs: 15,
            };
            let lm_models = MockTransport::with_get(Ok(json!({
                "data": [{ "id": "mistral-7b" }]
            })));
            let lm_conn = test_connection_with(&lm_cfg, &lm_models).await.unwrap();
            assert_eq!(lm_conn.models, vec!["mistral-7b"]);

            let lm_chat = MockTransport::with_post(Ok(json!({
                "choices": [{ "message": { "content": "## Highlights\n- Shipped v0.1.4" } }]
            })));
            let summary = chat_with(&lm_cfg, "sys", "usr", &lm_chat).await.unwrap();
            assert!(summary.contains("Shipped v0.1.4"));

            // Malformed response payload yields friendly error
            let bad_mock = MockTransport::with_post(Ok(json!({ "unexpected": 123 })));
            assert!(chat_with(&ollama_cfg, "sys", "usr", &bad_mock).await.is_err());

            // Offline error bubbles cleanly
            let err_mock =
                MockTransport::with_get(Err("Could not connect to Local AI".to_string()));
            assert!(test_connection_with(&ollama_cfg, &err_mock).await.is_err());
        });
    }
}
