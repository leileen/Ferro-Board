use ferro_core::CoreError;

pub mod agent_feed;
pub mod ai;
pub mod automations;
pub mod companion;
pub mod connectors;
pub mod custom_fields;
pub mod cycles;
pub mod docs;
pub mod gantt;
pub mod git;
pub mod graph;
pub mod images;
pub mod insights;
pub mod lan_sync;
pub mod links;
pub mod local_ai;
pub mod mcp;
pub mod mission_control;
pub mod projects;
pub mod recurrence;
pub mod saved_views;
pub mod search;
pub mod sync;
pub mod system;
pub mod table;
pub mod tasks;
pub mod templates;
pub mod time;
pub mod timeblocks;
pub mod transfer;
pub mod vaults;
pub mod whiteboard;
pub mod widget;

pub(crate) fn map_err(err: CoreError) -> String {
    err.to_string()
}
