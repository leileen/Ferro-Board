use ferro_core::CoreError;

pub mod agent_feed;
pub mod connectors;
pub mod cycles;
pub mod git;
pub mod insights;
pub mod links;
pub mod local_ai;
pub mod mcp;
pub mod projects;
pub mod recurrence;
pub mod system;
pub mod tasks;
pub mod templates;
pub mod time;
pub mod transfer;

pub(crate) fn map_err(err: CoreError) -> String {
    err.to_string()
}
