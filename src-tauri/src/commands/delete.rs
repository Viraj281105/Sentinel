//! Immediate deletion of rebuildable output (ADR 0002).
//!
//! Only cleanup types that say their output is rebuildable can be deleted at once, and only
//! when the person typed the confirmation word for this run. Everything else goes through
//! quarantine. The executor re-checks every item and writes the audit record first.

use tauri::State;

use super::error::{CommandError, ErrorKind};
use crate::AppState;
use crate::db::now_ms;
pub(crate) use sentinel_engine::ops::{
    DeleteRunResponse, GainMeter, check_request, project_paths, project_provider, run_delete,
};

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
