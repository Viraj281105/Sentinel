//! Cleanup execution shared by the Sentinel window and the command line.
//!
//! Everything here is free of the window toolkit: it moves items into quarantine, deletes
//! rebuildable output and purges expired quarantine, each through the same safety checks and
//! with the audit record written first.

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::providers::ProjectArtifacts;
use sentinel_delete::{DeleteError, DeleteReport, delete_now};
use sentinel_quarantine::set::QuarantineSet;
use sentinel_quarantine::{Context, Manifest, Quarantine, QuarantineError};
use sentinel_safety::Policy;
use serde::Serialize;
use ts_rs::TS;

use crate::audit;
use crate::db::{Db, now_ms};
use crate::error::{CommandError, ErrorKind};
use crate::guard::{Busy, DEFAULT_WAIT, MutationGuard};

impl From<Busy> for CommandError {
    fn from(b: Busy) -> Self {
        CommandError::new(ErrorKind::Refused, b.to_string())
    }
}

/// Most items one operation may move; far above any real preview.
pub const MAX_ITEMS: usize = 10_000;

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

pub fn db_sink(db: &Db) -> impl FnMut(sentinel_store::NewAuditRecord) -> Result<i64, String> + '_ {
    move |r| audit::record(db, &r).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CleanupRunResponse {
    pub operation_id: String,
    pub manifest: Manifest,
    /// Items on other drives are moved by their own operation, into that drive's quarantine.
    /// Their records are here; the first drive's is `manifest`.
    pub other_operations: Vec<Manifest>,
    /// Change in free space on the drives involved, measured before and after the run.
    /// Quarantine is a move, so this is normally about zero; it is not the size of what moved.
    #[ts(type = "number | null")]
    pub free_gained_bytes: Option<i64>,
}

/// Free space on the drives that hold the given paths, measured now.
pub struct GainMeter {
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
    pub fn start(paths: &[String]) -> Self {
        let roots = drive_roots(paths);
        let before = total_free(&roots);
        Self { roots, before }
    }

    pub fn finish(self) -> Option<i64> {
        let after = total_free(&self.roots)?;
        let before = self.before?;
        Some(i64::try_from(after).ok()? - i64::try_from(before).ok()?)
    }
}

pub fn run(
    q: &QuarantineSet,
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

pub fn run_with(
    q: &QuarantineSet,
    policy: &Policy,
    db: &Db,
    user: &str,
    provider: &dyn CleanupProvider,
    approved: &[String],
) -> Result<CleanupRunResponse, CommandError> {
    let _one_change_at_a_time = MutationGuard::acquire(DEFAULT_WAIT)?;
    let paths: Vec<std::path::PathBuf> = approved.iter().map(std::path::PathBuf::from).collect();
    // One operation per drive: a move is a rename and cannot cross drives.
    let mut groups: Vec<(Quarantine, Vec<std::path::PathBuf>)> = Vec::new();
    for p in paths {
        let Some(target) = q.for_path(&p) else {
            return Err(CommandError::new(
                ErrorKind::System,
                format!(
                    "There is no quarantine folder for {}, so it was not moved.",
                    p.display()
                ),
            ));
        };
        match groups.iter_mut().find(|(g, _)| g.root() == target.root()) {
            Some((_, list)) => list.push(p),
            None => groups.push((target, vec![p])),
        }
    }
    let mut done: Vec<(String, Manifest)> = Vec::new();
    for (target, list) in groups {
        let operation_id = audit::new_operation_id();
        let ctx = Context {
            operation_id: &operation_id,
            user,
            now_ms: now_ms(),
        };
        match target.quarantine(policy, provider, &list, &ctx, &mut db_sink(db)) {
            Ok(manifest) => done.push((operation_id, manifest)),
            // What an earlier drive already moved is recorded and restorable, so report
            // that rather than hide it behind this drive's error.
            Err(e) if done.is_empty() => return Err(e.into()),
            Err(e) => tracing::warn!(error = %e, "one drive's part of a cleanup failed"),
        }
    }
    let mut done = done.into_iter();
    let (operation_id, manifest) = done
        .next()
        .ok_or_else(|| CommandError::new(ErrorKind::InvalidInput, "There was nothing to move."))?;
    Ok(CleanupRunResponse {
        operation_id,
        manifest,
        other_operations: done.map(|(_, m)| m).collect(),
        free_gained_bytes: None,
    })
}

/// Most projects one request may name.
pub const MAX_PROJECTS: usize = 1_000;

pub fn project_paths(projects: &[String]) -> Result<Vec<std::path::PathBuf>, CommandError> {
    if projects.is_empty() || projects.len() > MAX_PROJECTS {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            "Choose between 1 and 1,000 projects.",
        ));
    }
    Ok(projects.iter().map(std::path::PathBuf::from).collect())
}

