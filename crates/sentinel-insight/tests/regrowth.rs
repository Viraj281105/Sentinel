#![allow(clippy::unwrap_used, clippy::expect_used)]

use sentinel_insight::{CauseKind, CleanupMark, Point, RebuildKind, rebuild_cost, regrowth};

const DAY: i64 = 86_400_000;
const GB: u64 = 1024 * 1024 * 1024;

fn daily(n: usize, start: u64, per_day: u64) -> Vec<Point> {
    (0..n)
        .map(|i| Point {
            at_ms: i as i64 * DAY,
            bytes: start + per_day * i as u64,
        })
        .collect()
}

#[test]
fn no_regrowth_rate_below_three_points() {
    assert!(regrowth(&daily(2, GB, GB), &[]).is_none());
    assert!(regrowth(&[], &[]).is_none());
}

#[test]
fn no_rate_when_span_under_three_days() {
    let hourly: Vec<Point> = (0..6)
        .map(|i| Point {
            at_ms: i * 3_600_000,
            bytes: GB * (1 + i as u64),
        })
        .collect();
    assert!(regrowth(&hourly, &[]).is_none());
}

#[test]
fn steady_growth_gives_expected_slope() {
    // 10 GB a week, sampled daily.
    let per_day = 10 * GB / 7;
    let r = regrowth(&daily(6, 5 * GB, per_day), &[]).unwrap();
    let want = 10.0 * GB as f64;
    assert!(
        (r.bytes_per_week as f64 - want).abs() / want < 0.01,
        "{}",
        r.bytes_per_week
    );
    assert_eq!(r.basis, 6);
}

#[test]
fn only_the_last_six_points_count() {
    let mut s = daily(10, 0, GB);
    // A burst long ago must not change the recent rate.
    s[0].bytes = 500 * GB;
    let r = regrowth(&s, &[]).unwrap();
    assert_eq!(r.basis, 6);
    let want = 7.0 * GB as f64;
    assert!((r.bytes_per_week as f64 - want).abs() / want < 0.01);
}

#[test]
fn cleanup_drop_excluded_from_slope() {
    // Grows 1 GB/day, is cleaned between day 2 and 3 (drops to 0), grows again at 1 GB/day.
    let s = vec![
        Point {
            at_ms: 0,
            bytes: 10 * GB,
        },
        Point {
            at_ms: DAY,
            bytes: 11 * GB,
        },
        Point {
            at_ms: 2 * DAY,
            bytes: 12 * GB,
        },
        Point {
            at_ms: 3 * DAY,
            bytes: 0,
        },
        Point {
            at_ms: 4 * DAY,
            bytes: GB,
        },
        Point {
            at_ms: 5 * DAY,
            bytes: 2 * GB,
        },
        Point {
            at_ms: 6 * DAY,
            bytes: 3 * GB,
        },
    ];
    let marks = [CleanupMark {
        at_ms: 2 * DAY + DAY / 2,
    }];
    let r = regrowth(&s, &marks).unwrap();
    let want = 7.0 * GB as f64;
    assert!(
        (r.bytes_per_week as f64 - want).abs() / want < 0.01,
        "{}",
        r.bytes_per_week
    );
    assert_eq!(r.basis, 4, "only the points after the cleanup");
}

#[test]
fn without_the_mark_the_drop_would_read_as_noise_so_the_mark_matters() {
    let s = vec![
        Point {
            at_ms: 0,
            bytes: 10 * GB,
        },
        Point {
            at_ms: 2 * DAY,
            bytes: 12 * GB,
        },
        Point {
            at_ms: 4 * DAY,
            bytes: 0,
        },
        Point {
            at_ms: 6 * DAY,
            bytes: GB,
        },
    ];
    assert!(
        regrowth(&s, &[]).is_none(),
        "a falling line is not a regrowth rate"
    );
}

#[test]
fn a_shrinking_folder_has_no_regrowth() {
    let s: Vec<Point> = (0..5)
        .map(|i| Point {
            at_ms: i * DAY,
            bytes: (10 - i as u64) * GB,
        })
        .collect();
    assert!(regrowth(&s, &[]).is_none());
}

#[test]
fn same_day_analyses_in_any_order_do_not_make_a_rate() {
    let s = vec![
        Point {
            at_ms: 5,
            bytes: 3 * GB,
        },
        Point {
            at_ms: 1,
            bytes: GB,
        },
        Point {
            at_ms: 3,
            bytes: 2 * GB,
        },
    ];
    assert!(regrowth(&s, &[]).is_none());
}

#[test]
fn rebuild_cost_for_each_kind_has_text() {
    let kinds = [
        CauseKind::ProjectArtifact {
            project: "p".into(),
            ecosystem: "rust".into(),
        },
        CauseKind::ProjectArtifact {
            project: "p".into(),
            ecosystem: "node".into(),
        },
        CauseKind::PackageCache { tool: "npm".into() },
        CauseKind::Runtime {
            name: "node".into(),
        },
        CauseKind::ContainerDisk {
            engine: "docker".into(),
        },
        CauseKind::Other { category: None },
    ];
    for k in &kinds {
        let c = rebuild_cost(k);
        assert!(!c.text.is_empty() && c.text.ends_with('.'), "{k:?}");
        assert!(
            !c.text.chars().any(|ch| ch.is_ascii_digit()),
            "no durations or numbers: {}",
            c.text
        );
    }
    assert_eq!(rebuild_cost(&kinds[1]).kind, RebuildKind::Redownload);
    assert_eq!(rebuild_cost(&kinds[5]).kind, RebuildKind::Unknown);
}
