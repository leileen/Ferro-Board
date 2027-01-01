use std::collections::HashMap;
use std::fs;
use std::path::Path;

use ferro_core::{ProjectStore, TaskStatus};

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn format_hours(seconds: i64) -> String {
    let hrs = seconds as f64 / 3600.0;
    format!("{hrs:.1}h")
}

pub fn build_project_report_markdown(
    store: &ProjectStore,
    project_id: &str,
) -> Result<String, String> {
    let project = store
        .projects(true)
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| "Project not found.".to_string())?;
    let lanes = store.lanes(project.id.clone()).map_err(|e| e.to_string())?;
    let tasks = store.tasks(project.id.clone()).map_err(|e| e.to_string())?;
    let labels: HashMap<String, String> = store
        .labels(project.id.clone())
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|l| (l.id, l.name))
        .collect();

    let total_tasks = tasks.len();
    let done_tasks = tasks.iter().filter(|t| t.status == TaskStatus::Done).count();
    let completion_pct = if total_tasks > 0 {
        (done_tasks * 100) / total_tasks
    } else {
        0
    };

    let mut total_seconds = 0i64;
    if let Ok(entries) = store.all_time_entries() {
        let task_ids: std::collections::HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
        for e in entries {
            if task_ids.contains(e.task_id.as_str()) {
                total_seconds += e.seconds.max(0);
            }
        }
    }

    let mut md = String::new();
    md.push_str(&format!("# {} ({})\n\n", project.name, project.key));
    md.push_str("| Metric | Value |\n| --- | --- |\n");
    md.push_str(&format!("| Total Tasks | {total_tasks} |\n"));
    md.push_str(&format!("| Completed | {done_tasks} ({completion_pct}%) |\n"));
    md.push_str(&format!("| Total Focus Time | {} |\n\n", format_hours(total_seconds)));

    for lane in &lanes {
        let lane_tasks: Vec<_> = tasks.iter().filter(|t| t.lane_id == lane.id).collect();
        md.push_str(&format!("## {} ({})\n\n", lane.name, lane_tasks.len()));
        if lane_tasks.is_empty() {
            md.push_str("_No tasks_\n\n");
            continue;
        }
        md.push_str("| Key | Title | Priority | Due | Labels |\n| --- | --- | --- | --- | --- |\n");
        for task in lane_tasks {
            let lbls: Vec<&str> = task
                .label_ids
                .iter()
                .filter_map(|id| labels.get(id).map(String::as_str))
                .collect();
            let due = task.due_date.as_deref().unwrap_or("—");
            let lbl_text = if lbls.is_empty() {
                "—".to_string()
            } else {
                lbls.join(", ")
            };
            md.push_str(&format!(
                "| {}-{} | {} | {:?} | {} | {} |\n",
                project.key,
                task.number,
                task.title.replace('|', "\\|"),
                task.priority,
                due,
                lbl_text
            ));
        }
        md.push('\n');
    }

    Ok(md)
}

pub fn build_project_report_html(
    store: &ProjectStore,
    project_id: &str,
) -> Result<String, String> {
    let project = store
        .projects(true)
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| "Project not found.".to_string())?;
    let lanes = store.lanes(project.id.clone()).map_err(|e| e.to_string())?;
    let tasks = store.tasks(project.id.clone()).map_err(|e| e.to_string())?;
    let labels: HashMap<String, String> = store
        .labels(project.id.clone())
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|l| (l.id, l.name))
        .collect();

    let total_tasks = tasks.len();
    let done_tasks = tasks.iter().filter(|t| t.status == TaskStatus::Done).count();
    let pct = if total_tasks > 0 { (done_tasks * 100) / total_tasks } else { 0 };
    let mut total_seconds = 0i64;
    if let Ok(entries) = store.all_time_entries() {
        let task_ids: std::collections::HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
        for e in entries {
            if task_ids.contains(e.task_id.as_str()) {
                total_seconds += e.seconds.max(0);
            }
        }
    }

    let mut body = String::new();
    body.push_str(&format!(
        "<header><h1>{} <span class=\"key\">{}</span></h1><div class=\"stats\"><div><strong>{}</strong><span>Total Tasks</span></div><div><strong>{} ({}%)</strong><span>Completed</span></div><div><strong>{}</strong><span>Focus Time</span></div></div></header>",
        escape_html(&project.name),
        escape_html(&project.key),
        total_tasks,
        done_tasks,
        pct,
        format_hours(total_seconds)
    ));

    for lane in &lanes {
        let lane_tasks: Vec<_> = tasks.iter().filter(|t| t.lane_id == lane.id).collect();
        body.push_str(&format!(
            "<section><h2>{} <span class=\"count\">{}</span></h2>",
            escape_html(&lane.name),
            lane_tasks.len()
        ));
        if lane_tasks.is_empty() {
            body.push_str("<p class=\"empty\">No tasks</p></section>");
            continue;
        }
        body.push_str("<table><thead><tr><th>Key</th><th>Title</th><th>Priority</th><th>Due</th><th>Labels</th></tr></thead><tbody>");
        for task in lane_tasks {
            let lbls: Vec<String> = task
                .label_ids
                .iter()
                .filter_map(|id| labels.get(id).map(|n| escape_html(n)))
                .collect();
            let due = task.due_date.as_deref().unwrap_or("—");
            body.push_str(&format!(
                "<tr><td class=\"mono\">{}-{}</td><td>{}</td><td>{:?}</td><td class=\"mono\">{}</td><td>{}</td></tr>",
                escape_html(&project.key),
                task.number,
                escape_html(&task.title),
                task.priority,
                escape_html(due),
                if lbls.is_empty() { "—".to_string() } else { lbls.join(", ") }
            ));
        }
        body.push_str("</tbody></table></section>");
    }

    Ok(format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"/><title>{} Report</title><style>
        body{{font-family:-apple-system,Segoe UI,Inter,sans-serif;max-width:960px;margin:32px auto;padding:0 24px;color:#111827;background:#fff;line-height:1.45}}
        header{{border-bottom:2px solid #e5e7eb;padding-bottom:18px;margin-bottom:24px}}
        h1{{margin:0 0 12px;font-size:26px}}.key{{font-size:14px;color:#6b7280;font-weight:500}}
        .stats{{display:flex;gap:24px}}.stats div{{display:flex;flex-direction:column}}.stats strong{{font-size:20px}}.stats span{{font-size:12px;color:#6b7280}}
        section{{margin-bottom:24px}}h2{{font-size:16px;margin:0 0 8px}}.count{{font-size:12px;color:#6b7280;font-weight:500}}
        table{{width:100%;border-collapse:collapse;font-size:13px}}th,td{{text-align:left;padding:8px 10px;border-bottom:1px solid #e5e7eb}}
        th{{background:#f9fafb;font-weight:600;color:#374151}}.mono{{font-variant-numeric:tabular-nums;font-family:ui-monospace,Consolas,monospace;font-size:12px}}
        .empty{{color:#9ca3af;font-style:italic;font-size:13px}}
        @media print{{body{{margin:0;padding:12px}}}}
        </style></head><body>{body}</body></html>",
        escape_html(&project.name)
    ))
}

pub fn export_project_report_to_file(
    store: &ProjectStore,
    project_id: &str,
    format: &str,
    destination: &str,
) -> Result<String, String> {
    let content = if format.eq_ignore_ascii_case("html") {
        build_project_report_html(store, project_id)?
    } else {
        build_project_report_markdown(store, project_id)?
    };
    fs::write(Path::new(destination), content.as_bytes())
        .map_err(|e| format!("Failed to write report file: {e}"))?;
    Ok(destination.to_string())
}