pub const KEY_LAST_SEEN: &str = "quarantine.lastSeenMs";
pub const KEY_PURGE_PAUSED: &str = "quarantine.purgePaused";

/// How often expired quarantine items are looked for while Sentinel is running.
const PURGE_EVERY: std::time::Duration = std::time::Duration::from_secs(60 * 60);

/// What one purge round decided.
#[derive(Debug, PartialEq, Eq)]
pub enum PurgeRound {
    /// The clock is believable; expired items were handled.
    Ran,
    /// The clock reads earlier than it did, so nothing was deleted.
    ClockSuspect,
}

/// One round: delete expired items unless the clock cannot be trusted, and remember the time.
///
/// If the clock reads more than a day before the latest time recorded here it has been set back
/// or is wrong, and nothing is deleted until it catches up; the Quarantine page says so.
pub fn purge_round(set: &QuarantineSet, db: &Db, user: &str, now: i64) -> PurgeRound {
    let last_seen = db
        .lock()
        .setting(KEY_LAST_SEEN)
        .ok()
        .flatten()
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(i64::MIN);
    let plausible =
        last_seen == i64::MIN || sentinel_quarantine::clock_is_plausible(now, last_seen);
    {
        let store = db.lock();
        let _ = store.set_setting(KEY_PURGE_PAUSED, if plausible { "0" } else { "1" });
        if plausible {
            let _ = store.set_setting(KEY_LAST_SEEN, &now.max(last_seen).to_string());
        }
    }
    if !plausible {
        tracing::warn!("the clock reads earlier than before; expired quarantine items were kept");
        return PurgeRound::ClockSuspect;
    }
    let op = audit::new_operation_id();
    let ctx = Context {
        operation_id: &op,
        user,
        now_ms: now,
    };
    for q in set.existing() {
        match q.purge_expired(&ctx, &mut db_sink(db)) {
            Ok(r) => tracing::info!(
                root = %q.root().display(),
                operations = r.operations_purged,
                entries = r.entries_purged,
                bytes = r.bytes_purged,
                errors = r.errors.len(),
                "expired quarantine purged"
            ),
            Err(e) => tracing::error!(error = %e, "quarantine purge failed"),
        }
    }
    PurgeRound::Ran
}

/// Purge once at startup and then every hour while Sentinel runs, so expired items do not wait
/// for the next launch.
pub fn purge_expired_in_background(set: QuarantineSet, db: Db, user: String) {
    let spawned = std::thread::Builder::new()
        .name("sentinel-quarantine-purge".into())
        .spawn(move || {
            loop {
                purge_round(&set, &db, &user, now_ms());
                std::thread::sleep(PURGE_EVERY);
            }
        });
    if let Err(e) = spawned {
        tracing::error!(error = %e, "could not start quarantine purge");
    }
}

