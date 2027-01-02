//! Per-Device Op-Log, Field-Level LWW, Tombstone Ops & Anti-Echo Guard (`SyncOrigin::Remote`).

use std::cell::Cell;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::db;
use crate::error::CoreError;
use crate::extensions::{CustomFieldDef, CustomFieldValue};
use crate::model::{Lane, Priority, Project, TaskItem, TaskKind, TaskLabel, TaskStatus};
use crate::sync_v2::hlc::{HlcClock, HlcTimestamp};

const META_LAST_HLC: &str = "sync_v2_last_hlc";

pub const OP_CREATE: &str = "__create__";
pub const OP_DELETE: &str = "__delete__";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncOrigin {
    Local,
    Remote,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncOp {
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

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncApplyReport {
    pub applied: u32,
    pub skipped: u32,
    pub older: u32,
    pub ignored_tombstone: u32,
    pub rejected_drift: u32,
    pub latest_sync_seq: i64,
    pub trigger_local_automations: bool,
    pub applied_ops: Vec<SyncOp>,
}

thread_local! {
    static IN_REMOTE_SYNC: Cell<bool> = const { Cell::new(false) };
}

/// RAII guard preventing echo loops and suppressing local op emission during remote apply/bootstrap.
pub struct RemoteSyncGuard {
    prev: bool,
}

impl RemoteSyncGuard {
    pub fn enter() -> Self {
        let prev = IN_REMOTE_SYNC.with(|flag| {
            let p = flag.get();
            flag.set(true);
            p
        });
        Self { prev }
    }
}

impl Drop for RemoteSyncGuard {
    fn drop(&mut self) {
        IN_REMOTE_SYNC.with(|flag| flag.set(self.prev));
    }
}

pub fn is_remote_sync_active() -> bool {
    IN_REMOTE_SYNC.with(Cell::get)
}

pub fn current_hlc(conn: &Connection) -> Result<Option<HlcTimestamp>, CoreError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM ferro_meta WHERE key = ?1",
            [META_LAST_HLC],
            |row| row.get(0),
        )
        .optional()?;
    Ok(raw.and_then(|s| HlcTimestamp::parse(&s)))
}

fn save_last_hlc(conn: &Connection, ts: &HlcTimestamp) -> Result<(), CoreError> {
    conn.execute(
        "INSERT INTO ferro_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![META_LAST_HLC, ts.to_string()],
    )?;
    Ok(())
}

pub fn latest_sync_seq(conn: &Connection) -> Result<i64, CoreError> {
    let seq: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sync_seq), 0) FROM ferro_sync_oplog",
        [],
        |row| row.get(0),
    )?;
    Ok(seq)
}

/// Records a local mutation into `ferro_sync_oplog` and advances `ferro_sync_field_clocks`.
/// No-op when `RemoteSyncGuard` is active (prevents echo ping-pong).
pub fn record_local_op(
    conn: &Connection,
    entity_type: &str,
    entity_id: &str,
    field_name: &str,
    value_json: &str,
    deleted: bool,
) -> Result<Option<SyncOp>, CoreError> {
    if is_remote_sync_active() {
        return Ok(None);
    }
    let device_id = db::device_id(conn)?;
    let now_ms = db::now_millis().max(0) as u64;
    let last = current_hlc(conn)?;
    let next_hlc = HlcClock::tick(last.as_ref(), now_ms, &device_id);
    let hlc_str = next_hlc.to_string();
    let op_id = db::new_id();
    let applied_at = now_ms as i64;

    conn.execute(
        "INSERT INTO ferro_sync_oplog
            (op_id, device_id, hlc_ts, entity_type, entity_id, field_name, value_json, deleted, applied_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            op_id,
            device_id,
            hlc_str,
            entity_type,
            entity_id,
            field_name,
            value_json,
            if deleted { 1 } else { 0 },
            applied_at
        ],
    )?;
    let sync_seq = conn.last_insert_rowid();

    conn.execute(
        "INSERT INTO ferro_sync_field_clocks
            (entity_type, entity_id, field_name, last_hlc_ts, last_device_id, deleted)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(entity_type, entity_id, field_name) DO UPDATE SET
            last_hlc_ts = excluded.last_hlc_ts,
            last_device_id = excluded.last_device_id,
            deleted = excluded.deleted",
        params![
            entity_type,
            entity_id,
            field_name,
            hlc_str,
            device_id,
            if deleted { 1 } else { 0 }
        ],
    )?;
    save_last_hlc(conn, &next_hlc)?;

    Ok(Some(SyncOp {
        sync_seq,
        op_id,
        device_id,
        hlc_ts: hlc_str,
        entity_type: entity_type.to_string(),
        entity_id: entity_id.to_string(),
        field_name: field_name.to_string(),
        value_json: value_json.to_string(),
        deleted,
        applied_at,
    }))
}

