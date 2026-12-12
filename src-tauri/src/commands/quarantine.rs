//! Cleanup execution and quarantine commands: the only commands that change files.
//!
//! `cleanup_run` moves items the user approved from a preview into quarantine; the
//! executor re-checks every item before moving it and writes audit records first.

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::providers::ProjectArtifacts;
use sentinel_quarantine::{Context, Manifest, ManifestEntry, Quarantine, QuarantineError};
use sentinel_safety::Policy;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::{CommandError, ErrorKind};
use crate::db::{Db, now_ms};
use crate::{AppState, audit};

/// Most items one operation may move; far above any real preview.
pub(crate) const MAX_ITEMS: usize = 10_000;

impl From<QuarantineError> for CommandError {
    fn from(err: QuarantineError) -> Self {
        let kind = match err {
            QuarantineError::Refused(_) => ErrorKind::Refused,
            QuarantineError::NotFound(_) => ErrorKind::NotFound,
            _ => ErrorKind::System,
        };
        CommandError::new(kind, err.to_string())
    }
}

pub(crate) fn quarantine(state: &AppState) -> Result<Quarantine, CommandError> {
    state.quarantine.clone().ok_or_else(|| {
        CommandError::new(
            ErrorKind::System,
            "There is no quarantine folder for this account, so nothing can be moved.",
        )
    })
}

fn db_sink(db: &Db) -> impl FnMut(sentinel_store::NewAuditRecord) -> Result<i64, String> + '_ {
    move |r| audit::record(db, &r).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CleanupRunResponse {
    pub operation_id: String,
    pub manifest: Manifest,
    /// Change in free space on the drives involved, measured before and after the run.
    /// Quarantine is a move, so this is normally about zero; it is not the size of what moved.
    #[ts(type = "number | null")]
    pub free_gained_bytes: Option<i64>,
}

/// Free space on the drives that hold the given paths, measured now.
pub(crate) struct GainMeter {
    roots: Vec<String>,
    before: Option<u64>,
}

fn drive_roots(paths: &[String]) -> Vec<String> {
    let mut roots: Vec<String> = paths
        .iter()
        .filter_map(|p| {
            let b = p.as_bytes();
            (b.len() >= 2 && b[1] == b':' && b[0].is_ascii_alphabetic())
                .then(|| format!("{}:\\", (b[0] as char).to_ascii_uppercase()))
        })
        .collect();
    roots.sort();
    roots.dedup();
    roots
}

fn total_free(roots: &[String]) -> Option<u64> {
    roots
        .iter()
        .map(|r| sentinel_scanner::drives::free_bytes(r))
        .sum::<Option<u64>>()
}

impl GainMeter {
    pub(crate) fn start(paths: &[String]) -> Self {
        let roots = drive_roots(paths);
        let before = total_free(&roots);
        Self { roots, before }
    }

    pub(crate) fn finish(self) -> Option<i64> {
        let after = total_free(&self.roots)?;
        let before = self.before?;
        Some(i64::try_from(after).ok()? - i64::try_from(before).ok()?)
    }
}

fn run(
    q: &Quarantine,
    policy: &Policy,
    db: &Db,
    user: &str,
    provider_id: &str,
    approved: &[String],
) -> Result<CleanupRunResponse, CommandError> {
    if approved.is_empty() || approved.len() > MAX_ITEMS {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            "Choose between 1 and 10,000 items to move.",
        ));
    }
    let all = crate::plugins::all_providers(db);
    let provider = all
        .iter()
        .find(|p| p.info().id == provider_id)
        .ok_or_else(|| {
            CommandError::new(
                ErrorKind::NotFound,
                format!("There is no cleanup type called {provider_id}."),
            )
        })?;
    run_with(q, policy, db, user, provider.as_ref(), approved)
}

