#[cfg(feature = "uniffi")]
uniffi::setup_scaffolding!();

pub mod agent;
mod apply;
mod attachments;
pub mod cli;
mod clock;
pub mod connector;
mod db;
mod discard;
mod error;
pub mod events;
pub mod extensions;
mod external_import;
mod feed;
pub mod ffi;
mod git;
mod model;
mod restore;
mod search;
mod store;
mod transfer;

pub use apply::{Refusal as ApplyRefusal, Summary as ApplySummary};
pub use attachments::AttachmentCopies;
pub use error::CoreError;
pub use events::{DomainEventBus, FerroDomainEvent};
pub use extensions::{
    AgentTelemetryEntry, AppCategoryUsage, CustomFieldDef, CustomFieldType, CustomFieldValue,
    FieldAdapter, FocusTelemetryRecord, FocusTelemetrySummary, GitLinkConfig, TaskSchedule,
};
pub use external_import::{
    ExternalImportFormat, ExternalImportPreview, ExternalImportPreviewRow, ExternalImportResult,
    execute_external_import, preview_external_import,
};
pub use git::{CommitDetails, GitCommit};
pub use model::{
    AgentSession, Attachment, Cycle, ItemLink, Lane, LinkKind, Module, NewProject, OutsideLink, Pin, PinKind, Priority,
    Project, SwimlaneMove, TaskChange, TaskItem, TaskKind, TaskLabel, TaskStatus, ThemeMode, TimeEntry,
};
pub use search::SearchResults;
pub use store::ProjectStore;
pub use transfer::{BundleSummary, ImportMode, ImportSummary};

/// The `ferroboard` command, for the app's executable when it starts under that name.
#[cfg_attr(feature = "uniffi", uniffi::export)]
pub fn run_command_line(arguments: Vec<String>) -> i32 {
    cli::run(arguments)
}
