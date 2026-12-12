//! `sentinel clean`, run against temporary folders with the same engine the window uses.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::providers::UserTemp;
use sentinel_cli::Exit;
use sentinel_cli::clean::{CleanOpts, clean_at};
use sentinel_quarantine::Quarantine;
use sentinel_quarantine::set::QuarantineSet;
use sentinel_safety::{Policy, ProtectedSet};
use sentinel_store::{AuditKind, Store};

struct Fx {
    _d: tempfile::TempDir,
    db: PathBuf,
    temp: PathBuf,
    q: PathBuf,
}

fn old(p: &Path) {
    let t = SystemTime::now() - Duration::from_secs(30 * 86_400);
    let f = std::fs::File::options().write(true).open(p).unwrap();
    f.set_modified(t).unwrap();
}

fn fx() -> Fx {
    let d = tempfile::tempdir().unwrap();
    let db = d.path().join("data").join("sentinel.db");
    std::fs::create_dir_all(db.parent().unwrap()).unwrap();
    Store::open(&db).unwrap();
    let temp = d.path().join("temp");
    std::fs::create_dir_all(&temp).unwrap();
    let file = temp.join("old.tmp");
    std::fs::write(&file, vec![1u8; 4096]).unwrap();
    old(&file);
    let q = d.path().join("q");
    Fx { _d: d, db, temp, q }
}

fn run(
    f: &Fx,
    id: &str,
    yes: bool,
    providers: Option<Vec<Box<dyn CleanupProvider>>>,
) -> (Exit, String, String) {
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let policy = Policy::new(ProtectedSet::new());
    let q = QuarantineSet::single(Quarantine::at(f.q.clone()));
    let e = clean_at(
        &CleanOpts {
            id: id.to_owned(),
            yes,
        },
        &f.db,
        &policy,
        Some(q),
        providers,
        &mut out,
        &mut err,
    );
    (
        e,
        String::from_utf8(out).unwrap(),
        String::from_utf8(err).unwrap(),
    )
}

fn temp_provider(f: &Fx) -> Option<Vec<Box<dyn CleanupProvider>>> {
    Some(vec![Box::new(UserTemp::with_root(f.temp.clone()))])
}

#[test]
fn unknown_type_exits_2() {
    let f = fx();
    let (e, _, err) = run(&f, "nope", true, temp_provider(&f));
    assert_eq!(e, Exit::Usage);
    assert!(err.contains("no cleanup type"), "{err}");
}

#[test]
fn analysis_only_types_are_refused() {
    let f = fx();
    let (e, _, err) = run(&f, "cargo-registry", true, None);
    assert_eq!(e, Exit::Refused, "{err}");
    assert!(err.contains("size only"));
}

#[test]
fn per_item_types_are_refused() {
    let f = fx();
    let (e, _, err) = run(&f, "huggingface-models", true, None);
    assert_eq!(e, Exit::Refused, "{err}");
    assert!(err.contains("ticked"));
}

#[test]
fn clean_without_yes_exits_2_without_prompt() {
    let f = fx();
    let (e, out, err) = run(&f, "user-temp", false, temp_provider(&f));
    assert_eq!(e, Exit::Usage);
    assert!(out.contains("old.tmp"));
    assert!(err.contains("Nothing was changed"));
    assert!(f.temp.join("old.tmp").exists());
    assert!(!f.q.exists());
}

#[test]
fn clean_with_yes_moves_to_quarantine_and_records_the_cli() {
    let f = fx();
    let (e, out, err) = run(&f, "user-temp", true, temp_provider(&f));
    assert_eq!(e, Exit::Ok, "{out}\n{err}");
    assert!(!f.temp.join("old.tmp").exists(), "moved out of the folder");
    assert!(f.q.exists(), "quarantine holds it");
    let s = Store::open(&f.db).unwrap();
    let recs = s.audit_records(10, None).unwrap();
    assert!(recs.iter().any(|r| r.kind == AuditKind::Quarantine));
    assert!(recs.iter().all(|r| r.user.ends_with("(cli)")), "{recs:?}");
    assert!(s.verify_audit().unwrap().first_bad_seq.is_none());
}

#[test]
fn recent_files_are_left_alone_and_exit_1() {
    let f = fx();
    std::fs::write(f.temp.join("old.tmp"), b"changed just now").unwrap();
    let (e, out, _) = run(&f, "user-temp", true, temp_provider(&f));
    assert_eq!(e, Exit::NothingToDo, "{out}");
    assert!(f.temp.join("old.tmp").exists());
}

#[test]
fn a_missing_database_is_exit_5_and_nothing_is_created() {
    let f = fx();
    std::fs::remove_file(&f.db).unwrap();
    let (e, _, _) = run(&f, "user-temp", true, temp_provider(&f));
    assert_eq!(e, Exit::Busy);
    assert!(!f.db.exists());
}