/// Build one of the project-based cleanup types for `paths`, re-inspecting them now.
pub fn project_provider(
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

/// What the person must type to delete at once.
pub const CONFIRMATION_WORD: &str = "DELETE";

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

pub fn check_request(approved: &[String], confirmation: &str) -> Result<(), CommandError> {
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

pub fn run_delete(
    policy: &Policy,
    db: &Db,
    user: &str,
    provider: &dyn CleanupProvider,
    approved: &[String],
) -> Result<(String, DeleteReport), CommandError> {
    let _one_change_at_a_time = MutationGuard::acquire(DEFAULT_WAIT)?;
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

/// The key that seals manifests in drive-root quarantines: made once, kept in the database.
pub fn seal_key(db: &Db) -> Result<Vec<u8>, String> {
    const KEY: &str = "quarantine.sealKey";
    let store = db.lock();
    if let Some(hex) = store.setting(KEY).map_err(|e| e.to_string())? {
        let bytes: Option<Vec<u8>> = (0..hex.len() / 2)
            .map(|i| u8::from_str_radix(hex.get(i * 2..i * 2 + 2)?, 16).ok())
            .collect();
        if let Some(b) = bytes.filter(|b| b.len() == 32) {
            return Ok(b);
        }
    }
    let key = sentinel_quarantine::seal::new_key()?;
    let hex: String = key.iter().map(|b| format!("{b:02x}")).collect();
    store.set_setting(KEY, &hex).map_err(|e| e.to_string())?;
    Ok(key)
}

/// A dry run of the cleanup type called `id`. Reads folder listings and dates only.
pub fn run_preview(
    all: &[Box<dyn CleanupProvider>],
    policy: &Policy,
    id: &str,
) -> Result<sentinel_cleanup::Preview, CommandError> {
    let p = all.iter().find(|p| p.info().id == id).ok_or_else(|| {
        CommandError::new(
            ErrorKind::NotFound,
            format!("There is no cleanup type called {id}."),
        )
    })?;
    Ok(sentinel_cleanup::preview(
        p.as_ref(),
        policy,
        now_ms(),
        sentinel_cleanup::PreviewLimits::default(),
        &std::sync::atomic::AtomicBool::new(false),
    ))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn rejects_empty_oversized_and_unknown_requests_before_touching_anything() {
        let dir = tempfile::tempdir().unwrap();
        let q =
            sentinel_quarantine::set::QuarantineSet::single(Quarantine::at(dir.path().join("q")));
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
    fn purge_round_deletes_nothing_when_the_clock_went_back_and_resumes_after() {
        let dir = tempfile::tempdir().unwrap();
        let set =
            sentinel_quarantine::set::QuarantineSet::single(Quarantine::at(dir.path().join("q")));
        let db = Db::in_memory();
        let day = 86_400_000_i64;
        let t = 1_800_000_000_000_i64;
        assert_eq!(purge_round(&set, &db, "u", t), PurgeRound::Ran);
        assert_eq!(
            db.lock().setting(KEY_PURGE_PAUSED).unwrap().as_deref(),
            Some("0")
        );
        // Two days earlier than the last time seen: paused, and the last-seen time is not lowered.
        assert_eq!(
            purge_round(&set, &db, "u", t - 2 * day),
            PurgeRound::ClockSuspect
        );
        assert_eq!(
            db.lock().setting(KEY_PURGE_PAUSED).unwrap().as_deref(),
            Some("1")
        );
        assert_eq!(
            db.lock().setting(KEY_LAST_SEEN).unwrap(),
            Some(t.to_string())
        );
        // A small step back (clock sync) is fine.
        assert_eq!(purge_round(&set, &db, "u", t - 1000), PurgeRound::Ran);
        assert_eq!(
            db.lock().setting(KEY_PURGE_PAUSED).unwrap().as_deref(),
            Some("0")
        );
    }

    #[test]
    fn records_started_and_outcome_for_a_run_that_moves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let q =
            sentinel_quarantine::set::QuarantineSet::single(Quarantine::at(dir.path().join("q")));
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
