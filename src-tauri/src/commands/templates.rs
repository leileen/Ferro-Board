use std::fs;
use std::path::Path;

use ferro_core::{Priority, ProjectStore, TaskItem};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::commands::map_err;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TaskTemplate {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description_markdown: String,
    #[serde(default = "default_priority")]
    pub default_priority: Priority,
    #[serde(default)]
    pub default_labels: Vec<String>,
    #[serde(default)]
    pub default_subtasks: Vec<String>,
    #[serde(default)]
    pub built_in: bool,
}

fn default_priority() -> Priority {
    Priority::NoPriority
}

pub fn default_templates(locale: &str) -> Vec<TaskTemplate> {
    if locale == "vi" {
        vec![
            TaskTemplate {
                id: "tpl-bug-report".to_string(),
                name: "Báo cáo lỗi (Bug Report)".to_string(),
                description_markdown: "## Mô tả lỗi\n- Hiện tượng:\n- Hành vi mong đợi:\n\n## Các bước tái hiện\n1. \n2. \n3. \n\n## Môi trường\n- Phiên bản app:\n- Hệ điều hành:\n".to_string(),
                default_priority: Priority::High,
                default_labels: vec!["bug".to_string()],
                default_subtasks: vec![
                    "Tái hiện lỗi trên môi trường local".to_string(),
                    "Xác định nguyên nhân gốc".to_string(),
                    "Sửa lỗi & viết test hồi quy".to_string(),
                ],
                built_in: true,
            },
            TaskTemplate {
                id: "tpl-feature-spec".to_string(),
                name: "Đặc tả tính năng (Feature Spec)".to_string(),
                description_markdown: "## Mục tiêu\nGiải quyết vấn đề gì cho người dùng?\n\n## Phạm vi\n- Trong phạm vi:\n- Ngoài phạm vi:\n\n## Tiêu chí chấp nhận\n- [ ] \n- [ ] \n".to_string(),
                default_priority: Priority::Medium,
                default_labels: vec!["feature".to_string()],
                default_subtasks: vec![
                    "Thiết kế kiến trúc / UI".to_string(),
                    "Triển khai logic chính".to_string(),
                    "Viết kiểm thử & tài liệu".to_string(),
                ],
                built_in: true,
            },
            TaskTemplate {
                id: "tpl-release-checklist".to_string(),
                name: "Danh sách phát hành (Release Checklist)".to_string(),
                description_markdown: "## Mục tiêu phiên bản\n- Phiên bản:\n- Điểm nổi bật:\n\n## Kiểm tra trước khi phát hành\n- [ ] Chạy toàn bộ unit tests xanh\n- [ ] Build release thành công\n- [ ] Cập nhật CHANGELOG & README\n".to_string(),
                default_priority: Priority::High,
                default_labels: vec!["release".to_string()],
                default_subtasks: vec![
                    "Đồng bộ số phiên bản".to_string(),
                    "Chạy Stress Test & kiểm thử E2E".to_string(),
                    "Đóng gói bộ cài & chữ ký".to_string(),
                ],
                built_in: true,
            },
        ]
    } else {
        vec![
            TaskTemplate {
                id: "tpl-bug-report".to_string(),
                name: "Bug Report".to_string(),
                description_markdown: "## Summary\n- Observed:\n- Expected:\n\n## Steps to Reproduce\n1. \n2. \n3. \n\n## Environment\n- App version:\n- OS:\n".to_string(),
                default_priority: Priority::High,
                default_labels: vec!["bug".to_string()],
                default_subtasks: vec![
                    "Reproduce issue locally".to_string(),
                    "Identify root cause".to_string(),
                    "Fix bug & add regression test".to_string(),
                ],
                built_in: true,
            },
            TaskTemplate {
                id: "tpl-feature-spec".to_string(),
                name: "Feature Spec".to_string(),
                description_markdown: "## Goal\nWhat problem does this solve for users?\n\n## Scope\n- In scope:\n- Out of scope:\n\n## Acceptance Criteria\n- [ ] \n- [ ] \n".to_string(),
                default_priority: Priority::Medium,
                default_labels: vec!["feature".to_string()],
                default_subtasks: vec![
                    "Design architecture & UI".to_string(),
                    "Implement core functionality".to_string(),
                    "Write tests & update docs".to_string(),
                ],
                built_in: true,
            },
            TaskTemplate {
                id: "tpl-release-checklist".to_string(),
                name: "Release Checklist".to_string(),
                description_markdown: "## Release Goal\n- Version:\n- Highlights:\n\n## Pre-Release Verification\n- [ ] All unit tests passing\n- [ ] Release build succeeds\n- [ ] Update CHANGELOG & README\n".to_string(),
                default_priority: Priority::High,
                default_labels: vec!["release".to_string()],
                default_subtasks: vec![
                    "Sync version numbers".to_string(),
                    "Run stress test & E2E audit".to_string(),
                    "Build installer & signatures".to_string(),
                ],
                built_in: true,
            },
        ]
    }
}

