//! Cleanup execution and quarantine commands: the only commands that change files.
//!
//! `cleanup_run` moves items the user approved from a preview into quarantine; the
//! executor re-checks every item before moving it and writes audit records first.

use sentinel_quarantine::set::QuarantineSet;
use sentinel_quarantine::{Context, Manifest, ManifestEntry};
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::{CommandError, ErrorKind};
use crate::db::now_ms;
use crate::{AppState, audit};
pub(crate) use sentinel_engine::ops::{
    CleanupRunResponse, GainMeter, KEY_PURGE_PAUSED, MAX_ITEMS, db_sink, project_paths,
    project_provider, purge_expired_in_background, run, run_with,
};

pub(crate) fn quarantine(state: &AppState) -> Result<QuarantineSet, CommandError> {
    state.quarantine.clone().ok_or_else(|| {
        CommandError::new(
            ErrorKind::System,
            "There is no quarantine folder for this account, so nothing can be moved.",
        )
    })
}

/// Move items approved from a preview into quarantine.
#[tauri::command]
pub(crate) async fn cleanup_run(
    state: State<'_, AppState>,
    provider: String,
    approved: Vec<String>,
) -> Result<CleanupRunResponse, CommandError> {
    let q = quarantine(&state)?;
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    let meter = GainMeter::start(&approved);
    let mut res = tauri::async_runtime::spawn_blocking(move || {
        run(&q, &policy, &db, &user, &provider, &approved)
    })
    .await
    .map_err(|e| CommandError::internal("moving items to quarantine", e))??;
    res.free_gained_bytes = meter.finish();
    Ok(res)
}

/// Move approved rebuildable folders of inactive projects into quarantine. The project
/// list is re-inspected from disk now; the executor re-checks every folder.
#[tauri::command]
pub(crate) async fn project_cleanup_run(
    state: State<'_, AppState>,
    projects: Vec<String>,
    approved: Vec<String>,
    provider: Option<String>,
) -> Result<CleanupRunResponse, CommandError> {
    let q = quarantine(&state)?;
    let paths = project_paths(&projects)?;
    if approved.is_empty() || approved.len() > MAX_ITEMS {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            "Choose between 1 and 10,000 items to move.",
        ));
    }
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    let meter = GainMeter::start(&approved);
    let mut res = tauri::async_runtime::spawn_blocking(move || {
        let provider = project_provider(
            provider.as_deref(),
            &paths,
            now_ms(),
            crate::prefs::idle_days(&db),
        )?;
        run_with(&q, &policy, &db, &user, provider.as_ref(), &approved)
    })
    .await
    .map_err(|e| CommandError::internal("moving project folders to quarantine", e))??;
    res.free_gained_bytes = meter.finish();
    Ok(res)
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuarantineContents {
    pub root: String,
    /// Expired items are not being deleted because the clock reads earlier than it did.
    pub purge_paused: bool,
    /// Newest first.
    pub operations: Vec<Manifest>,
    /// Operation folders whose record could not be read.
    pub problems: Vec<String>,
}

#[tauri::command]
pub(crate) fn quarantine_contents(
    state: State<'_, AppState>,
) -> Result<QuarantineContents, CommandError> {
    let db = state.db.clone();
    let set = quarantine(&state)?;
    let mut operations = Vec::new();
    let mut problems = Vec::new();
    for q in set.existing() {
        match q.operations() {
            Ok((ops, probs)) => {
                operations.extend(ops);
                problems.extend(probs);
            }
            Err(e) => problems.push(format!("{}: {e}", q.root().display())),
        }
    }
    operations.sort_by_key(|m| std::cmp::Reverse(m.created_at_ms));
    let root = set
        .profile()
        .map(|q| q.root().display().to_string())
        .unwrap_or_default();
    let purge_paused = db
        .lock()
        .setting(KEY_PURGE_PAUSED)
        .ok()
        .flatten()
        .is_some_and(|v| v == "1");
    Ok(QuarantineContents {
        root,
        purge_paused,
        operations,
        problems,
    })
}

/// Put one quarantined item back. Never overwrites.
#[tauri::command]
pub(crate) async fn quarantine_restore(
    state: State<'_, AppState>,
    operation_id: String,
    index: u32,
) -> Result<ManifestEntry, CommandError> {
    let set = quarantine(&state)?;
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let q = set.holding(&operation_id).ok_or_else(|| {
            CommandError::new(
                ErrorKind::NotFound,
                "That cleanup is no longer in quarantine.",
            )
        })?;
        let op = audit::new_operation_id();
        let ctx = Context {
            operation_id: &op,
            user: &user,
            now_ms: now_ms(),
        };
        q.restore(&policy, &operation_id, index, &ctx, &mut db_sink(&db))
            .map_err(CommandError::from)
    })
    .await
    .map_err(|e| CommandError::internal("restoring from quarantine", e))?
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PurgeResponse {
    #[ts(type = "number")]
    pub entries_purged: u32,
    #[ts(type = "number")]
    pub bytes_purged: u64,
    /// Change in free space on the drive, measured before and after.
    #[ts(type = "number | null")]
    pub free_gained_bytes: Option<i64>,
    pub errors: Vec<String>,
}

/// Delete one quarantined operation now, ahead of its 14 days. Asks for the typed word like any
/// other immediate deletion, because it cannot be undone.
#[tauri::command]
pub(crate) async fn quarantine_purge(
    state: State<'_, AppState>,
    operation_id: String,
    confirmation: String,
) -> Result<PurgeResponse, CommandError> {
    super::delete::check_request(std::slice::from_ref(&operation_id), &confirmation)?;
    let set = quarantine(&state)?;
    let (db, user) = (state.db.clone(), state.user.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let q = set.holding(&operation_id).ok_or_else(|| {
            CommandError::new(
                ErrorKind::NotFound,
                "That cleanup is no longer in quarantine.",
            )
        })?;
        let meter = GainMeter::start(&[q.root().display().to_string()]);
        let op = audit::new_operation_id();
        let ctx = Context {
            operation_id: &op,
            user: &user,
            now_ms: now_ms(),
        };
        let r = q.purge_operation(&ctx, &mut db_sink(&db), &operation_id)?;
        Ok(PurgeResponse {
            entries_purged: r.entries_purged,
            bytes_purged: r.bytes_purged,
            free_gained_bytes: meter.finish(),
            errors: r.errors,
        })
    })
    .await
    .map_err(|e| CommandError::internal("deleting from quarantine", e))?
}
