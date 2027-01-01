use ferro_core::CoreError;

pub mod agent_feed;
pub mod automations;
pub mod companion;
pub mod connectors;
pub mod custom_fields;
pub mod cycles;
pub mod gantt;
pub mod git;
pub mod graph;
pub mod images;
pub mod insights;
pub mod links;
pub mod local_ai;
pub mod mcp;
pub mod projects;
pub mod recurrence;
pub mod saved_views;
pub mod search;
pub mod sync;
pub mod system;
pub mod tasks;
pub mod templates;
pub mod time;
pub mod timeblocks;
pub mod transfer;
pub mod widget;

pub(crate) fn map_err(err: CoreError) -> String {
    err.to_string()
}