pub fn load_templates(path: &Path, locale: &str) -> Result<Vec<TaskTemplate>, String> {
    if !path.exists() {
        let seeded = default_templates(locale);
        save_templates_list(path, &seeded)?;
        return Ok(seeded);
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read templates file {}: {e}", path.display()))?;
    let clean = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<Vec<TaskTemplate>>(clean)
        .map_err(|e| format!("Failed to parse templates file {}: {e}", path.display()))
}

pub fn save_templates_list(path: &Path, list: &[TaskTemplate]) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create templates directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(list)
        .map_err(|e| format!("Failed to serialize templates: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary templates file: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|_| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit templates file {}: {err}", path.display())
        })?;
    }
    Ok(())
}

pub fn create_task_from_template_in_store(
    store: &ProjectStore,
    templates_path: &Path,
    locale: &str,
    lane_id: &str,
    title: &str,
    template_id: &str,
    due_date: Option<String>,
    priority_override: Option<Priority>,
) -> Result<TaskItem, String> {
    let templates = load_templates(templates_path, locale)?;
    let template = templates
        .into_iter()
        .find(|t| t.id == template_id)
        .ok_or_else(|| format!("Template '{template_id}' not found."))?;

    let mut created = store
        .create_task(lane_id.to_string(), title.trim().to_string(), false)
        .map_err(map_err)?;

    created.notes = template.description_markdown;
    created.priority = priority_override.unwrap_or(template.default_priority);
    if let Some(due) = due_date.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        created.due_date = Some(due);
    }
    created = store.update_task(created).map_err(map_err)?;

    // Match template label names case-insensitively to labels in this project
    if !template.default_labels.is_empty()
        && let Ok(project_labels) = store.labels(created.project_id.clone())
    {
        let matched_ids: Vec<String> = project_labels
            .into_iter()
            .filter(|lbl| {
                template
                    .default_labels
                    .iter()
                    .any(|wanted| wanted.trim().eq_ignore_ascii_case(&lbl.name))
            })
            .map(|lbl| lbl.id)
            .collect();
        if !matched_ids.is_empty() {
            created = store
                .set_task_labels(created.id.clone(), matched_ids)
                .map_err(map_err)?;
        }
    }

    for sub in template.default_subtasks {
        let sub_title = sub.trim();
        if !sub_title.is_empty() {
            let _ = store.create_task_with_parent(
                created.lane_id.clone(),
                sub_title.to_string(),
                false,
                Some(created.id.clone()),
            );
        }
    }

    Ok(created)
}

