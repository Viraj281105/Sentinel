//! Immediate deletion of rebuildable output (ADR 0002).
//!
//! Only cleanup types that say their output is rebuildable can be deleted at once, and only
//! when the person typed the confirmation word for this run. Everything else goes through
//! quarantine. The executor re-checks every item and writes the audit record first.

use sentinel_cleanup::CleanupProvider;
use sentinel_delete::{DeleteError, DeleteReport, delete_now};
use sentinel_quarantine::Context;
use sentinel_safety::Policy;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::{CommandError, ErrorKind};
use super::quarantine::{GainMeter, MAX_ITEMS, project_paths, project_provider};
use crate::db::{Db, now_ms};
use crate::{AppState, audit};

/// What the person must type to delete at once.
pub(crate) const CONFIRMATION_WORD: &str = "DELETE";

impl From<DeleteError> for CommandError {
    fn from(err: DeleteError) -> Self {
        let kind = match err {
            DeleteError::NotRebuildable(_) => ErrorKind::Refused,
            DeleteError::AuditUnavailable(_) => ErrorKind::System,
        };
        CommandError::new(kind, err.to_string())
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeleteRunResponse {
    pub operation_id: String,
    pub report: DeleteReport,
    /// Change in free space on the drives involved, measured before and after.
    #[ts(type = "number | null")]
    pub free_gained_bytes: Option<i64>,
}

pub(crate) fn check_request(approved: &[String], confirmation: &str) -> Result<(), CommandError> {
    if confirmation != CONFIRMATION_WORD {
        return Err(CommandError::new(
            ErrorKind::Refused,
            format!("Type {CONFIRMATION_WORD} to confirm. Nothing was deleted."),
        ));
    }
    if approved.is_empty() || approved.len() > MAX_ITEMS {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            "Choose between 1 and 10,000 items to delete.",
        ));
    }
    Ok(())
}

pub(crate) fn run_delete(
    policy: &Policy,
    db: &Db,
    user: &str,
    provider: &dyn CleanupProvider,
    approved: &[String],
) -> Result<(String, DeleteReport), CommandError> {
    let paths: Vec<std::path::PathBuf> = approved.iter().map(std::path::PathBuf::from).collect();
    let operation_id = audit::new_operation_id();
    let ctx = Context {
        operation_id: &operation_id,
        user,
        now_ms: now_ms(),
    };
    let mut sink = |r| audit::record(db, &r).map_err(|e| e.to_string());
    let report = delete_now(policy, provider, &paths, &ctx, &mut sink)?;
    Ok((operation_id, report))
}

/// Delete approved items of one rebuildable cleanup type now.
#[tauri::command]
pub(crate) async fn cleanup_delete_run(
    state: State<'_, AppState>,
    provider: String,
    approved: Vec<String>,
    confirmation: String,
) -> Result<DeleteRunResponse, CommandError> {
    check_request(&approved, &confirmation)?;
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    let meter = GainMeter::start(&approved);
    let (operation_id, report) = tauri::async_runtime::spawn_blocking(move || {
        let all = crate::plugins::all_providers(&db);
        let p = all
            .iter()
            .find(|p| p.info().id == provider)
            .ok_or_else(|| {
                CommandError::new(
                    ErrorKind::NotFound,
                    format!("There is no cleanup type called {provider}."),
                )
            })?;
        run_delete(&policy, &db, &user, p.as_ref(), &approved)
    })
    .await
    .map_err(|e| CommandError::internal("deleting items", e))??;
    Ok(DeleteRunResponse {
        operation_id,
        report,
        free_gained_bytes: meter.finish(),
    })
}

/// Delete approved rebuildable folders of inactive projects now. The project list is
/// re-inspected from disk; the executor re-checks every folder.
#[tauri::command]
pub(crate) async fn project_delete_run(
    state: State<'_, AppState>,
    projects: Vec<String>,
    approved: Vec<String>,
    confirmation: String,
    provider: Option<String>,
) -> Result<DeleteRunResponse, CommandError> {
    check_request(&approved, &confirmation)?;
    let paths = project_paths(&projects)?;
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    let meter = GainMeter::start(&approved);
    let (operation_id, report) = tauri::async_runtime::spawn_blocking(move || {
        let provider = project_provider(
            provider.as_deref(),
            &paths,
            now_ms(),
            crate::prefs::idle_days(&db),
        )?;
        run_delete(&policy, &db, &user, provider.as_ref(), &approved)
    })
    .await
    .map_err(|e| CommandError::internal("deleting project folders", e))??;
    Ok(DeleteRunResponse {
        operation_id,
        report,
        free_gained_bytes: meter.finish(),
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn wrong_confirmation_is_refused_before_anything_happens() {
        let e = check_request(&["C:\\x".into()], "delete").unwrap_err();
        assert_eq!(e.kind, ErrorKind::Refused);
        let e = check_request(&["C:\\x".into()], "").unwrap_err();
        assert_eq!(e.kind, ErrorKind::Refused);
    }

    #[test]
    fn right_word_and_a_sensible_count_pass() {
        assert!(check_request(&["C:\\x".into()], "DELETE").is_ok());
        assert_eq!(
            check_request(&[], "DELETE").unwrap_err().kind,
            ErrorKind::InvalidInput
        );
    }
}

/// Windows Recycle Bin contents for one local drive (read-only).
#[tauri::command]
pub(crate) fn recycle_bin_status(
    drive: String,
) -> Result<crate::recycle::BinContents, CommandError> {
    crate::recycle::status(&crate::recycle::SystemBinEmptier, &drive)
}

/// Empty one drive's Recycle Bin after a typed confirmation. Cannot be undone.
#[tauri::command]
pub(crate) async fn recycle_bin_empty(
    state: State<'_, AppState>,
    drive: String,
    confirmation: String,
) -> Result<crate::recycle::BinContents, CommandError> {
    let (db, user) = (state.db.clone(), state.user.clone());
    tauri::async_runtime::spawn_blocking(move || {
        crate::recycle::empty_bin(
            &crate::recycle::SystemBinEmptier,
            &db,
            &user,
            &drive,
            &confirmation,
        )
    })
    .await
    .map_err(|e| CommandError::internal("emptying the Recycle Bin", e))?
}
