//! "What grew, and why": joins the anomaly report, the saved project searches, the known cache
//! folders and the folder history into the causes `sentinel-insight` names. Read-only.

use std::path::Path;

use sentinel_cleanup::CleanupProvider;
use sentinel_devenv::Project;
use sentinel_insight::{
    ArtifactInput, Cause, CauseKind, CleanupMark, ContributorInput, KnownPlace, Point,
    ProjectInput, explain,
};
use sentinel_store::{AuditKind, FolderSize};
use serde::Serialize;
use ts_rs::TS;

use crate::anomaly::{AnomalyReport, ChangeKind};
use crate::commands::error::{CommandError, ErrorKind};
use crate::db::Db;

/// Most causes shown; the rest of the change is stated as unexplained.
pub(crate) const MAX_CAUSES: usize = 3;
/// Largest contributors looked at; each costs a history query.
const MAX_CONSIDERED: usize = 12;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "state"
)]
#[ts(export)]
pub enum GrowthCauses {
    /// Only one analysis of this drive exists, so there is nothing to compare with yet.
    NeedsHistory,
    Ready {
        root: String,
        #[ts(type = "number")]
        since_ms: i64,
        #[ts(type = "number")]
        net_change_bytes: i64,
        /// Biggest growth first, at most three.
        causes: Vec<Cause>,
        /// Growth the listed causes do not explain, stated rather than assigned.
        #[ts(type = "number")]
        unexplained_bytes: u64,
    },
}

fn project_inputs(projects: &[Project]) -> Vec<ProjectInput> {
    projects
        .iter()
        .map(|p| ProjectInput {
            name: p.name.clone(),
            path: p.path.clone(),
            ecosystem: p
                .ecosystems
                .first()
                .map(|e| format!("{e:?}").to_lowercase().replace("dotnet", "dotNet"))
                .unwrap_or_default(),
            artifacts: p
                .artifacts
                .iter()
                .map(|a| ArtifactInput {
                    path: a.path.clone(),
                })
                .collect(),
        })
        .collect()
}

/// Package caches by folder, from the cleanup types that handle them (default and approved).
pub(crate) fn known_places(providers: &[Box<dyn CleanupProvider>]) -> Vec<KnownPlace> {
    let mut out = Vec::new();
    for p in providers {
        let info = p.info();
        let tool = info
            .id
            .strip_suffix("-cache")
            .or_else(|| info.id.strip_suffix("-store"))
            .map(str::to_owned)
            .or_else(|| {
                info.id
                    .split("-cache-")
                    .next()
                    .filter(|_| info.id.contains("-cache-"))
                    .map(str::to_owned)
            });
        let Some(tool) = tool else { continue };
        for root in p.roots() {
            out.push(KnownPlace {
                kind: CauseKind::PackageCache { tool: tool.clone() },
                label: info.name.clone(),
                path: root.display().to_string(),
                provider_id: info.can_clean.then(|| info.id.clone()),
            });
        }
    }
    out
}

fn names_below<'a>(root: &str, path: &'a str) -> Option<Vec<&'a str>> {
    let fold = |s: &str| s.to_lowercase();
    let root_parts: Vec<String> = Path::new(root)
        .iter()
        .filter_map(|c| c.to_str())
        .map(fold)
        .collect();
    let parts: Vec<&str> = Path::new(path).iter().filter_map(|c| c.to_str()).collect();
    if parts.len() <= root_parts.len() || !parts.iter().zip(&root_parts).all(|(a, b)| fold(a) == *b)
    {
        return None;
    }
    let names: Vec<&str> = parts[root_parts.len()..].to_vec();
    (!names.is_empty()).then_some(names)
}

/// Sizes of one folder in earlier complete analyses, oldest first.
fn series(db: &Db, root: &str, path: &str) -> Vec<Point> {
    let Some(names) = names_below(root, path) else {
        return vec![];
    };
    db.lock()
        .folder_history(root, &names)
        .unwrap_or_default()
        .into_iter()
        .filter(|p| !p.partial)
        .filter_map(|p| match p.size {
            FolderSize::Known(b) => Some(Point {
                at_ms: p.finished_at_ms,
                bytes: b,
            }),
            _ => None,
        })
        .collect()
}

