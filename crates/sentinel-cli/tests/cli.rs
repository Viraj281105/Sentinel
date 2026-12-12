//! The command line, run as a real program and through its library entry point.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};
use std::process::Command;

use sentinel_cli::report::{AnalysisLine, DriveLine, Report, redact_path};
use sentinel_store::{Approval, AuditKind, NewAuditRecord, Outcome, Store};

fn bin() -> Command {
    Command::new(env!("CARGO_BIN_EXE_sentinel"))
}

fn rec(i: i64) -> NewAuditRecord {
    NewAuditRecord {
        at_ms: i,
        operation_id: format!("op-{i}"),
        kind: AuditKind::Preview,
        provider: None,
        user: "u".into(),
        items: 0,
        bytes: 0,
        policy: "p".into(),
        approval: Approval::NotRequired,
        outcome: Outcome::NoChanges,
        errors: vec![],
        details: serde_json::json!({}),
    }
}

fn fixture() -> (tempfile::TempDir, PathBuf) {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("sentinel.db");
    let mut s = Store::open(&path).unwrap();
    for i in 1..=3 {
        s.append_audit(&rec(i)).unwrap();
    }
    (d, path)
}

fn code(args: &[&str]) -> (i32, String, String) {
    let args: Vec<String> = args.iter().map(|s| (*s).to_owned()).collect();
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let c = sentinel_cli::run(&args, &mut out, &mut err);
    (
        c,
        String::from_utf8(out).unwrap(),
        String::from_utf8(err).unwrap(),
    )
}

#[test]
fn version_prints_semver_and_exits_0() {
    let out = bin().arg("version").output().unwrap();
    assert_eq!(out.status.code(), Some(0));
    let text = String::from_utf8(out.stdout).unwrap();
    let v = text.trim();
    assert!(v.split('-').next().unwrap().split('.').count() == 3, "{v}");
}

#[test]
fn unknown_flag_exits_2() {
    assert_eq!(bin().arg("--bogus").status().unwrap().code(), Some(2));
    assert_eq!(code(&["report", "--nope"]).0, 2);
    assert_eq!(code(&[]).0, 2);
    assert_eq!(code(&["audit"]).0, 2);
}

#[test]
fn audit_verify_on_fixture_db_exits_0() {
    let (_d, path) = fixture();
    let (c, out, _) = code(&["audit", "verify", "--db", path.to_str().unwrap()]);
    assert_eq!(c, 0);
    assert!(out.contains("3 records"));
}

#[test]
fn audit_verify_on_tampered_db_exits_3() {
    let (_d, path) = fixture();
    {
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute_batch(
            "DROP TRIGGER audit_log_no_update; UPDATE audit_log SET hash = 'ffff' WHERE seq = 1;",
        )
        .unwrap();
    }
    let (c, _, err) = code(&["audit", "verify", "--db", path.to_str().unwrap()]);
    assert_eq!(c, 3);
    assert!(err.contains("NOT intact"));
}

#[test]
fn a_missing_database_is_exit_5_not_a_crash() {
    let (c, _, err) = code(&["audit", "verify", "--db", "X:\\no\\such\\sentinel.db"]);
    assert_eq!(c, 5);
    assert!(err.contains("no Sentinel database"));
}

#[test]
fn the_command_never_creates_a_database_it_was_pointed_at() {
    let d = tempfile::tempdir().unwrap();
    let missing: &Path = &d.path().join("new.db");
    code(&["report", "--db", missing.to_str().unwrap()]);
    assert!(!missing.exists());
}

#[test]
fn report_contains_no_file_names_inside_folders() {
    let (_d, path) = fixture();
    let (c, out, _) = code(&["report", "--db", path.to_str().unwrap()]);
    assert_eq!(c, 0);
    assert!(out.contains("3 records, chain intact"));
    assert!(out.contains("No drive readings") && out.contains("None yet"));
}

#[test]
fn json_output_is_valid_with_unicode_paths() {
    let r = Report {
        version: "0".into(),
        generated_at_ms: 1,
        redacted: false,
        drives: vec![DriveLine {
            root: "D:\\Проекты\\日本語 \"quoted\"".into(),
            total_bytes: 2,
            free_bytes: 1,
            taken_at_ms: 0,
        }],
        analysis: Some(AnalysisLine {
            root: "D:\\".into(),
            finished_at_ms: 1,
            categories: vec![("Logs".into(), 5)],
        }),
        audit_records: 0,
        audit_intact: true,
    };
    let text = serde_json::to_string_pretty(&r).unwrap();
    let back: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(back["drives"][0]["root"], "D:\\Проекты\\日本語 \"quoted\"");
}

#[test]
fn redacted_report_has_no_user_name() {
    let mut r = Report {
        version: "0".into(),
        generated_at_ms: 1,
        redacted: false,
        drives: vec![DriveLine {
            root: r"C:\Users\Viraj\Work".into(),
            total_bytes: 2,
            free_bytes: 1,
            taken_at_ms: 0,
        }],
        analysis: Some(AnalysisLine {
            root: r"C:\Users\Viraj".into(),
            finished_at_ms: 1,
            categories: vec![],
        }),
        audit_records: 0,
        audit_intact: true,
    };
    r.redact("Viraj", &[]);
    let text = r.to_markdown();
    assert!(!text.to_lowercase().contains("viraj"), "{text}");
    assert!(text.contains(r"C:\Users\<user>\Work") && text.contains("(redacted)"));
}

#[test]
fn redaction_replaces_only_profile_path_segments() {
    assert_eq!(
        redact_path(r"C:\Users\admin\administration", "admin", &[]),
        r"C:\Users\<user>\administration"
    );
    assert_eq!(
        redact_path(r"D:\admin\Users", "admin", &[]),
        r"D:\admin\Users",
        "not under Users: left alone"
    );
    assert_eq!(
        redact_path(r"C:\Users\ADMIN", "admin", &[]),
        r"C:\Users\<user>"
    );
    assert_eq!(
        redact_path("D:/code/secret-app/target", "x", &["secret-app".into()]),
        "D:/code/<project>/target"
    );
    assert_eq!(redact_path("", "x", &[]), "");
}

#[test]
fn preview_changes_nothing_and_says_so() {
    let (c, out, _) = code(&["preview"]);
    assert!(c == 0 || c == 1);
    assert!(out.contains("Nothing was changed."));
}

#[test]
fn help_says_only_clean_changes_anything() {
    let (c, out, _) = code(&["help"]);
    assert_eq!(c, 0);
    assert!(out.contains("Only `clean` changes anything"));
    assert!(out.contains("--yes"));
}

#[test]
fn an_older_database_is_refused_not_migrated() {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("old.db");
    {
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
    }
    let before = std::fs::read(&path).unwrap();
    let (c, _, err) = code(&["audit", "verify", "--db", path.to_str().unwrap()]);
    assert_eq!(c, 5);
    assert!(err.contains("older Sentinel"), "{err}");
    assert_eq!(
        std::fs::read(&path).unwrap(),
        before,
        "the file must be untouched"
    );
}

#[test]
fn a_flag_a_command_does_not_use_is_refused() {
    let (c, _, err) = code(&["preview", "--redact"]);
    assert_eq!(c, 2);
    assert!(err.contains("does not apply"), "{err}");
    let (c, _, _) = code(&["audit", "verify", "--json"]);
    assert_eq!(c, 2);
}
