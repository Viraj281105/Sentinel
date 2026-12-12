//! Delete tests. Everything happens inside temporary fixture folders.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sentinel_cleanup::providers::UserTemp;
use sentinel_cleanup::{CleanupProvider, ProviderInfo};
use sentinel_delete::{DeleteError, delete_now};
use sentinel_quarantine::Context;
use sentinel_safety::{Policy, ProtectedSet};
use sentinel_store::{AuditKind, NewAuditRecord, Outcome};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
}

fn age(path: &Path, days: u32) {
    let f = OpenOptions::new()
        .access_mode(0x0100)
        .custom_flags(0x0200_0000 | 0x0020_0000)
        .open(path)
        .unwrap();
    f.set_modified(SystemTime::now() - DAY * days).unwrap();
}

fn put(path: &Path, bytes: &[u8], days: u32) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
    age(path, days);
}

/// A rebuildable provider rooted in a fixture folder.
struct Rebuildable {
    root: PathBuf,
    rebuildable: bool,
}

impl CleanupProvider for Rebuildable {
    fn info(&self) -> ProviderInfo {
        ProviderInfo {
            rebuildable: self.rebuildable,
            id: "fixture-cache".into(),
            ..UserTemp::with_root(self.root.clone()).info()
        }
    }
    fn roots(&self) -> Vec<PathBuf> {
        vec![self.root.clone()]
    }
}

struct Fx {
    _dir: tempfile::TempDir,
    cache: PathBuf,
    outside: PathBuf,
    policy: Policy,
    provider: Rebuildable,
}

fn fx(rebuildable: bool) -> Fx {
    let dir = tempfile::tempdir().unwrap();
    let base = sentinel_safety::CanonicalPath::resolve(dir.path())
        .unwrap()
        .as_path()
        .to_path_buf();
    let cache = base.join("cache");
    let outside = base.join("outside");
    put(&cache.join("old.bin"), b"0123456789", 30);
    put(&cache.join("olddir").join("a"), b"aaaa", 30);
    age(&cache.join("olddir"), 30);
    put(&outside.join("precious.bin"), b"precious", 30);
    Fx {
        provider: Rebuildable {
            root: cache.clone(),
            rebuildable,
        },
        policy: Policy::new(ProtectedSet::new()),
        _dir: dir,
        cache,
        outside,
    }
}

fn ctx(op: &str) -> Context<'_> {
    Context {
        operation_id: op,
        user: "tester",
        now_ms: now_ms(),
    }
}

type Log = Vec<NewAuditRecord>;

fn sink(log: &mut Log) -> impl FnMut(NewAuditRecord) -> Result<i64, String> + '_ {
    move |r| {
        log.push(r);
        Ok(log.len() as i64)
    }
}

#[test]
fn refuses_provider_that_is_not_rebuildable() {
    let f = fx(false);
    let mut log = Log::new();
    let err = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("old.bin")],
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap_err();
    assert!(matches!(err, DeleteError::NotRebuildable(_)));
    assert!(log.is_empty(), "refused before anything is recorded");
    assert!(f.cache.join("old.bin").exists());
}

#[test]
fn delete_removes_items_and_reports_bytes() {
    let f = fx(true);
    let mut log = Log::new();
    let r = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("old.bin"), f.cache.join("olddir")],
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap();
    assert_eq!(r.deleted.len(), 2, "{r:?}");
    // Sizes are space used on disk (allocated), so small files round up.
    let sum: u64 = r.deleted.iter().map(|d| d.bytes).sum();
    assert_eq!(r.bytes_deleted, sum);
    assert!(r.bytes_deleted >= 14, "{r:?}");
    assert!(!f.cache.join("old.bin").exists());
    assert!(!f.cache.join("olddir").exists());
    assert_eq!(log.len(), 2);
    assert_eq!(log[0].outcome, Outcome::Started);
    assert_eq!(log[0].kind, AuditKind::Delete);
    assert_eq!(log[1].outcome, Outcome::Succeeded);
    assert_eq!(log[1].bytes, r.bytes_deleted);
}

