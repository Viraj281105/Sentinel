//! The `sentinel` command line.
//!
//! This first version is read-only. It can check the activity log, write a report, and show what
//! a cleanup would take. It cannot move or delete anything: that needs the engine that the
//! window uses to be shared first (docs/superpowers/plans, phase 6, task 1), so that both go
//! through exactly the same safety checks and audit trail.

pub mod clean;
mod exit;
pub mod report;

use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

pub use exit::Exit;
use report::{AnalysisLine, DriveLine, Report};
use sentinel_store::Store;

const HELP: &str = "sentinel: checks and cleanup for the Sentinel disk-space tool

Usage:
  sentinel version
  sentinel audit verify [--db PATH]
  sentinel report [--redact] [--json] [--db PATH]
  sentinel preview [--json]
  sentinel clean TYPE [--yes] [--db PATH]

Exit codes: 0 done, 1 nothing to do, 2 bad command line, 3 a check failed,
4 partly done, 5 database unavailable, 10 internal error.

Only `clean` changes anything: it moves what a cleanup type finds into quarantine (restorable
for 14 days) after you add --yes. Deleting at once, items you must tick one by one, restoring
and plan files are in the Sentinel window.
";

fn default_db() -> Option<PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        PathBuf::from(local)
            .join("dev.sentinel.app")
            .join("sentinel.db"),
    )
}

struct Opts {
    db: Option<PathBuf>,
    redact: bool,
    json: bool,
}

fn parse_opts(args: &[String], allowed: &[&str]) -> Result<Opts, String> {
    let mut o = Opts {
        db: None,
        redact: false,
        json: false,
    };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        if !allowed.contains(&a.as_str()) {
            return Err(format!("{a} does not apply to this command"));
        }
        match a.as_str() {
            "--redact" => o.redact = true,
            "--json" => o.json = true,
            "--db" => o.db = Some(PathBuf::from(it.next().ok_or("--db needs a path")?)),
            other => return Err(format!("unknown option {other}")),
        }
    }
    Ok(o)
}

fn open(db: Option<PathBuf>, err: &mut dyn Write) -> Result<Store, Exit> {
    let Some(path) = db.or_else(default_db) else {
        let _ = writeln!(
            err,
            "Cannot find Sentinel's database. Give its path with --db."
        );
        return Err(Exit::Busy);
    };
    if !path.is_file() {
        let _ = writeln!(err, "There is no Sentinel database at {}.", path.display());
        return Err(Exit::Busy);
    }
    Store::open_read_only(&path).map_err(|e| {
        let _ = writeln!(err, "The database could not be opened: {e}");
        Exit::Busy
    })
}

/// Run the command and return the exit code. Results go to `out`, problems to `err`.
pub fn run(args: &[String], out: &mut dyn Write, err: &mut dyn Write) -> i32 {
    run_exit(args, out, err).code()
}

fn run_exit(args: &[String], out: &mut dyn Write, err: &mut dyn Write) -> Exit {
    let Some(cmd) = args.first() else {
        let _ = write!(err, "{HELP}");
        return Exit::Usage;
    };
    let rest = &args[1..];
    match cmd.as_str() {
        "help" | "--help" | "-h" => {
            let _ = write!(out, "{HELP}");
            Exit::Ok
        }
        "version" | "--version" => {
            let _ = writeln!(out, "{}", env!("CARGO_PKG_VERSION"));
            Exit::Ok
        }
        "audit" => match rest.first().map(String::as_str) {
            Some("verify") => match parse_opts(&rest[1..], &["--db"]) {
                Ok(o) => audit_verify(o, out, err),
                Err(m) => usage(&m, err),
            },
            _ => usage("audit needs a subcommand: verify", err),
        },
        "report" => match parse_opts(rest, &["--db", "--redact", "--json"]) {
            Ok(o) => report_cmd(o, out, err),
            Err(m) => usage(&m, err),
        },
        "clean" => clean_cmd(rest, err, out),
        "preview" => match parse_opts(rest, &["--json"]) {
            Ok(o) => preview_cmd(o, out, err),
            Err(m) => usage(&m, err),
        },
        other => usage(&format!("unknown command {other}"), err),
    }
}

fn clean_cmd(args: &[String], err: &mut dyn Write, out: &mut dyn Write) -> Exit {
    let Some(id) = args.first().filter(|a| !a.starts_with("--")) else {
        return usage(
            "clean needs a cleanup type, for example: sentinel clean user-temp --yes",
            err,
        );
    };
    let mut yes = false;
    let mut db = None::<PathBuf>;
    let mut it = args[1..].iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--yes" => yes = true,
            "--db" => match it.next() {
                Some(p) => db = Some(PathBuf::from(p)),
                None => return usage("--db needs a path", err),
            },
            other => return usage(&format!("{other} does not apply to this command"), err),
        }
    }
    let path = db.clone().or_else(default_db);
    clean::clean(
        clean::CleanOpts {
            id: id.clone(),
            yes,
        },
        path,
        out,
        err,
    )
}

