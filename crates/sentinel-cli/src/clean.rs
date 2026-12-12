//! `sentinel clean <type> --yes`: move what a cleanup type would remove into quarantine.
//!
//! This is the same engine the window uses: the same protected locations, age limits, link
//! rules, re-check just before each move, audit record written first, and the one-change-at-a-time
//! guard. It only moves to quarantine (restorable for 14 days); deleting at once, per-item types
//! and plan files stay in the window for now.

use std::io::Write;
use std::path::{Path, PathBuf};

use sentinel_cleanup::{CleanupProvider, Decision};
use sentinel_engine::db::{Db, now_ms};
use sentinel_engine::error::ErrorKind;
use sentinel_engine::ops::{run_preview, run_with};
use sentinel_engine::{audit, plugins};
use sentinel_quarantine::EntryStatus;
use sentinel_quarantine::set::QuarantineSet;
use sentinel_safety::Policy;

use crate::Exit;

pub struct CleanOpts {
    pub id: String,
    pub yes: bool,
}

/// The person's name with "(cli)", so Activity shows the command line made the change.
fn actor() -> String {
    format!("{} (cli)", audit::current_user())
}

pub fn clean(
    o: CleanOpts,
    db_path: Option<PathBuf>,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> Exit {
    let Some(path) = db_path else {
        let _ = writeln!(
            err,
            "Cannot find Sentinel's database. Give its path with --db."
        );
        return Exit::Busy;
    };
    clean_at(&o, &path, &Policy::for_system(), None, None, out, err)
}

/// The work, with the policy and quarantine given so tests can use their own.
pub fn clean_at(
    o: &CleanOpts,
    db_file: &Path,
    policy: &Policy,
    quarantine: Option<QuarantineSet>,
    providers: Option<Vec<Box<dyn CleanupProvider>>>,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> Exit {
    if !db_file.is_file() {
        let _ = writeln!(
            err,
            "There is no Sentinel database at {}.",
            db_file.display()
        );
        return Exit::Busy;
    }
    let Some(dir) = db_file.parent() else {
        return Exit::Busy;
    };
    let db = match Db::open(dir) {
        Ok(db) if db.path.is_some() => db,
        _ => {
            let _ = writeln!(
                err,
                "The database could not be opened for writing, so nothing was changed."
            );
            return Exit::Busy;
        }
    };
    let all = providers.unwrap_or_else(|| plugins::all_providers(&db));
    let Some(provider) = all.iter().find(|p| p.info().id == o.id) else {
        let _ = writeln!(err, "There is no cleanup type called {}.", o.id);
        return Exit::Usage;
    };
    let info = provider.info();
    if !info.can_clean {
        let _ = writeln!(
            err,
            "{} is shown for its size only; Sentinel does not remove it.",
            info.name
        );
        return Exit::Refused;
    }
    if info.per_item_approval {
        let _ = writeln!(
            err,
            "{} needs each item ticked by you. Use the Sentinel window for it.",
            info.name
        );
        return Exit::Refused;
    }
    let preview = match run_preview(&all, policy, &o.id) {
        Ok(p) => p,
        Err(e) => {
            let _ = writeln!(err, "{}", e.message);
            return Exit::Internal;
        }
    };
    let user = actor();
    let rec = audit::preview_record(&preview, &audit::new_operation_id(), &user, now_ms());
    if let Err(e) = audit::record(&db, &rec) {
        let _ = writeln!(err, "The activity log could not be written: {e}");
        return Exit::Busy;
    }
    let paths: Vec<String> = preview
        .items
        .iter()
        .filter(|i| i.decision == Decision::Eligible && i.freeable_bytes > 0)
        .map(|i| i.path.clone())
        .collect();
    if paths.is_empty() {
        let _ = writeln!(out, "Nothing to move for {}.", info.name);
        return Exit::NothingToDo;
    }
    let _ = writeln!(
        out,
        "{}: {} items, {} bytes would move to quarantine:",
        info.name,
        paths.len(),
        preview.eligible_bytes
    );
    for p in &paths {
        let _ = writeln!(out, "  {p}");
    }
    if !o.yes {
        let _ = writeln!(
            err,
            "Nothing was changed. Run the same command with --yes to move these to quarantine."
        );
        return Exit::Usage;
    }
    let q = match quarantine {
        Some(q) => q,
        None => match sentinel_engine::ops::seal_key(&db) {
            Ok(key) => QuarantineSet::for_current_user(key),
            Err(why) => {
                let _ = writeln!(err, "There is no quarantine for this account: {why}");
                return Exit::Refused;
            }
        },
    };
    match run_with(&q, policy, &db, &user, provider.as_ref(), &paths) {
        Ok(r) => {
            let entries = std::iter::once(&r.manifest)
                .chain(r.other_operations.iter())
                .flat_map(|m| m.entries.iter());
            let (mut moved, mut left) = (0, 0);
            for e in entries {
                match e.status {
                    EntryStatus::Quarantined => moved += 1,
                    _ => {
                        left += 1;
                        let _ = writeln!(err, "Left in place: {}", e.original_path);
                    }
                }
            }
            let _ = writeln!(
                out,
                "Moved {moved} to quarantine (restorable for 14 days); {left} left in place. Operation {}.",
                r.operation_id
            );
            if left > 0 { Exit::Partial } else { Exit::Ok }
        }
        Err(e) => {
            let _ = writeln!(err, "{}", e.message);
            match e.kind {
                ErrorKind::Refused if e.message.contains("another cleanup") => Exit::Busy,
                ErrorKind::Refused => Exit::Refused,
                _ => Exit::Internal,
            }
        }
    }
}