#[test]
fn delete_does_not_follow_junction() {
    let f = fx(true);
    let link = f.cache.join("link");
    let out = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&link)
        .arg(&f.outside)
        .output()
        .unwrap();
    assert!(out.status.success(), "{out:?}");
    age(&link, 30);
    let mut log = Log::new();
    let _ = delete_now(
        &f.policy,
        &f.provider,
        std::slice::from_ref(&link),
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap();
    assert!(
        f.outside.join("precious.bin").exists(),
        "what the junction pointed to must survive"
    );
}

#[test]
fn delete_skips_recent_and_unknown_paths() {
    let f = fx(true);
    put(&f.cache.join("fresh.bin"), b"new", 0);
    let mut log = Log::new();
    let r = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("fresh.bin"), f.outside.join("precious.bin")],
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap();
    assert!(r.deleted.is_empty());
    assert_eq!(r.skipped.len(), 2);
    assert!(f.cache.join("fresh.bin").exists());
    assert!(f.outside.join("precious.bin").exists());
    assert_eq!(log[1].outcome, Outcome::NoChanges);
}

#[test]
fn delete_skips_in_use_item() {
    let f = fx(true);
    let held = OpenOptions::new()
        .read(true)
        .share_mode(0x1 | 0x2) // read + write, no delete
        .open(f.cache.join("old.bin"))
        .unwrap();
    let mut log = Log::new();
    let r = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("old.bin")],
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap();
    drop(held);
    assert!(r.deleted.is_empty(), "{r:?}");
    assert!(f.cache.join("old.bin").exists());
}

#[test]
fn audit_failure_before_start_deletes_nothing() {
    let f = fx(true);
    let mut failing = |_r: NewAuditRecord| -> Result<i64, String> { Err("disk full".into()) };
    let err = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("old.bin")],
        &ctx("op"),
        &mut failing,
    )
    .unwrap_err();
    assert!(matches!(err, DeleteError::AuditUnavailable(_)));
    assert!(f.cache.join("old.bin").exists());
}

#[test]
fn outcome_record_failure_is_survivable_and_item_is_gone() {
    let f = fx(true);
    let mut n = 0;
    let mut flaky = |_r: NewAuditRecord| -> Result<i64, String> {
        n += 1;
        if n == 1 { Ok(1) } else { Err("locked".into()) }
    };
    let r = delete_now(
        &f.policy,
        &f.provider,
        &[f.cache.join("old.bin")],
        &ctx("op"),
        &mut flaky,
    )
    .unwrap();
    assert_eq!(r.deleted.len(), 1);
    assert!(!f.cache.join("old.bin").exists());
}

#[test]
fn idle_incremental_cache_is_deleted_and_a_fresh_one_is_kept() {
    use sentinel_cleanup::providers::CargoIncremental;
    let dir = tempfile::tempdir().unwrap();
    let base = sentinel_safety::CanonicalPath::resolve(dir.path())
        .unwrap()
        .as_path()
        .to_path_buf();
    let proj = base.join("proj");
    fs::create_dir_all(&proj).unwrap();
    fs::write(proj.join("Cargo.toml"), "[package]\nname=\"x\"\n").unwrap();
    let inc = proj.join("target").join("debug").join("incremental");
    put(&inc.join("old-crate").join("s-1").join("data"), b"old", 40);
    age(&inc.join("old-crate").join("s-1"), 40);
    age(&inc.join("old-crate"), 40);
    put(&inc.join("new-crate").join("data"), b"new", 0);
    let provider = CargoIncremental::for_projects(std::slice::from_ref(&proj), 30);
    let policy = Policy::new(ProtectedSet::new());
    let mut log = Log::new();
    let r = delete_now(
        &policy,
        &provider,
        &[inc.join("old-crate"), inc.join("new-crate")],
        &ctx("op"),
        &mut sink(&mut log),
    )
    .unwrap();
    assert_eq!(r.deleted.len(), 1, "{r:?}");
    assert!(!inc.join("old-crate").exists());
    assert!(
        inc.join("new-crate").join("data").exists(),
        "recent cache must stay"
    );
    assert!(proj.join("Cargo.toml").exists());
}