/// Times at which something under `path` was removed or moved by a cleanup, from the audit log.
fn cleanups(recs: &[sentinel_store::AuditRecord], path: &str) -> Vec<CleanupMark> {
    let norm = |s: &str| s.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let want = norm(path);
    let touches = |v: &serde_json::Value| -> bool {
        let mut stack = vec![v];
        while let Some(x) = stack.pop() {
            match x {
                serde_json::Value::String(s) => {
                    let s = norm(s);
                    if s == want
                        || s.starts_with(&format!("{want}\\"))
                        || want.starts_with(&format!("{s}\\"))
                    {
                        return true;
                    }
                }
                serde_json::Value::Array(a) => stack.extend(a),
                serde_json::Value::Object(o) => stack.extend(o.values()),
                _ => {}
            }
        }
        false
    };
    recs.iter()
        .filter(|r| matches!(r.kind, AuditKind::Delete | AuditKind::Quarantine))
        .filter(|r| touches(&r.details))
        .map(|r| CleanupMark { at_ms: r.at_ms })
        .collect()
}

/// Build the answer for a finished comparison of two analyses.
pub(crate) fn build(
    db: &Db,
    report: &AnomalyReport,
    projects: &[Project],
    known: &[KnownPlace],
) -> GrowthCauses {
    // Read once: every contributor is matched against the same recent records.
    let recs = db.lock().audit_records(500, None).unwrap_or_default();
    let inputs: Vec<ContributorInput> = report
        .grew
        .iter()
        .chain(&report.shrank)
        .take(MAX_CONSIDERED)
        .filter(|c| c.kind != ChangeKind::Removed || c.change_bytes != 0)
        .map(|c| ContributorInput {
            path: c.path.clone(),
            change_bytes: c.change_bytes,
            now_bytes: c.now_bytes,
            series: series(db, &report.root, &c.path),
            cleanups: cleanups(&recs, &c.path),
        })
        .collect();
    let growth: u64 = report
        .grew
        .iter()
        .map(|c| c.change_bytes.max(0) as u64)
        .sum();
    let mut causes: Vec<Cause> = explain(&inputs, &project_inputs(projects), known, growth)
        .into_iter()
        .filter(|c| c.direction == sentinel_insight::Direction::Grew)
        .collect();
    causes.truncate(MAX_CAUSES);
    let explained: u64 = causes.iter().map(|c| c.bytes).sum();
    GrowthCauses::Ready {
        root: report.root.clone(),
        since_ms: report.baseline.finished_at_ms,
        net_change_bytes: report.net_change_bytes,
        unexplained_bytes: growth.saturating_sub(explained),
        causes,
    }
}