fn usage(msg: &str, err: &mut dyn Write) -> Exit {
    let _ = writeln!(err, "{msg}\n\n{HELP}");
    Exit::Usage
}

fn audit_verify(o: Opts, out: &mut dyn Write, err: &mut dyn Write) -> Exit {
    let store = match open(o.db, err) {
        Ok(s) => s,
        Err(e) => return e,
    };
    match store.verify_audit() {
        Ok(v) if v.first_bad_seq.is_none() => {
            let _ = writeln!(out, "The activity log is intact: {} records.", v.records);
            Exit::Ok
        }
        Ok(v) => {
            let _ = writeln!(
                err,
                "The activity log is NOT intact. First bad record: {}. {}",
                v.first_bad_seq.unwrap_or(0),
                v.problem.unwrap_or_default()
            );
            Exit::Refused
        }
        Err(e) => {
            let _ = writeln!(err, "The activity log could not be read: {e}");
            Exit::Busy
        }
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
}

fn build_report(store: &Store) -> Result<Report, String> {
    let mut drives = Vec::new();
    for root in store.snapshot_roots().map_err(|e| e.to_string())? {
        if let Some(s) = store
            .drive_history(&root, 0)
            .map_err(|e| e.to_string())?
            .last()
        {
            drives.push(DriveLine {
                root,
                total_bytes: s.total_bytes,
                free_bytes: s.free_bytes,
                taken_at_ms: s.taken_at_ms,
            });
        }
    }
    let analysis = match store.latest_scan().map_err(|e| e.to_string())? {
        Some(scan) => Some(AnalysisLine {
            root: scan.root,
            finished_at_ms: scan.finished_at_ms,
            categories: store.scan_categories(scan.id).map_err(|e| e.to_string())?,
        }),
        None => None,
    };
    let v = store.verify_audit().map_err(|e| e.to_string())?;
    Ok(Report {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        generated_at_ms: now_ms(),
        redacted: false,
        drives,
        analysis,
        audit_records: v.records,
        audit_intact: v.first_bad_seq.is_none(),
    })
}

fn report_cmd(o: Opts, out: &mut dyn Write, err: &mut dyn Write) -> Exit {
    let store = match open(o.db.clone(), err) {
        Ok(s) => s,
        Err(e) => return e,
    };
    let mut r = match build_report(&store) {
        Ok(r) => r,
        Err(m) => {
            let _ = writeln!(err, "The report could not be built: {m}");
            return Exit::Internal;
        }
    };
    if o.redact {
        let user = std::env::var("USERNAME").unwrap_or_default();
        r.redact(&user, &[]);
    }
    if o.json {
        match serde_json::to_string_pretty(&r) {
            Ok(s) => {
                let _ = writeln!(out, "{s}");
            }
            Err(e) => {
                let _ = writeln!(err, "{e}");
                return Exit::Internal;
            }
        }
    } else {
        let _ = write!(out, "{}", r.to_markdown());
    }
    Exit::Ok
}

/// What a cleanup would take, per cleanup type. Reads folder listings and file times only.
fn preview_cmd(o: Opts, out: &mut dyn Write, err: &mut dyn Write) -> Exit {
    use sentinel_cleanup::{PreviewLimits, preview, providers};
    let policy = sentinel_safety::Policy::for_system();
    let cancel = AtomicBool::new(false);
    let now = now_ms();
    let mut rows = Vec::new();
    for p in providers::builtin() {
        let pv = preview(p.as_ref(), &policy, now, PreviewLimits::default(), &cancel);
        rows.push((
            pv.provider.id,
            pv.provider.name,
            pv.eligible_items,
            pv.eligible_bytes,
        ));
    }
    let any = rows.iter().any(|(_, _, items, _)| *items > 0);
    if o.json {
        let v: Vec<_> = rows
            .iter()
            .map(|(id, name, items, bytes)| serde_json::json!({"id": id, "name": name, "eligibleItems": items, "eligibleBytes": bytes}))
            .collect();
        match serde_json::to_string_pretty(&v) {
            Ok(s) => {
                let _ = writeln!(out, "{s}");
            }
            Err(e) => {
                let _ = writeln!(err, "{e}");
                return Exit::Internal;
            }
        }
    } else {
        for (_, name, items, bytes) in &rows {
            let _ = writeln!(
                out,
                "{name}: {items} items, {:.1} MB could be cleaned",
                *bytes as f64 / 1_048_576.0
            );
        }
        let _ = writeln!(out, "Nothing was changed.");
    }
    if any { Exit::Ok } else { Exit::NothingToDo }
}
