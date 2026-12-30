use ferro_core::CoreError;

pub mod connectors;
pub mod cycles;
pub mod git;
pub mod projects;
pub mod system;
pub mod tasks;
pub mod time;
pub mod transfer;

pub(crate) fn map_err(err: CoreError) -> String {
    err.to_string()
}