pub(crate) fn run_with(
    q: &Quarantine,
    policy: &Policy,
    db: &Db,
    user: &str,
    provider: &dyn CleanupProvider,
    approved: &[String],
) -> Result<CleanupRunResponse, CommandError> {
    let paths: Vec<std::path::PathBuf> = approved.iter().map(std::path::PathBuf::from).collect();
    let operation_id = audit::new_operation_id();
    let ctx = Context {
        operation_id: &operation_id,
        user,
        now_ms: now_ms(),
    };
    let manifest = q.quarantine(policy, provider, &paths, &ctx, &mut db_sink(db))?;
    Ok(CleanupRunResponse {
        operation_id,
        manifest,
        free_gained_bytes: None,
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

/// Most projects one request may name.
pub(crate) const MAX_PROJECTS: usize = 1_000;

pub(crate) fn project_paths(projects: &[String]) -> Result<Vec<std::path::PathBuf>, CommandError> {
    if projects.is_empty() || projects.len() > MAX_PROJECTS {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            "Choose between 1 and 1,000 projects.",
        ));
    }
    Ok(projects.iter().map(std::path::PathBuf::from).collect())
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
    /// Newest first.
    pub operations: Vec<Manifest>,
    /// Operation folders whose record could not be read.
    pub problems: Vec<String>,
}

#[tauri::command]
pub(crate) fn quarantine_contents(
    state: State<'_, AppState>,
) -> Result<QuarantineContents, CommandError> {
    let q = quarantine(&state)?;
    let (operations, problems) = q.operations()?;
    Ok(QuarantineContents {
        root: q.root().display().to_string(),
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
    let q = quarantine(&state)?;
    let (policy, db, user) = (state.policy.clone(), state.db.clone(), state.user.clone());
    tauri::async_runtime::spawn_blocking(move || {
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

/// Remove expired quarantine operations. Runs once in the background at startup.
pub(crate) fn purge_expired_in_background(q: Quarantine, db: Db, user: String) {
    let spawned = std::thread::Builder::new()
        .name("sentinel-quarantine-purge".into())
        .spawn(move || {
            let op = audit::new_operation_id();
            let ctx = Context {
                operation_id: &op,
                user: &user,
                now_ms: now_ms(),
            };
            match q.purge_expired(&ctx, &mut db_sink(&db)) {
                Ok(r) => tracing::info!(
                    operations = r.operations_purged,
                    entries = r.entries_purged,
                    bytes = r.bytes_purged,
                    errors = r.errors.len(),
                    "expired quarantine purged"
                ),
                Err(e) => tracing::error!(error = %e, "quarantine purge failed"),
            }
        });
    if let Err(e) = spawned {
        tracing::error!(error = %e, "could not start quarantine purge");
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn rejects_empty_oversized_and_unknown_requests_before_touching_anything() {
        let dir = tempfile::tempdir().unwrap();
        let q = Quarantine::at(dir.path().join("q"));
        let db = Db::in_memory();
        let policy = Policy::new(sentinel_safety::ProtectedSet::new());
        let err = run(&q, &policy, &db, "t", "user-temp", &[]).unwrap_err();
        assert_eq!(err.kind, ErrorKind::InvalidInput);
        let many = vec!["x".to_owned(); MAX_ITEMS + 1];
        assert_eq!(
            run(&q, &policy, &db, "t", "user-temp", &many)
                .unwrap_err()
                .kind,
            ErrorKind::InvalidInput
        );
        let err = run(&q, &policy, &db, "t", "nope", &["x".into()]).unwrap_err();
        assert_eq!(err.kind, ErrorKind::NotFound);
        assert!(!dir.path().join("q").exists());
        assert!(db.lock().audit_records(10, None).unwrap().is_empty());
    }

    #[test]
    fn records_started_and_outcome_for_a_run_that_moves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let q = Quarantine::at(dir.path().join("q"));
        let db = Db::in_memory();
        let policy = Policy::new(sentinel_safety::ProtectedSet::new());
        // Not inside the user-temp provider's folder: skipped, never touched.
        let outside = dir.path().join("keep.txt");
        std::fs::write(&outside, b"x").unwrap();
        let r = run(
            &q,
            &policy,
            &db,
            "tester",
            "user-temp",
            &[outside.display().to_string()],
        )
        .unwrap();
        assert!(matches!(
            r.manifest.entries[0].status,
            sentinel_quarantine::EntryStatus::Skipped { .. }
        ));
        assert!(outside.exists());
        let recs = db.lock().audit_records(10, None).unwrap();
        assert_eq!(recs.len(), 2);
        assert_eq!(recs[1].outcome, sentinel_store::Outcome::Started);
        assert_eq!(recs[0].outcome, sentinel_store::Outcome::NoChanges);
        assert_eq!(recs[0].user, "tester");
    }
}

/// Build one of the project-based cleanup types for `paths`, re-inspecting them now.
pub(crate) fn project_provider(
    id: Option<&str>,
    paths: &[std::path::PathBuf],
    now_ms: i64,
    idle_days: u32,
) -> Result<Box<dyn CleanupProvider>, CommandError> {
    match id.unwrap_or("project-artifacts") {
        "project-artifacts" => Ok(Box::new(ProjectArtifacts::for_projects_idle(
            paths, now_ms, idle_days,
        ))),
        "cargo-incremental" => Ok(Box::new(
            sentinel_cleanup::providers::CargoIncremental::for_projects(paths, idle_days),
        )),
        other => Err(CommandError::new(
            ErrorKind::NotFound,
            format!("There is no project cleanup type called {other}."),
        )),
    }
}