pub fn record_task_diff(conn: &Connection, before: &TaskItem, after: &TaskItem) -> Result<(), CoreError> {
    if is_remote_sync_active() {
        return Ok(());
    }
    if before.title != after.title {
        record_local_op(conn, "task", &after.id, "title", &json!(after.title).to_string(), false)?;
    }
    if before.notes != after.notes {
        record_local_op(conn, "task", &after.id, "notes", &json!(after.notes).to_string(), false)?;
    }
    if before.status != after.status {
        record_local_op(conn, "task", &after.id, "status", &json!(after.status).to_string(), false)?;
    }
    if before.lane_id != after.lane_id {
        record_local_op(conn, "task", &after.id, "lane_id", &json!(after.lane_id).to_string(), false)?;
    }
    if before.priority != after.priority {
        record_local_op(conn, "task", &after.id, "priority", &json!(after.priority).to_string(), false)?;
    }
    if before.due_date != after.due_date {
        record_local_op(conn, "task", &after.id, "due_date", &json!(after.due_date).to_string(), false)?;
    }
    if before.sort_order != after.sort_order {
        record_local_op(conn, "task", &after.id, "sort_order", &json!(after.sort_order).to_string(), false)?;
    }
    if before.completed_at != after.completed_at {
        record_local_op(conn, "task", &after.id, "completed_at", &json!(after.completed_at).to_string(), false)?;
    }
    if before.archived_at != after.archived_at {
        record_local_op(conn, "task", &after.id, "archived_at", &json!(after.archived_at).to_string(), false)?;
    }
    if before.kind != after.kind {
        record_local_op(conn, "task", &after.id, "kind", &json!(after.kind).to_string(), false)?;
    }
    if before.cycle_id != after.cycle_id {
        record_local_op(conn, "task", &after.id, "cycle_id", &json!(after.cycle_id).to_string(), false)?;
    }
    if before.module_id != after.module_id {
        record_local_op(conn, "task", &after.id, "module_id", &json!(after.module_id).to_string(), false)?;
    }
    if before.parent_id != after.parent_id {
        record_local_op(conn, "task", &after.id, "parent_id", &json!(after.parent_id).to_string(), false)?;
    }
    if before.label_ids != after.label_ids {
        let mut sorted = after.label_ids.clone();
        sorted.sort();
        record_local_op(conn, "task", &after.id, "label_ids", &json!(sorted).to_string(), false)?;
    }
    Ok(())
}