/// "There is nothing to compare with yet" is an answer, not an error.
pub(crate) fn needs_history(err: &CommandError) -> bool {
    err.kind == ErrorKind::NotFound && err.message.contains("earlier complete analysis")
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use sentinel_devenv::{Artifact, ArtifactKind, Ecosystem};

    use super::*;
    use crate::anomaly::{AnalysisRef, Contributor, Driver};
    use crate::history::FolderState;

    const GB: i64 = 1024 * 1024 * 1024;

    fn contributor(path: &str, change: i64) -> Contributor {
        Contributor {
            path: path.into(),
            kind: ChangeKind::Grew,
            change_bytes: change,
            now_bytes: change.unsigned_abs(),
            before_bytes: Some(0),
            baseline: FolderState::Known,
            share_of_net_change: None,
            driver: Driver::WholeFolder,
            classification: None,
        }
    }

    fn report(grew: Vec<Contributor>) -> AnomalyReport {
        let r = AnalysisRef {
            scan_id: 1,
            finished_at_ms: 1000,
            total_bytes: 0,
        };
        AnomalyReport {
            root: r"D:\".into(),
            baseline: r.clone(),
            current: AnalysisRef {
                scan_id: 2,
                finished_at_ms: 2000,
                total_bytes: 0,
            },
            net_change_bytes: grew.iter().map(|c| c.change_bytes).sum(),
            grew,
            shrank: vec![],
            unattributed_bytes: 0,
            large_files: vec![],
            reporting_threshold_bytes: 0,
            caveats: vec![],
        }
    }

    fn project() -> Project {
        Project {
            path: r"D:\Projects\app".into(),
            name: "app".into(),
            ecosystems: vec![Ecosystem::Rust],
            package_managers: vec![],
            markers: vec![],
            runtimes: vec![],
            git: true,
            last_activity_ms: None,
            total_bytes: None,
            artifacts: vec![Artifact {
                kind: ArtifactKind::CargoTarget,
                path: r"D:\Projects\app\target".into(),
                bytes: None,
                restored_by: "cargo build".into(),
            }],
            warnings: vec![],
        }
    }

    #[test]
    fn names_below_ignores_letter_case_on_windows_paths() {
        assert_eq!(
            names_below(r"D:\Projects", r"d:\projects\App\target").unwrap(),
            vec!["App", "target"]
        );
        assert!(names_below(r"D:\Projects", r"D:\Other\x").is_none());
        assert!(names_below(r"D:\Projects", r"D:\Projects").is_none());
    }

    #[test]
    fn names_the_project_and_keeps_only_the_top_three_with_the_rest_unexplained() {
        let db = Db::in_memory();
        let r = report(vec![
            contributor(r"D:\Projects\app\target", 20 * GB),
            contributor(r"D:\a", 4 * GB),
            contributor(r"D:\b", 3 * GB),
            contributor(r"D:\c", 2 * GB),
        ]);
        let GrowthCauses::Ready {
            causes,
            unexplained_bytes,
            since_ms,
            ..
        } = build(&db, &r, &[project()], &[])
        else {
            panic!("expected an answer");
        };
        assert_eq!(since_ms, 1000);
        assert_eq!(causes.len(), 3);
        assert!(
            matches!(&causes[0].kind, CauseKind::ProjectArtifact { project, .. } if project == "app")
        );
        assert_eq!(
            unexplained_bytes,
            2 * GB as u64,
            "the fourth folder is stated as unexplained, not dropped silently"
        );
    }

    #[test]
    fn a_missing_earlier_analysis_is_an_answer_not_an_error() {
        let e = CommandError::new(
            ErrorKind::NotFound,
            "There is no earlier complete analysis of this drive to compare with.",
        );
        assert!(needs_history(&e));
        assert!(!needs_history(&CommandError::new(
            ErrorKind::NotFound,
            "There is no analysis yet."
        )));
    }

    #[test]
    fn a_recorded_cleanup_under_the_folder_becomes_a_mark() {
        let db = Db::in_memory();
        crate::audit::record(
            &db,
            &sentinel_store::NewAuditRecord {
                at_ms: 1234,
                operation_id: "op".into(),
                kind: AuditKind::Delete,
                provider: Some("project-artifacts".into()),
                user: "u".into(),
                items: 1,
                bytes: 1,
                policy: "p".into(),
                approval: sentinel_store::Approval::UserApproved,
                outcome: sentinel_store::Outcome::Succeeded,
                errors: vec![],
                details: serde_json::json!({ "deleted": [{ "path": r"D:\Projects\app\target\debug" }] }),
            },
        )
        .unwrap();
        assert_eq!(
            cleanups(
                &db.lock().audit_records(500, None).unwrap(),
                r"D:\Projects\app\target"
            )
            .len(),
            1
        );
        assert!(
            cleanups(
                &db.lock().audit_records(500, None).unwrap(),
                r"D:\Projects\other"
            )
            .is_empty()
        );
    }
}
