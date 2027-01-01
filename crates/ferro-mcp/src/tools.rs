use serde_json::{Value, json};

/// Returns all 13 flat MCP tool schemas compatible with Gemini (Antigravity),
/// Claude (Claude Code), and GPT (Codex). Strictly NO `oneOf`/`anyOf`/`allOf`/`$ref`.
pub fn list_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "ferro_pet_say",
            "description": "Display a short message bubble on the Ferro Companion Pet with optional mood and task chips.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "message": { "type": "string", "description": "Message text to show on the Pet." },
                    "mood": { "type": "string", "description": "Mood hint: normal, happy, focus, celebrating, alert, thinking." },
                    "task_codes": { "type": "array", "items": { "type": "string" }, "description": "Optional task codes like FB-42." },
                    "vault_id": { "type": "string", "description": "Optional target vault id. Defaults to active vault." }
                },
                "required": ["message"]
            }
        }),
        json!({
            "name": "ferro_pet_ask",
            "description": "Ask the user a question via the Ferro Companion Pet bubble with optional quick-choice buttons and wait for reply.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "question": { "type": "string", "description": "Question to ask the user." },
                    "choices": { "type": "array", "items": { "type": "string" }, "description": "Optional quick-reply button labels." },
                    "timeout_secs": { "type": "integer", "description": "Timeout in seconds (default 120, range 5-600)." },
                    "agent_name": { "type": "string", "description": "Caller agent display name." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["question"]
            }
        }),
        json!({
            "name": "ferro_pet_status",
            "description": "Update the Ferro Companion Pet status indicator and progress percentage.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "status": { "type": "string", "description": "Status: idle, working, thinking, waiting_user, review_ready, error." },
                    "label": { "type": "string", "description": "Short status label." },
                    "progress_pct": { "type": "integer", "description": "Progress percentage 0-100." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["status"]
            }
        }),
        json!({
            "name": "ferro_workspace_briefing",
            "description": "Get a compact briefing of the active Ferro Board vault: projects, overdue/due tasks, focus items, and optional docs summary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string", "description": "Optional project id filter." },
                    "include_docs": { "type": "boolean", "description": "Include indexed markdown docs summary." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                }
            }
        }),
        json!({
            "name": "ferro_task_list",
            "description": "List tasks in the active Ferro Board vault with optional project, status, and search filters.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string", "description": "Optional project id filter." },
                    "status": { "type": "string", "description": "Optional status filter: backlog, todo, doing, done." },
                    "query": { "type": "string", "description": "Optional case-insensitive title/notes substring filter." },
                    "limit": { "type": "integer", "description": "Max tasks to return (default 50, max 200)." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                }
            }
        }),
        json!({
            "name": "ferro_task_get",
            "description": "Fetch full details of a single task by task_id or task_code (e.g. FB-42).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task_id": { "type": "string", "description": "Task UUID." },
                    "task_code": { "type": "string", "description": "Task code like FB-42." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                }
            }
        }),
        json!({
            "name": "ferro_task_upsert",
            "description": "Create a new task (omit task_id) or update an existing task (provide task_id).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task_id": { "type": "string", "description": "Existing task id to update." },
                    "project_id": { "type": "string", "description": "Project id for new task." },
                    "title": { "type": "string", "description": "Task title." },
                    "notes": { "type": "string", "description": "Markdown notes/description." },
                    "status": { "type": "string", "description": "Status: backlog, todo, doing, done." },
                    "priority": { "type": "string", "description": "Priority: none, low, medium, high, urgent." },
                    "due_date": { "type": "string", "description": "Due date YYYY-MM-DD." },
                    "parent_id": { "type": "string", "description": "Optional parent task id for subtasks." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                }
            }
        }),
        json!({
            "name": "ferro_focus_control",
            "description": "Control the Pomodoro / Focus timer in Ferro Board.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "description": "Action: start, pause, resume, stop." },
                    "task_id": { "type": "string", "description": "Optional task id to focus on." },
                    "minutes": { "type": "integer", "description": "Optional duration in minutes." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["action"]
            }
        }),
        json!({
            "name": "ferro_docs_read",
            "description": "Read a markdown document or indexed docs overview from Local Markdown Docs Hub.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_id": { "type": "string", "description": "Optional project id." },
                    "rel_path": { "type": "string", "description": "Relative .md file path inside project docs root." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                }
            }
        }),
        json!({
            "name": "ferro_agent_claim_task",
            "description": "Claim a task and open a tracked Mission Control agent run.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "agent_name": { "type": "string", "description": "Agent name (e.g. antigravity, claude-code, codex)." },
                    "task_id": { "type": "string", "description": "Optional task id." },
                    "task_code": { "type": "string", "description": "Optional task code like FB-42." },
                    "branch_name": { "type": "string", "description": "Optional git branch name." },
                    "repo_path": { "type": "string", "description": "Optional local git repository path." },
                    "summary": { "type": "string", "description": "Initial plan summary." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["agent_name"]
            }
        }),
        json!({
            "name": "ferro_agent_report_step",
            "description": "Append a progress step to an active Mission Control agent run.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run_id": { "type": "string", "description": "Agent run id returned by ferro_agent_claim_task." },
                    "title": { "type": "string", "description": "Step title." },
                    "detail": { "type": "string", "description": "Optional step log details." },
                    "status": { "type": "string", "description": "Step status: running, done, waiting_user, error." },
                    "progress_pct": { "type": "integer", "description": "Overall progress 0-100." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["run_id", "title"]
            }
        }),
        json!({
            "name": "ferro_agent_submit_review",
            "description": "Submit completed agent work and optional diff snapshot for Human-in-the-Loop review in Mission Control.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run_id": { "type": "string", "description": "Agent run id." },
                    "summary": { "type": "string", "description": "Summary of changes ready for review." },
                    "diff_snapshot": { "type": "string", "description": "Optional unified git diff text." },
                    "branch_name": { "type": "string", "description": "Optional branch name." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["run_id", "summary"]
            }
        }),
        json!({
            "name": "ferro_agent_get_feedback",
            "description": "Fetch review status and human feedback for a Mission Control agent run.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run_id": { "type": "string", "description": "Agent run id." },
                    "vault_id": { "type": "string", "description": "Optional target vault id." }
                },
                "required": ["run_id"]
            }
        }),
    ]
}