/// Applies a batch of remote ops in a single SQLite transaction under `SyncOrigin::Remote`.
/// Enforces:
/// - `op_id` deduplication
/// - `max_clock_drift` guard (<= 5 minutes)
/// - Tombstone dominance (deleted records never resurrect from stale edits)
/// - Field-Level LWW ordered deterministically by `(physical_ms, logical_counter, device_id)`
/// - Zero echo loop (preserves original `(op_id, device_id, hlc_ts)` in relay log)
pub fn apply_remote_ops(
    conn: &Connection,
    ops: &[SyncOp],
    origin: SyncOrigin,
    now_ms: u64,
) -> Result<SyncApplyReport, CoreError> {
    let _guard = RemoteSyncGuard::enter();
    db::in_write(conn, || {
        let local_device = db::device_id(conn)?;
        let mut report = SyncApplyReport {
            trigger_local_automations: origin == SyncOrigin::Local,
            ..Default::default()
        };

        for op in ops {
            if op.op_id.trim().is_empty() || op.entity_id.trim().is_empty() {
                report.skipped += 1;
                continue;
            }
            // Deduplicate by op_id
            let exists: Option<i64> = conn
                .query_row(
                    "SELECT sync_seq FROM ferro_sync_oplog WHERE op_id = ?1",
                    [&op.op_id],
                    |row| row.get(0),
                )
                .optional()?;
            if exists.is_some() {
                report.skipped += 1;
                continue;
            }

            // Parse and enforce max clock drift <= 5 minutes
            let Some(remote_hlc) = HlcTimestamp::parse(&op.hlc_ts) else {
                report.rejected_drift += 1;
                continue;
            };
            let current = current_hlc(conn)?;
            let merged_hlc = match HlcClock::receive(current.as_ref(), &remote_hlc, now_ms, &local_device) {
                Ok(ts) => ts,
                Err(_) => {
                    report.rejected_drift += 1;
                    continue;
                }
            };
            save_last_hlc(conn, &merged_hlc)?;

            // Check Tombstone dominance (prevents Zombie Tasks)
            let tombstone_clock: Option<String> = conn
                .query_row(
                    "SELECT last_hlc_ts FROM ferro_sync_field_clocks
                     WHERE entity_type = ?1 AND entity_id = ?2 AND field_name = ?3 AND deleted = 1",
                    params![op.entity_type, op.entity_id, OP_DELETE],
                    |row| row.get(0),
                )
                .optional()?;

            if let Some(tomb_ts) = tombstone_clock.as_deref()
                && op.field_name != OP_DELETE
                && HlcClock::compare_str(&op.hlc_ts, tomb_ts).is_le()
            {
                // Record verbatim in oplog for relay parity, but do not resurrect entity.
                insert_relay_op(conn, op, now_ms as i64)?;
                report.ignored_tombstone += 1;
                continue;
            }

            // Field-Level LWW comparison
            let existing_clock: Option<String> = conn
                .query_row(
                    "SELECT last_hlc_ts FROM ferro_sync_field_clocks
                     WHERE entity_type = ?1 AND entity_id = ?2 AND field_name = ?3",
                    params![op.entity_type, op.entity_id, op.field_name],
                    |row| row.get(0),
                )
                .optional()?;

            let is_winner = match existing_clock.as_deref() {
                None => true,
                Some(prev_ts) => HlcClock::compare_str(&op.hlc_ts, prev_ts).is_gt(),
            };

            let seq = insert_relay_op(conn, op, now_ms as i64)?;

            if !is_winner {
                report.older += 1;
                continue;
            }

            // Apply mutation to domain tables (without triggering local op-log or feed echo)
            let applied_ok = apply_op_to_tables(conn, op)?;
            if applied_ok {
                conn.execute(
                    "INSERT INTO ferro_sync_field_clocks
                        (entity_type, entity_id, field_name, last_hlc_ts, last_device_id, deleted)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(entity_type, entity_id, field_name) DO UPDATE SET
                        last_hlc_ts = excluded.last_hlc_ts,
                        last_device_id = excluded.last_device_id,
                        deleted = excluded.deleted",
                    params![
                        op.entity_type,
                        op.entity_id,
                        op.field_name,
                        op.hlc_ts,
                        op.device_id,
                        if op.deleted || op.field_name == OP_DELETE { 1 } else { 0 }
                    ],
                )?;
                let mut stored = op.clone();
                stored.sync_seq = seq;
                report.applied_ops.push(stored);
                report.applied += 1;
            } else {
                report.older += 1;
            }
        }

        report.latest_sync_seq = latest_sync_seq(conn)?;
        Ok(report)
    })
}

