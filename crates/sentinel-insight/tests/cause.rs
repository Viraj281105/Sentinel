#![allow(clippy::unwrap_used, clippy::expect_used)]

use sentinel_insight::{
    ArtifactInput, CauseKind, ContributorInput, Direction, KnownPlace, ProjectInput, RebuildKind,
    explain,
};

const GB: i64 = 1024 * 1024 * 1024;

fn c(path: &str, change: i64) -> ContributorInput {
    ContributorInput {
        path: path.into(),
        change_bytes: change,
        now_bytes: change.unsigned_abs(),
        series: vec![],
        cleanups: vec![],
    }
}

fn rust_project() -> ProjectInput {
    ProjectInput {
        name: "app".into(),
        path: r"D:\Projects\app".into(),
        ecosystem: "rust".into(),
        artifacts: vec![ArtifactInput {
            path: r"D:\Projects\app\target".into(),
        }],
    }
}

#[test]
fn target_folder_in_known_rust_project_is_project_artifact() {
    let out = explain(
        &[c(r"D:\Projects\app\target", 22 * GB)],
        &[rust_project()],
        &[],
        22 * GB as u64,
    );
    assert_eq!(out.len(), 1);
    assert!(
        matches!(&out[0].kind, CauseKind::ProjectArtifact { project, ecosystem } if project == "app" && ecosystem == "rust")
    );
    assert_eq!(out[0].rebuild.kind, RebuildKind::Rebuild);
    assert_eq!(
        out[0].cleanup.as_ref().unwrap().provider_id.as_deref(),
        Some("project-artifacts")
    );
    assert_eq!(
        out[0].cleanup.as_ref().unwrap().project.as_deref(),
        Some(r"D:\Projects\app")
    );
}

#[test]
fn incremental_folder_points_at_the_incremental_cleanup() {
    let out = explain(
        &[c(r"D:\Projects\app\target\debug\incremental", 5 * GB)],
        &[rust_project()],
        &[],
        5 * GB as u64,
    );
    assert_eq!(
        out[0].cleanup.as_ref().unwrap().provider_id.as_deref(),
        Some("cargo-incremental")
    );
}

#[test]
fn path_matching_is_by_component_and_ignores_case() {
    // `target2` is not inside `target`; `TARGET` is the same folder.
    let out = explain(
        &[
            c(r"D:\Projects\app\target2", GB),
            c(r"d:\projects\APP\Target\debug", GB),
        ],
        &[rust_project()],
        &[],
        2 * GB as u64,
    );
    let near = out.iter().find(|x| x.path.ends_with("target2")).unwrap();
    assert!(matches!(near.kind, CauseKind::Other { .. }));
    let same = out.iter().find(|x| x.path.ends_with("debug")).unwrap();
    assert!(matches!(same.kind, CauseKind::ProjectArtifact { .. }));
}

#[test]
fn npm_cache_path_is_package_cache_npm() {
    let known = KnownPlace {
        kind: CauseKind::PackageCache { tool: "npm".into() },
        label: "npm cache".into(),
        path: r"C:\Users\u\AppData\Local\npm-cache".into(),
        provider_id: Some("npm-cache".into()),
    };
    let out = explain(
        &[c(r"C:\Users\u\AppData\Local\npm-cache\_cacache", 3 * GB)],
        &[],
        &[known],
        3 * GB as u64,
    );
    assert!(matches!(&out[0].kind, CauseKind::PackageCache { tool } if tool == "npm"));
    assert_eq!(out[0].rebuild.kind, RebuildKind::Redownload);
    assert_eq!(
        out[0].cleanup.as_ref().unwrap().provider_id.as_deref(),
        Some("npm-cache")
    );
}

#[test]
fn unknown_folder_stays_other_with_no_guess() {
    let out = explain(
        &[c(r"D:\stuff\mystery", 4 * GB)],
        &[rust_project()],
        &[],
        4 * GB as u64,
    );
    assert!(matches!(out[0].kind, CauseKind::Other { category: None }));
    assert_eq!(out[0].rebuild.kind, RebuildKind::Unknown);
    assert!(out[0].cleanup.is_none());
}

#[test]
fn shares_sum_to_at_most_one_with_remainder_stated() {
    let out = explain(
        &[c(r"D:\a", 6 * GB), c(r"D:\b", 2 * GB)],
        &[],
        &[],
        10 * GB as u64,
    );
    let sum: f32 = out.iter().filter_map(|x| x.share_of_growth).sum();
    assert!(sum <= 1.0 + f32::EPSILON, "{sum}");
    assert!(
        (sum - 0.8).abs() < 0.001,
        "the remaining 20% is not assigned to anyone: {sum}"
    );
}

#[test]
fn shrink_is_labelled_not_negative_growth() {
    let out = explain(&[c(r"D:\a", -3 * GB), c(r"D:\b", GB)], &[], &[], GB as u64);
    let shrink = out.iter().find(|x| x.path == r"D:\a").unwrap();
    assert_eq!(shrink.direction, Direction::Shrank);
    assert_eq!(shrink.bytes, 3 * GB as u64);
    assert!(shrink.share_of_growth.is_none());
    assert!(shrink.regrowth.is_none());
    assert_eq!(
        out[0].direction,
        Direction::Grew,
        "growth is listed before shrinkage"
    );
}

#[test]
fn a_renamed_folder_is_new_plus_gone_not_inflated_growth() {
    // The caller reports a rename as the old path shrinking and the new one growing by the same amount.
    let out = explain(
        &[c(r"D:\old-name", -5 * GB), c(r"D:\new-name", 5 * GB)],
        &[],
        &[],
        5 * GB as u64,
    );
    let grew: i64 = out
        .iter()
        .filter(|x| x.direction == Direction::Grew)
        .map(|x| x.bytes as i64)
        .sum();
    assert_eq!(grew, 5 * GB, "growth is counted once, not twice");
    assert_eq!(out.len(), 2);
}

#[test]
fn zero_change_is_not_a_cause() {
    assert!(explain(&[c(r"D:\a", 0)], &[], &[], 0).is_empty());
}
