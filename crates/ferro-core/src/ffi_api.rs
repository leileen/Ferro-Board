//! Flat, `flutter_rust_bridge`-friendly facade over `ferro-core`.
//!
//! Design rules:
//! - Every DTO is owned, flat, and derives `Serialize + Deserialize` (no lifetimes, no trait objects).
//! - Zero `tauri::*`, `windows::*`, or `openssl` dependencies.
//! - Ready for `flutter_rust_bridge_codegen` to generate Dart bindings for Android & iOS in Step 2.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::error::CoreError;
use crate::extensions::{CustomFieldDef, CustomFieldValue, TaskSchedule};
use crate::model::{Lane, Priority, Project, TaskItem, TaskStatus};
use crate::store::ProjectStore;

#[derive(Debug, Clone, Error, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", content = "message", rename_all = "snake_case")]
pub enum FfiError {
    #[error("Storage error: {0}")]
    Storage(String),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Sync conflict: {0}")]
    SyncConflict(String),
    #[error("Unauthorized: {0}")]
    Unauthorized(String),
}

impl From<CoreError> for FfiError {
    fn from(err: CoreError) -> Self {
        match err {
            CoreError::Storage { message } | CoreError::Import { message } => Self::Storage(message),
            CoreError::NotFound { id } => Self::NotFound(id),
            CoreError::InvalidInput { message } => Self::InvalidInput(message),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiProjectDto {
    pub id: String,
    pub key: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub archived: bool,
    pub sort_order: i64,
}

impl From<Project> for FfiProjectDto {
    fn from(p: Project) -> Self {
        Self {
            id: p.id,
            key: p.key,
            name: p.name,
            icon: p.icon,
            color: p.color,
            archived: p.archived,
            sort_order: p.sort_order,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiLaneDto {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub status: String,
    pub sort_order: i64,
}

impl From<Lane> for FfiLaneDto {
    fn from(l: Lane) -> Self {
        Self {
            id: l.id,
            project_id: l.project_id,
            name: l.name,
            status: status_to_str(l.status).to_string(),
            sort_order: l.sort_order,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiTaskDto {
    pub id: String,
    pub project_id: String,
    pub lane_id: String,
    pub number: i64,
    pub title: String,
    pub notes: String,
    pub status: String,
    pub priority: String,
    pub due_date: Option<String>,
    pub sort_order: i64,
    pub created_at: i64,
    pub completed_at: Option<i64>,
    pub archived_at: Option<i64>,
    pub label_ids: Vec<String>,
    pub parent_id: Option<String>,
}

impl From<TaskItem> for FfiTaskDto {
    fn from(t: TaskItem) -> Self {
        Self {
            id: t.id,
            project_id: t.project_id,
            lane_id: t.lane_id,
            number: t.number,
            title: t.title,
            notes: t.notes,
            status: status_to_str(t.status).to_string(),
            priority: priority_to_str(t.priority).to_string(),
            due_date: t.due_date,
            sort_order: t.sort_order,
            created_at: t.created_at,
            completed_at: t.completed_at,
            archived_at: t.archived_at,
            label_ids: t.label_ids,
            parent_id: t.parent_id,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfiTaskPatchDto {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub due_date: Option<Option<String>>,
    pub lane_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiPairingQrPayload {
    pub v: u32,
    pub hub_device_id: String,
    pub hub_name: String,
    pub urls: Vec<String>,
    pub port: u16,
    pub cert_fp: String,
    pub token: String,
    pub expires_at_ms: u64,
    pub allowed_vault_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiSyncOpDto {
    pub sync_seq: i64,
    pub op_id: String,
    pub device_id: String,
    pub hlc_ts: String,
    pub entity_type: String,
    pub entity_id: String,
    pub field_name: String,
    pub value_json: String,
    pub deleted: bool,
    pub applied_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FfiSyncDeltaPayload {
    pub vault_id: String,
    pub since_seq: i64,
    pub ops: Vec<FfiSyncOpDto>,
}

pub fn parse_qr_pairing_payload(raw_json: String) -> Result<FfiPairingQrPayload, FfiError> {
    let payload: FfiPairingQrPayload = serde_json::from_str(&raw_json)
        .map_err(|e| FfiError::InvalidInput(format!("Invalid QR pairing payload: {e}")))?;
    if payload.v != 1 {
        return Err(FfiError::InvalidInput(format!("Unsupported pairing protocol version: {}", payload.v)));
    }
    if payload.urls.is_empty() || payload.token.trim().is_empty() || payload.cert_fp.trim().is_empty() {
        return Err(FfiError::InvalidInput("Pairing payload is missing urls, token, or cert_fp.".into()));
    }
    Ok(payload)
}

/// Flat handle wrapping an open SQLite Vault for cross-platform FFI callers (Flutter/Dart).
pub struct FfiVaultSession {
    store: Arc<ProjectStore>,
}

impl FfiVaultSession {
    pub fn open(db_path: String) -> Result<Self, FfiError> {
        let store = ProjectStore::open(db_path)?;
        Ok(Self { store })
    }

    pub fn from_store(store: Arc<ProjectStore>) -> Self {
        Self { store }
    }

    pub fn store(&self) -> Arc<ProjectStore> {
        Arc::clone(&self.store)
    }

    pub fn local_device_id(&self) -> Result<String, FfiError> {
        Ok(self.store.device_id()?)
    }

    pub fn list_projects(&self, include_archived: bool) -> Result<Vec<FfiProjectDto>, FfiError> {
        Ok(self.store.projects(include_archived)?.into_iter().map(Into::into).collect())
    }

    pub fn list_lanes(&self, project_id: String) -> Result<Vec<FfiLaneDto>, FfiError> {
        Ok(self.store.lanes(project_id)?.into_iter().map(Into::into).collect())
    }

    pub fn list_tasks(&self, project_id: String) -> Result<Vec<FfiTaskDto>, FfiError> {
        Ok(self.store.tasks(project_id)?.into_iter().map(Into::into).collect())
    }

    pub fn create_task(&self, lane_id: String, title: String) -> Result<FfiTaskDto, FfiError> {
        Ok(self.store.create_task(lane_id, title, false)?.into())
    }

    pub fn update_task_patch(&self, task_id: String, patch: FfiTaskPatchDto) -> Result<FfiTaskDto, FfiError> {
        let mut task = self.store.task(task_id.clone())?.ok_or_else(|| FfiError::NotFound(task_id.clone()))?;
        let mut fields_changed = false;
        if let Some(title) = patch.title {
            task.title = title;
            fields_changed = true;
        }
        if let Some(notes) = patch.notes {
            task.notes = notes;
            fields_changed = true;
        }
        if let Some(priority) = patch.priority {
            task.priority = parse_priority(&priority)?;
            fields_changed = true;
        }
        if let Some(due_date) = patch.due_date {
            task.due_date = due_date;
            fields_changed = true;
        }
        if fields_changed {
            task = self.store.update_task(task)?;
        }
        if let Some(lane_id) = patch.lane_id {
            task = self.store.move_task(task.id, lane_id, 0)?;
        } else if let Some(status) = patch.status {
            task = self.store.set_task_status(task.id, parse_status(&status)?)?;
        }
        Ok(task.into())
    }

    pub fn move_task(&self, task_id: String, lane_id: String, index: u32) -> Result<FfiTaskDto, FfiError> {
        Ok(self.store.move_task(task_id, lane_id, index)?.into())
    }

    pub fn delete_task_tombstone(&self, task_id: String) -> Result<(), FfiError> {
        Ok(self.store.delete_task(task_id)?)
    }

    pub fn list_custom_field_defs(&self, project_id: String) -> Result<Vec<CustomFieldDef>, FfiError> {
        Ok(self.store.list_custom_field_defs(&project_id)?)
    }

    pub fn set_custom_field_value(
        &self,
        task_id: String,
        field_id: String,
        value_text: Option<String>,
        value_num: Option<f64>,
        value_json: Option<String>,
    ) -> Result<CustomFieldValue, FfiError> {
        Ok(self.store.set_custom_field_value(&task_id, &field_id, value_text, value_num, value_json)?)
    }

    pub fn upsert_task_schedule(
        &self,
        task_id: String,
        start_date: Option<String>,
        end_date: Option<String>,
    ) -> Result<TaskSchedule, FfiError> {
        Ok(self.store.upsert_task_schedule(&task_id, start_date.as_deref(), end_date.as_deref())?)
    }

    pub fn latest_sync_seq(&self) -> Result<i64, FfiError> {
        Ok(self.store.sync_v2_latest_seq()?)
    }

    pub fn export_sync_snapshot(&self, vault_id: String) -> Result<crate::sync_v2::VaultSnapshotBundle, FfiError> {
        Ok(self.store.sync_v2_export_snapshot(&vault_id, None)?)
    }

    pub fn import_sync_snapshot(&self, bundle: crate::sync_v2::VaultSnapshotBundle) -> Result<(), FfiError> {
        Ok(self.store.sync_v2_import_snapshot(&bundle)?)
    }

    pub fn pull_oplog_since(&self, since_seq: i64, limit: u32) -> Result<Vec<FfiSyncOpDto>, FfiError> {
        let local_dev = self.store.device_id()?;
        let ops = self.store.sync_v2_pull_ops(since_seq, Some(&local_dev), limit as usize)?;
        Ok(ops
            .into_iter()
            .map(|o| FfiSyncOpDto {
                sync_seq: o.sync_seq,
                op_id: o.op_id,
                device_id: o.device_id,
                hlc_ts: o.hlc_ts,
                entity_type: o.entity_type,
                entity_id: o.entity_id,
                field_name: o.field_name,
                value_json: o.value_json,
                deleted: o.deleted,
                applied_at: o.applied_at,
            })
            .collect())
    }

    pub fn apply_remote_oplog_batch(&self, ops: Vec<FfiSyncOpDto>) -> Result<crate::sync_v2::SyncApplyReport, FfiError> {
        let mapped: Vec<crate::sync_v2::SyncOp> = ops
            .into_iter()
            .map(|o| crate::sync_v2::SyncOp {
                sync_seq: o.sync_seq,
                op_id: o.op_id,
                device_id: o.device_id,
                hlc_ts: o.hlc_ts,
                entity_type: o.entity_type,
                entity_id: o.entity_id,
                field_name: o.field_name,
                value_json: o.value_json,
                deleted: o.deleted,
                applied_at: o.applied_at,
            })
            .collect();
        Ok(self.store.sync_v2_apply_remote_ops(&mapped, crate::sync_v2::SyncOrigin::Remote)?)
    }
}

fn status_to_str(s: TaskStatus) -> &'static str {
    match s {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

fn parse_status(raw: &str) -> Result<TaskStatus, FfiError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "backlog" => Ok(TaskStatus::Backlog),
        "todo" => Ok(TaskStatus::Todo),
        "doing" => Ok(TaskStatus::Doing),
        "done" => Ok(TaskStatus::Done),
        other => Err(FfiError::InvalidInput(format!("Unknown task status: {other}"))),
    }
}

fn priority_to_str(p: Priority) -> &'static str {
    match p {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}

fn parse_priority(raw: &str) -> Result<Priority, FfiError> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "none" => Ok(Priority::NoPriority),
        "low" => Ok(Priority::Low),
        "medium" => Ok(Priority::Medium),
        "high" => Ok(Priority::High),
        "urgent" => Ok(Priority::Urgent),
        other => Err(FfiError::InvalidInput(format!("Unknown task priority: {other}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ffi_vault_session_crud_and_qr_parse() {
        let session = FfiVaultSession::open(":memory:".into()).unwrap();
        assert!(!session.local_device_id().unwrap().is_empty());

        let project = session.store().create_project("Mobile".into()).unwrap();
        let projects = session.list_projects(false).unwrap();
        assert_eq!(projects.len(), 1);
        let lanes = session.list_lanes(project.id.clone()).unwrap();
        let task = session.create_task(lanes[1].id.clone(), "Hello Dart".into()).unwrap();
        let patched = session
            .update_task_patch(
                task.id.clone(),
                FfiTaskPatchDto {
                    status: Some("done".into()),
                    priority: Some("high".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(patched.status, "done");
        assert_eq!(patched.priority, "high");

        let qr = parse_qr_pairing_payload(
            serde_json::json!({
                "v": 1,
                "hubDeviceId": "a1b2c3d4e5f60718",
                "hubName": "Dev-PC",
                "urls": ["https://192.168.1.10:27443"],
                "port": 27443,
                "certFp": "sha256:0000000000000000000000000000000000000000000000000000000000000000",
                "token": "pair-secret-123",
                "expiresAtMs": 9999999999999u64,
                "allowedVaultIds": ["default"]
            })
            .to_string(),
        )
        .unwrap();
        assert_eq!(qr.port, 27443);
        assert!(parse_qr_pairing_payload("{}".into()).is_err());

        session.delete_task_tombstone(task.id).unwrap();
        assert!(session.list_tasks(project.id).unwrap().is_empty());
    }
}