fn insert_relay_op(conn: &Connection, op: &SyncOp, applied_at: i64) -> Result<i64, CoreError> {
    conn.execute(
        "INSERT INTO ferro_sync_oplog
            (op_id, device_id, hlc_ts, entity_type, entity_id, field_name, value_json, deleted, applied_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            op.op_id,
            op.device_id,
            op.hlc_ts,
            op.entity_type,
            op.entity_id,
            op.field_name,
            op.value_json,
            if op.deleted { 1 } else { 0 },
            applied_at
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

fn apply_op_to_tables(conn: &Connection, op: &SyncOp) -> Result<bool, CoreError> {
    let val: Value = serde_json::from_str(&op.value_json).unwrap_or(Value::Null);

    match op.entity_type.as_str() {
        "project" => {
            if op.deleted || op.field_name == OP_DELETE {
                conn.execute("DELETE FROM project WHERE id = ?1", [&op.entity_id])?;
                return Ok(true);
            }
            if op.field_name == OP_CREATE {
                if db::project(conn, &op.entity_id).is_ok() {
                    return Ok(false);
                }
                if let Ok(project) = serde_json::from_value::<Project>(val) {
                    db::write_project(conn, &project)?;
                    return Ok(true);
                }
                return Ok(false);
            }
            let Ok(mut project) = db::project(conn, &op.entity_id) else {
                return Ok(false);
            };
            match op.field_name.as_str() {
                "name" => if let Some(s) = val.as_str() { project.name = s.to_string(); },
                "notes" => if let Some(s) = val.as_str() { project.notes = s.to_string(); },
                "archived" => if let Some(b) = val.as_bool() { project.archived = b; },
                "icon" => if let Some(s) = val.as_str() { project.icon = s.to_string(); },
                "color" => if let Some(s) = val.as_str() { project.color = s.to_string(); },
                _ => return Ok(false),
            }
            db::write_project(conn, &project)?;
            Ok(true)
        }
        "lane" => {
            if op.deleted || op.field_name == OP_DELETE {
                conn.execute("DELETE FROM lane WHERE id = ?1", [&op.entity_id])?;
                return Ok(true);
            }
            if op.field_name == OP_CREATE {
                if db::lane(conn, &op.entity_id).is_ok() {
                    return Ok(false);
                }
                if let Ok(lane) = serde_json::from_value::<Lane>(val) {
                    db::write_lane(conn, &lane)?;
                    return Ok(true);
                }
                return Ok(false);
            }
            let Ok(mut lane) = db::lane(conn, &op.entity_id) else {
                return Ok(false);
            };
            match op.field_name.as_str() {
                "name" => if let Some(s) = val.as_str() { lane.name = s.to_string(); },
                "status" => if let Ok(st) = serde_json::from_value::<TaskStatus>(val) { lane.status = st; },
                "sort_order" => if let Some(n) = val.as_i64() { lane.sort_order = n; },
                _ => return Ok(false),
            }
            db::write_lane(conn, &lane)?;
            Ok(true)
        }
        "label" => {
            if op.deleted || op.field_name == OP_DELETE {
                conn.execute("DELETE FROM label WHERE id = ?1", [&op.entity_id])?;
                return Ok(true);
            }
            if op.field_name == OP_CREATE {
                if db::label(conn, &op.entity_id).is_ok() {
                    return Ok(false);
                }
                if let Ok(label) = serde_json::from_value::<TaskLabel>(val) {
                    db::write_label(conn, &label)?;
                    return Ok(true);
                }
                return Ok(false);
            }
            let Ok(mut label) = db::label(conn, &op.entity_id) else {
                return Ok(false);
            };
            match op.field_name.as_str() {
                "name" => if let Some(s) = val.as_str() { label.name = s.to_string(); },
                "color" => if let Some(s) = val.as_str() { label.color = s.to_string(); },
                _ => return Ok(false),
            }
            db::write_label(conn, &label)?;
            Ok(true)
        }
        "task" => {
            if op.deleted || op.field_name == OP_DELETE {
                conn.execute("DELETE FROM task WHERE id = ?1", [&op.entity_id])?;
                return Ok(true);
            }
            if op.field_name == OP_CREATE {
                if db::task(conn, &op.entity_id).is_ok() {
                    return Ok(false);
                }
                if let Ok(task) = serde_json::from_value::<TaskItem>(val) {
                    db::write_task(conn, &task)?;
                    if !task.label_ids.is_empty() {
                        db::write_task_labels(conn, &task.id, &task.label_ids)?;
                    }
                    return Ok(true);
                }
                return Ok(false);
            }
            let Ok(mut task) = db::task(conn, &op.entity_id) else {
                return Ok(false);
            };
            match op.field_name.as_str() {
                "title" => if let Some(s) = val.as_str() { task.title = s.to_string(); },
                "notes" => if let Some(s) = val.as_str() { task.notes = s.to_string(); },
                "status" => if let Ok(st) = serde_json::from_value::<TaskStatus>(val) { task.status = st; },
                "lane_id" => if let Some(s) = val.as_str() { task.lane_id = s.to_string(); },
                "priority" => if let Ok(pr) = serde_json::from_value::<Priority>(val) { task.priority = pr; },
                "due_date" => task.due_date = val.as_str().map(str::to_string),
                "sort_order" => if let Some(n) = val.as_i64() { task.sort_order = n; },
                "completed_at" => task.completed_at = val.as_i64(),
                "archived_at" => task.archived_at = val.as_i64(),
                "kind" => if let Ok(k) = serde_json::from_value::<TaskKind>(val) { task.kind = k; },
                "cycle_id" => task.cycle_id = val.as_str().map(str::to_string),
                "module_id" => task.module_id = val.as_str().map(str::to_string),
                "parent_id" => task.parent_id = val.as_str().map(str::to_string),
                "label_ids" => {
                    if let Ok(ids) = serde_json::from_value::<Vec<String>>(val) {
                        db::write_task_labels(conn, &task.id, &ids)?;
                        return Ok(true);
                    }
                    return Ok(false);
                }
                _ => return Ok(false),
            }
            db::write_task(conn, &task)?;
            Ok(true)
        }
        "custom_field_def" => {
            if op.deleted || op.field_name == OP_DELETE {
                conn.execute("DELETE FROM ferro_custom_field_defs WHERE id = ?1", [&op.entity_id])?;
                return Ok(true);
            }
            if let Ok(def) = serde_json::from_value::<CustomFieldDef>(val) {
                crate::extensions::upsert_custom_field_def(conn, &def)?;
                return Ok(true);
            }
            Ok(false)
        }
        "custom_field_value" => {
            if op.deleted || op.field_name == OP_DELETE {
                if let Some((task_id, field_id)) = op.entity_id.split_once("::") {
                    crate::extensions::delete_custom_field_value(conn, task_id, field_id)?;
                    return Ok(true);
                }
                return Ok(false);
            }
            if let Ok(cfv) = serde_json::from_value::<CustomFieldValue>(val) {
                crate::extensions::set_custom_field_value(
                    conn,
                    &cfv.task_id,
                    &cfv.field_id,
                    cfv.value_text,
                    cfv.value_num,
                    cfv.value_json,
                )?;
                return Ok(true);
            }
            Ok(false)
        }
        "task_schedule" => {
            let start = val.get("startDate").and_then(Value::as_str);
            let end = val.get("endDate").and_then(Value::as_str);
            crate::extensions::upsert_task_schedule(conn, &op.entity_id, start, end)?;
            Ok(true)
        }
        "doc_meta" => {
            if let Some(sha) = val.get("baseSha256").and_then(Value::as_str) {
                conn.execute(
                    "INSERT INTO ferro_sync_doc_hashes (doc_id, base_sha256, last_hlc_ts, updated_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(doc_id) DO UPDATE SET
                        base_sha256 = excluded.base_sha256,
                        last_hlc_ts = excluded.last_hlc_ts,
                        updated_at = excluded.updated_at",
                    params![op.entity_id, sha, op.hlc_ts, db::now_millis()],
                )?;
                return Ok(true);
            }
            Ok(false)
        }
        _ => Ok(false),
    }
}

pub fn pull_ops_since(
    conn: &Connection,
    since_seq: i64,
    exclude_device_id: Option<&str>,
    limit: usize,
) -> Result<Vec<SyncOp>, CoreError> {
    let lim = limit.clamp(1, 2_000) as i64;
    let mut stmt = conn.prepare_cached(
        "SELECT sync_seq, op_id, device_id, hlc_ts, entity_type, entity_id, field_name, value_json, deleted, applied_at
         FROM ferro_sync_oplog
         WHERE sync_seq > ?1 AND (?2 IS NULL OR device_id != ?2)
         ORDER BY sync_seq ASC
         LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![since_seq, exclude_device_id, lim], |row| {
        Ok(SyncOp {
            sync_seq: row.get(0)?,
            op_id: row.get(1)?,
            device_id: row.get(2)?,
            hlc_ts: row.get(3)?,
            entity_type: row.get(4)?,
            entity_id: row.get(5)?,
            field_name: row.get(6)?,
            value_json: row.get(7)?,
            deleted: row.get::<_, i64>(8)? != 0,
            applied_at: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn update_sync_cursor(
    conn: &Connection,
    device_id: &str,
    vault_id: &str,
    last_pulled_hlc: &str,
    last_pushed_hlc: &str,
    last_sync_seq: i64,
) -> Result<(), CoreError> {
    conn.execute(
        "INSERT INTO ferro_sync_cursors
            (device_id, vault_id, last_pulled_hlc, last_pushed_hlc, last_sync_seq, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(device_id, vault_id) DO UPDATE SET
            last_pulled_hlc = CASE WHEN excluded.last_pulled_hlc > ferro_sync_cursors.last_pulled_hlc THEN excluded.last_pulled_hlc ELSE ferro_sync_cursors.last_pulled_hlc END,
            last_pushed_hlc = CASE WHEN excluded.last_pushed_hlc > ferro_sync_cursors.last_pushed_hlc THEN excluded.last_pushed_hlc ELSE ferro_sync_cursors.last_pushed_hlc END,
            last_sync_seq = MAX(ferro_sync_cursors.last_sync_seq, excluded.last_sync_seq),
            updated_at = excluded.updated_at",
        params![device_id, vault_id, last_pulled_hlc, last_pushed_hlc, last_sync_seq, db::now_millis()],
    )?;
    Ok(())
}

/// Safe compaction: deletes oplog rows older than `retention_days` AND already passed by every active device cursor.
pub fn compact_oplog(conn: &Connection, now_ms: i64, retention_days: u64) -> Result<usize, CoreError> {
    let cutoff = now_ms.saturating_sub((retention_days as i64) * 86_400_000);
    let min_cursor: Option<i64> = conn
        .query_row(
            "SELECT MIN(c.last_sync_seq)
             FROM ferro_sync_cursors c
             INNER JOIN ferro_sync_devices d ON d.device_id = c.device_id
             WHERE d.revoked = 0",
            [],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    let Some(safe_seq) = min_cursor else {
        return Ok(0);
    };
    let deleted = conn.execute(
        "DELETE FROM ferro_sync_oplog WHERE applied_at < ?1 AND sync_seq <= ?2",
        params![cutoff, safe_seq],
    )?;
    Ok(deleted)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncDeviceRecord {
    pub device_id: String,
    pub device_name: String,
    pub device_type: String,
    pub token_hash: String,
    pub allowed_vault_ids: Vec<String>,
    pub last_seen_at: i64,
    pub last_sync_hlc: String,
    pub revoked: bool,
}

pub fn upsert_sync_device(conn: &Connection, dev: &SyncDeviceRecord) -> Result<(), CoreError> {
    let vaults_json = serde_json::to_string(&dev.allowed_vault_ids).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "INSERT INTO ferro_sync_devices
            (device_id, device_name, device_type, token_hash, allowed_vaults_json, last_seen_at, last_sync_hlc, revoked)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(device_id) DO UPDATE SET
            device_name = excluded.device_name,
            device_type = excluded.device_type,
            token_hash = excluded.token_hash,
            allowed_vaults_json = excluded.allowed_vaults_json,
            last_seen_at = excluded.last_seen_at,
            last_sync_hlc = excluded.last_sync_hlc,
            revoked = excluded.revoked",
        params![
            dev.device_id,
            dev.device_name,
            dev.device_type,
            dev.token_hash,
            vaults_json,
            dev.last_seen_at,
            dev.last_sync_hlc,
            if dev.revoked { 1 } else { 0 }
        ],
    )?;
    Ok(())
}

pub fn list_sync_devices(conn: &Connection) -> Result<Vec<SyncDeviceRecord>, CoreError> {
    let mut stmt = conn.prepare(
        "SELECT device_id, device_name, device_type, token_hash, allowed_vaults_json, last_seen_at, last_sync_hlc, revoked
         FROM ferro_sync_devices
         ORDER BY last_seen_at DESC, device_name ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let vaults_raw: String = row.get(4)?;
        let allowed_vault_ids: Vec<String> = serde_json::from_str(&vaults_raw).unwrap_or_default();
        Ok(SyncDeviceRecord {
            device_id: row.get(0)?,
            device_name: row.get(1)?,
            device_type: row.get(2)?,
            token_hash: row.get(3)?,
            allowed_vault_ids,
            last_seen_at: row.get(5)?,
            last_sync_hlc: row.get(6)?,
            revoked: row.get::<_, i64>(7)? != 0,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get_sync_device_by_token_hash(conn: &Connection, token_hash: &str) -> Result<Option<SyncDeviceRecord>, CoreError> {
    let row = conn
        .query_row(
            "SELECT device_id, device_name, device_type, token_hash, allowed_vaults_json, last_seen_at, last_sync_hlc, revoked
             FROM ferro_sync_devices
             WHERE token_hash = ?1",
            [token_hash],
            |row| {
                let vaults_raw: String = row.get(4)?;
                let allowed_vault_ids: Vec<String> = serde_json::from_str(&vaults_raw).unwrap_or_default();
                Ok(SyncDeviceRecord {
                    device_id: row.get(0)?,
                    device_name: row.get(1)?,
                    device_type: row.get(2)?,
                    token_hash: row.get(3)?,
                    allowed_vault_ids,
                    last_seen_at: row.get(5)?,
                    last_sync_hlc: row.get(6)?,
                    revoked: row.get::<_, i64>(7)? != 0,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn update_sync_device_vaults(conn: &Connection, device_id: &str, allowed_vault_ids: &[String]) -> Result<bool, CoreError> {
    let vaults_json = serde_json::to_string(allowed_vault_ids).unwrap_or_else(|_| "[]".to_string());
    let changed = conn.execute(
        "UPDATE ferro_sync_devices SET allowed_vaults_json = ?2 WHERE device_id = ?1",
        params![device_id, vaults_json],
    )?;
    Ok(changed > 0)
}

pub fn touch_sync_device(conn: &Connection, device_id: &str, last_seen_at: i64, last_sync_hlc: Option<&str>) -> Result<(), CoreError> {
    if let Some(hlc) = last_sync_hlc.filter(|s| !s.is_empty()) {
        conn.execute(
            "UPDATE ferro_sync_devices
             SET last_seen_at = ?2,
                 last_sync_hlc = CASE WHEN ?3 > last_sync_hlc THEN ?3 ELSE last_sync_hlc END
             WHERE device_id = ?1",
            params![device_id, last_seen_at, hlc],
        )?;
    } else {
        conn.execute(
            "UPDATE ferro_sync_devices SET last_seen_at = ?2 WHERE device_id = ?1",
            params![device_id, last_seen_at],
        )?;
    }
    Ok(())
}

pub fn revoke_sync_device(conn: &Connection, device_id: &str) -> Result<bool, CoreError> {
    let changed = conn.execute(
        "UPDATE ferro_sync_devices SET revoked = 1 WHERE device_id = ?1",
        [device_id],
    )?;
    Ok(changed > 0)
}