#[tauri::command]
pub fn list_task_templates(state: State<'_, AppState>) -> Result<Vec<TaskTemplate>, String> {
    let locale = state
        .settings
        .read()
        .map(|g| g.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    load_templates(&state.templates_path(), &locale)
}

#[tauri::command]
pub fn save_task_template(
    state: State<'_, AppState>,
    mut template: TaskTemplate,
) -> Result<Vec<TaskTemplate>, String> {
    let locale = state
        .settings
        .read()
        .map(|g| g.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    let name = template.name.trim().to_string();
    if name.is_empty() {
        return Err("Template name cannot be empty.".to_string());
    }
    template.name = name;
    template.default_labels = template
        .default_labels
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    template.default_subtasks = template
        .default_subtasks
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if template.id.trim().is_empty() {
        template.id = format!("tpl-{}", Uuid::new_v4().simple());
        template.built_in = false;
    }

    let path = state.templates_path();
    let mut list = load_templates(&path, &locale)?;
    if let Some(pos) = list.iter().position(|item| item.id == template.id) {
        list[pos] = template;
    } else {
        list.push(template);
    }
    save_templates_list(&path, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn delete_task_template(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<TaskTemplate>, String> {
    let locale = state
        .settings
        .read()
        .map(|g| g.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    let path = state.templates_path();
    let mut list = load_templates(&path, &locale)?;
    list.retain(|item| item.id != id);
    save_templates_list(&path, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn create_task_from_template(
    state: State<'_, AppState>,
    lane_id: String,
    title: String,
    template_id: String,
    due_date: Option<String>,
    priority_override: Option<Priority>,
) -> Result<TaskItem, String> {
    let locale = state
        .settings
        .read()
        .map(|g| g.locale.clone())
        .unwrap_or_else(|_| "en".to_string());
    create_task_from_template_in_store(
        &state.store(),
        &state.templates_path(),
        &locale,
        &lane_id,
        &title,
        &template_id,
        due_date,
        priority_override,
    )
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplateLane {
    pub name: String,
    pub status: ferro_core::TaskStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplateLabel {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplate {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub lanes: Vec<ProjectTemplateLane>,
    #[serde(default)]
    pub labels: Vec<ProjectTemplateLabel>,
    #[serde(default)]
    pub automation_names: Vec<String>,
    #[serde(default)]
    pub built_in: bool,
}

pub fn default_project_templates(locale: &str) -> Vec<ProjectTemplate> {
    use ferro_core::TaskStatus;
    if locale == "vi" {
        vec![
            ProjectTemplate {
                id: "ptpl-software-sprint".into(),
                name: "Software Sprint".into(),
                description: "Quy trình phát triển phần mềm kèm Review, QA & tự động dừng timer.".into(),
                icon: "code".into(),
                color: "#5856D6".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Backlog".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "Cần làm".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "Đang làm".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Review / QA".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Hoàn thành".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "bug".into(), color: "red".into() },
                    ProjectTemplateLabel { name: "feature".into(), color: "blue".into() },
                    ProjectTemplateLabel { name: "tech-debt".into(), color: "orange".into() },
                ],
                automation_names: vec!["Done -> Stop active timer".into()],
                built_in: true,
            },
            ProjectTemplate {
                id: "ptpl-product-launch".into(),
                name: "Ra mắt sản phẩm".into(),
                description: "Điều phối thiết kế, nội dung, QA và checklist phát hành.".into(),
                icon: "rocket".into(),
                color: "#0EA5E9".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Ý tưởng".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "Chuẩn bị".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "Đang triển khai".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Đã ra mắt".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "marketing".into(), color: "purple".into() },
                    ProjectTemplateLabel { name: "docs".into(), color: "teal".into() },
                    ProjectTemplateLabel { name: "release".into(), color: "green".into() },
                ],
                automation_names: vec!["All subtasks done -> Done".into()],
                built_in: true,
            },
            ProjectTemplate {
                id: "ptpl-personal-focus".into(),
                name: "Tập trung cá nhân".into(),
                description: "Không gian tối giản cho mục tiêu cá nhân & học tập hàng ngày.".into(),
                icon: "target".into(),
                color: "#10B981".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Sẽ làm".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "Hôm nay".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "Đang tập trung".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Xong".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "deep-work".into(), color: "indigo".into() },
                    ProjectTemplateLabel { name: "reading".into(), color: "green".into() },
                ],
                automation_names: vec![],
                built_in: true,
            },
        ]
    } else {
        vec![
            ProjectTemplate {
                id: "ptpl-software-sprint".into(),
                name: "Software Sprint".into(),
                description: "Engineering workflow with Review/QA column and auto-stop timer rule.".into(),
                icon: "code".into(),
                color: "#5856D6".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Backlog".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "To Do".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "In Progress".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Review / QA".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Done".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "bug".into(), color: "red".into() },
                    ProjectTemplateLabel { name: "feature".into(), color: "blue".into() },
                    ProjectTemplateLabel { name: "tech-debt".into(), color: "orange".into() },
                ],
                automation_names: vec!["Done -> Stop active timer".into()],
                built_in: true,
            },
            ProjectTemplate {
                id: "ptpl-product-launch".into(),
                name: "Product Launch".into(),
                description: "Coordinate engineering, docs, QA, and launch communications.".into(),
                icon: "rocket".into(),
                color: "#0EA5E9".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Ideas".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "Planned".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "Executing".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Shipped".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "marketing".into(), color: "purple".into() },
                    ProjectTemplateLabel { name: "docs".into(), color: "teal".into() },
                    ProjectTemplateLabel { name: "release".into(), color: "green".into() },
                ],
                automation_names: vec!["All subtasks done -> Done".into()],
                built_in: true,
            },
            ProjectTemplate {
                id: "ptpl-personal-focus".into(),
                name: "Personal Focus".into(),
                description: "Calm, minimal workspace for daily goals and deep learning.".into(),
                icon: "target".into(),
                color: "#10B981".into(),
                lanes: vec![
                    ProjectTemplateLane { name: "Later".into(), status: TaskStatus::Backlog },
                    ProjectTemplateLane { name: "Today".into(), status: TaskStatus::Todo },
                    ProjectTemplateLane { name: "Focusing".into(), status: TaskStatus::Doing },
                    ProjectTemplateLane { name: "Done".into(), status: TaskStatus::Done },
                ],
                labels: vec![
                    ProjectTemplateLabel { name: "deep-work".into(), color: "indigo".into() },
                    ProjectTemplateLabel { name: "reading".into(), color: "green".into() },
                ],
                automation_names: vec![],
                built_in: true,
            },
        ]
    }
}

pub fn load_project_templates(path: &Path, locale: &str) -> Result<Vec<ProjectTemplate>, String> {
    if !path.exists() {
        let seeded = default_project_templates(locale);
        crate::util::write_json_atomic(path, &seeded)?;
        return Ok(seeded);
    }
    crate::util::read_json_or_default::<Vec<ProjectTemplate>>(path)
}

pub fn create_project_from_template_in_store(
    store: &ProjectStore,
    project_templates_path: &Path,
    automations_path: &Path,
    locale: &str,
    name: &str,
    template_id: &str,
) -> Result<ferro_core::Project, String> {
    let list = load_project_templates(project_templates_path, locale)?;
    let tpl = list
        .into_iter()
        .find(|item| item.id == template_id)
        .ok_or_else(|| format!("Project template '{template_id}' not found."))?;

    let mut project = store.create_project(name.trim().to_string()).map_err(map_err)?;
    if !tpl.color.trim().is_empty() {
        project.color = tpl.color.clone();
        project = store.update_project(project).map_err(map_err)?;
    }

    // Configure lanes: rename defaults where statuses match, create extra lanes.
    if !tpl.lanes.is_empty() {
        let mut existing = store.lanes(project.id.clone()).map_err(map_err)?;
        for desired in &tpl.lanes {
            if let Some(pos) = existing.iter().position(|l| l.status == desired.status) {
                let matched = existing.remove(pos);
                let _ = store.rename_lane(matched.id, desired.name.clone());
            } else {
                let safe_status = if desired.status == ferro_core::TaskStatus::Backlog {
                    ferro_core::TaskStatus::Todo
                } else {
                    desired.status
                };
                let _ = store.create_lane(project.id.clone(), desired.name.clone(), safe_status);
            }
        }
    }

    // Create default labels
    for lbl in &tpl.labels {
        let _ = store.create_label(project.id.clone(), lbl.name.clone(), lbl.color.clone());
    }

    // Seed project-scoped automation rules declared by template
    if !tpl.automation_names.is_empty() {
        let mut auto_data = crate::automation::load_automations(automations_path).unwrap_or_default();
        for rule_name in &tpl.automation_names {
            let lower = rule_name.to_lowercase();
            let (trigger, action) = if lower.contains("timer") {
                (
                    crate::automation::AutomationTrigger::TaskMovedToLane {
                        lane_id: None,
                        status: Some(ferro_core::TaskStatus::Done),
                    },
                    crate::automation::AutomationAction::StopActiveTimer,
                )
            } else {
                (
                    crate::automation::AutomationTrigger::AllSubtasksDone,
                    crate::automation::AutomationAction::MoveToLane {
                        target_lane_id: None,
                        target_status: Some(ferro_core::TaskStatus::Done),
                    },
                )
            };
            auto_data.rules.push(crate::automation::AutomationRule {
                id: format!("rule-{}", Uuid::new_v4().simple()),
                name: rule_name.clone(),
                enabled: true,
                project_id: Some(project.id.clone()),
                trigger,
                action,
                last_run_at: None,
                run_count: 0,
            });
        }
        let _ = crate::automation::save_automations(automations_path, &auto_data);
    }

    Ok(project)
}

#[tauri::command]
pub fn list_project_templates(state: State<'_, AppState>) -> Result<Vec<ProjectTemplate>, String> {
    let locale = state.settings.read().map(|g| g.locale.clone()).unwrap_or_else(|_| "en".to_string());
    load_project_templates(&state.project_templates_path(), &locale)
}

#[tauri::command]
pub fn save_project_template(
    state: State<'_, AppState>,
    mut template: ProjectTemplate,
) -> Result<Vec<ProjectTemplate>, String> {
    let locale = state.settings.read().map(|g| g.locale.clone()).unwrap_or_else(|_| "en".to_string());
    let name = template.name.trim().to_string();
    if name.is_empty() {
        return Err("Project template name cannot be empty.".to_string());
    }
    template.name = name;
    if template.id.trim().is_empty() {
        template.id = format!("ptpl-{}", Uuid::new_v4().simple());
        template.built_in = false;
    }
    let path = state.project_templates_path();
    let mut list = load_project_templates(&path, &locale)?;
    if let Some(pos) = list.iter().position(|x| x.id == template.id) {
        list[pos] = template;
    } else {
        list.push(template);
    }
    crate::util::write_json_atomic(&path, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn delete_project_template(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<ProjectTemplate>, String> {
    let locale = state.settings.read().map(|g| g.locale.clone()).unwrap_or_else(|_| "en".to_string());
    let path = state.project_templates_path();
    let mut list = load_project_templates(&path, &locale)?;
    list.retain(|x| x.id != id);
    crate::util::write_json_atomic(&path, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn create_project_from_template(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    name: String,
    template_id: String,
) -> Result<ferro_core::Project, String> {
    let locale = state.settings.read().map(|g| g.locale.clone()).unwrap_or_else(|_| "en".to_string());
    let project = create_project_from_template_in_store(
        &state.store(),
        &state.project_templates_path(),
        &state.automations_path(),
        &locale,
        &name,
        &template_id,
    )?;
    crate::util::emit_state_changed(&app, &state.store(), "main", "project_created_from_template");
    Ok(project)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::TaskStatus;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ferro-templates-test-{name}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn seeds_defaults_and_creates_task_with_notes_labels_and_subtasks() {
        let dir = temp_dir("seed");
        let tpl_path = dir.join("templates.json");
        let store = ProjectStore::open(":memory:".into()).unwrap();
        let proj = store.create_project("QA".into()).unwrap();
        let bug_label = store.create_label(proj.id.clone(), "Bug".into(), "red".into()).unwrap();
        let todo = store
            .lanes(proj.id)
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        let seeded = load_templates(&tpl_path, "en").unwrap();
        assert_eq!(seeded.len(), 3);
        assert!(tpl_path.exists());

        let created = create_task_from_template_in_store(
            &store,
            &tpl_path,
            "en",
            &todo.id,
            "Crash on export",
            "tpl-bug-report",
            Some("2026-12-31".into()),
            None,
        )
        .unwrap();

        assert_eq!(created.priority, Priority::High);
        assert!(created.notes.contains("Steps to Reproduce"));
        assert_eq!(created.due_date.as_deref(), Some("2026-12-31"));
        assert_eq!(created.label_ids, vec![bug_label.id]);
        let subs = store.subtasks(created.id).unwrap();
        assert_eq!(subs.len(), 3);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn project_template_creates_lanes_labels_and_automations() {
        let dir = temp_dir("proj-tpl");
        let ptpl_path = dir.join("project-templates.json");
        let auto_path = dir.join("automations.json");
        let store = ProjectStore::open(":memory:".into()).unwrap();

        let proj = create_project_from_template_in_store(
            &store,
            &ptpl_path,
            &auto_path,
            "en",
            "Ferro Mobile",
            "ptpl-software-sprint",
        )
        .unwrap();
        assert_eq!(proj.name, "Ferro Mobile");
        let lanes = store.lanes(proj.id.clone()).unwrap();
        assert!(lanes.iter().any(|l| l.name == "Review / QA"));
        let labels = store.labels(proj.id.clone()).unwrap();
        assert_eq!(labels.len(), 3);
        let autos = crate::automation::load_automations(&auto_path).unwrap();
        assert_eq!(autos.rules.len(), 1);
        assert_eq!(autos.rules[0].project_id.as_deref(), Some(proj.id.as_str()));

        let _ = fs::remove_dir_all(&dir);
    }
}
