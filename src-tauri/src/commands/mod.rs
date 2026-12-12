//! Typed IPC commands. Each command is a thin wrapper over a plain function that is
//! unit-tested without a running Tauri app. Types shared with the frontend derive
//! `ts_rs::TS`; `cargo test -p sentinel-app` regenerates `src/bindings`.
//!
//! Commands are registered by full module path because `#[tauri::command]` generates
//! companion items that re-exports do not carry.

pub(crate) mod activity;
pub(crate) mod cleanup;
pub(crate) mod containers;
pub(crate) mod delete;
pub(crate) use sentinel_engine::error;
pub(crate) mod history;
pub(crate) mod plugins;
pub(crate) mod prefs;
pub(crate) mod projects;
pub(crate) mod quarantine;
pub(crate) mod query;
pub(crate) mod recovery;
pub(crate) mod safety;
pub(crate) mod scan;
pub(crate) mod software;
pub(crate) mod storage;
pub(crate) mod system;
