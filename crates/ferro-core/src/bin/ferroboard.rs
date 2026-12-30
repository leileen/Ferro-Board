//! `ferroboard`: CLI and MCP server for Ferro Board / OpenBoard stores.

use std::process::ExitCode;

fn main() -> ExitCode {
    let status = ferro_core::cli::run(std::env::args().skip(1).collect());
    ExitCode::from(u8::try_from(status).unwrap_or(1))
}
