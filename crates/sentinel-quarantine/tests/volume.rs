//! A quarantine at the root of a drive: owner-only, sealed. The "drive root" here is a
//! scratch folder, because the code only joins a folder name onto it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sentinel_cleanup::providers::UserTemp;
use sentinel_quarantine::seal::new_key;
use sentinel_quarantine::{Context, EntryStatus, Quarantine, QuarantineError};
use sentinel_safety::{CanonicalPath, Policy, ProtectedSet};
use sentinel_store::NewAuditRecord;

const DAY: Duration = Duration::from_secs(86_400);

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

fn put(path: &Path, bytes: &[u8]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
    age(path, 30);
}

fn ctx(op: &str) -> Context<'_> {
    Context {
        operation_id: op,
        user: "tester",
        now_ms: now_ms(),
    }
}

fn sink(log: &mut Vec<NewAuditRecord>) -> impl FnMut(NewAuditRecord) -> Result<i64, String> + '_ {
    move |r| {
        log.push(r);
        Ok(log.len() as i64)
    }
}

struct Fx {
    _d: tempfile::TempDir,
    drive: PathBuf,
    temp: PathBuf,
    q: Quarantine,
    provider: UserTemp,
    policy: Policy,
}

fn fx() -> Fx {
    let d = tempfile::tempdir().unwrap();
    let drive = CanonicalPath::resolve(d.path())
        .unwrap()
        .as_path()
        .to_path_buf();
    let temp = drive.join("temp");
    put(&temp.join("old.log"), b"old log");
    Fx {
        provider: UserTemp::with_root(temp.clone()),
        q: Quarantine::for_volume(&drive, "t1", new_key().unwrap()),
        policy: Policy::new(ProtectedSet::new()),
        temp,
        drive,
        _d: d,
    }
}

#[test]
fn item_is_moved_into_an_owner_only_folder_and_restored() {
    let f = fx();
    let mut log = vec![];
    let m =
        f.q.quarantine(
            &f.policy,
            &f.provider,
            &[f.temp.join("old.log")],
            &ctx("op-1"),
            &mut sink(&mut log),
        )
        .unwrap();
    assert_eq!(m.entries[0].status, EntryStatus::Quarantined);
    assert!(!m.volume.is_empty());
    sentinel_quarantine::acl::verify_owner_only(f.q.root()).unwrap();
    f.q.restore(&f.policy, "op-1", 0, &ctx("op-2"), &mut sink(&mut log))
        .unwrap();
    assert_eq!(fs::read(f.temp.join("old.log")).unwrap(), b"old log");
}

#[test]
fn a_folder_someone_else_could_have_created_is_refused() {
    let f = fx();
    // An ordinary folder (inherited access list) already sits where the quarantine goes.
    fs::create_dir_all(f.q.root()).unwrap();
    let mut log = vec![];
    let e =
        f.q.quarantine(
            &f.policy,
            &f.provider,
            &[f.temp.join("old.log")],
            &ctx("op-1"),
            &mut sink(&mut log),
        )
        .unwrap_err();
    assert!(matches!(e, QuarantineError::UnsafeLocation(_)), "{e:?}");
    assert!(f.temp.join("old.log").exists(), "nothing was moved");
}

#[test]
fn a_junction_in_place_of_the_folder_is_refused() {
    let f = fx();
    let elsewhere = f.drive.join("elsewhere");
    fs::create_dir_all(&elsewhere).unwrap();
    let out = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(f.q.root())
        .arg(&elsewhere)
        .output()
        .unwrap();
    assert!(out.status.success());
    let mut log = vec![];
    let e =
        f.q.quarantine(
            &f.policy,
            &f.provider,
            &[f.temp.join("old.log")],
            &ctx("op-1"),
            &mut sink(&mut log),
        )
        .unwrap_err();
    assert!(matches!(e, QuarantineError::UnsafeLocation(_)), "{e:?}");
    assert!(f.temp.join("old.log").exists());
}

#[test]
fn an_edited_manifest_blocks_restore() {
    let f = fx();
    let mut log = vec![];
    f.q.quarantine(
        &f.policy,
        &f.provider,
        &[f.temp.join("old.log")],
        &ctx("op-1"),
        &mut sink(&mut log),
    )
    .unwrap();
    let path = f.q.root().join("op-1").join("manifest.json");
    let text = fs::read_to_string(&path).unwrap();
    let edited = text.replace("old.log", "evil.log");
    assert_ne!(text, edited);
    fs::write(&path, edited).unwrap();
    let e =
        f.q.restore(&f.policy, "op-1", 0, &ctx("op-2"), &mut sink(&mut log))
            .unwrap_err();
    assert!(matches!(e, QuarantineError::BadManifest(_)), "{e:?}");
    assert!(!f.temp.join("evil.log").exists() && !f.temp.join("old.log").exists());
}

#[test]
fn a_manifest_sealed_with_another_key_is_refused() {
    let f = fx();
    let mut log = vec![];
    f.q.quarantine(
        &f.policy,
        &f.provider,
        &[f.temp.join("old.log")],
        &ctx("op-1"),
        &mut sink(&mut log),
    )
    .unwrap();
    let other = Quarantine::for_volume(&f.drive, "t1", new_key().unwrap());
    let e = other
        .restore(&f.policy, "op-1", 0, &ctx("op-2"), &mut sink(&mut log))
        .unwrap_err();
    assert!(matches!(e, QuarantineError::BadManifest(_)), "{e:?}");
}

#[test]
fn each_drive_gets_its_own_folder_and_the_profile_drive_keeps_the_profile_one() {
    use sentinel_quarantine::set::{QuarantineSet, user_tag};
    let set = QuarantineSet::for_current_user(new_key().unwrap());
    let tag = user_tag().unwrap();
    let z = set.for_path(Path::new(r"Z:\work\node_modules")).unwrap();
    assert_eq!(
        z.root(),
        Path::new(&format!(r"Z:\.sentinel-quarantine-{tag}"))
    );
    assert!(
        !z.root().exists(),
        "looking a quarantine up creates nothing"
    );
    if let Some(p) = set.profile() {
        let on_profile = p.root().join("x");
        assert_eq!(set.for_path(&on_profile).unwrap().root(), p.root());
        // A drive other than the profile's does not use the profile folder.
        let other = if p.volume().as_deref() == Some("z:") {
            r"Y:\a"
        } else {
            r"Z:\a"
        };
        assert_ne!(set.for_path(Path::new(other)).unwrap().root(), p.root());
    }
}

#[test]
fn a_single_quarantine_set_sends_everything_to_it_and_finds_its_operations() {
    use sentinel_quarantine::set::QuarantineSet;
    let f = fx();
    let set = QuarantineSet::single(f.q.clone());
    assert_eq!(
        set.for_path(Path::new(r"Q:\anything")).unwrap().root(),
        f.q.root()
    );
    let mut log = vec![];
    f.q.quarantine(
        &f.policy,
        &f.provider,
        &[f.temp.join("old.log")],
        &ctx("op-9"),
        &mut sink(&mut log),
    )
    .unwrap();
    assert!(set.holding("op-9").is_some());
    assert!(set.holding("nope").is_none());
    assert!(
        set.holding("..\\x").is_none(),
        "operation ids cannot escape the folder"
    );
}
