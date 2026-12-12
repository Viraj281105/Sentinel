# Phase 3 design: "Why did my disk fill up?"

Written 2026-12-12. Status: **design for approval; nothing is built.** Parent:
[2026-12-01-sentinel-roadmap-design.md](2026-12-01-sentinel-roadmap-design.md) (items 3.1 to 3.5).
Plan: [../plans/2026-12-12-phase-3-why-did-my-disk-fill-up.md](../plans/2026-12-12-phase-3-why-did-my-disk-fill-up.md).

## Problem

Anomaly attribution already traces growth to folders (`src-tauri/src/anomaly.rs`: `AnomalyReport`,
`Contributor`, `Driver`) and history exists (`history.rs`), but the first screen is a drive
summary and the answer needs several clicks. A developer asking "what ate 40 GB this week?" wants
one sentence: *"`D:\Projects\app\target` grew 22 GB (Rust build output of project `app`). It comes
back at about 6 GB a week. Rebuild cost: a full `cargo build`. Safe cleanup: idle incremental caches, 14 GB."*

## Decisions

1. **A pure crate, `sentinel-insight`,** turns data Sentinel already has into causes. No I/O, no
   Tauri, fully unit-tested: input `AnomalyReport`-shaped contributors, the saved project index
   (`sentinel-devenv` detections with artifacts), classifier categories, and `FolderPoint` history.
   Output `Cause` records. Reason: `scans.rs` (1,574 lines) and `anomaly.rs` are already large;
   new logic does not go there, and the crate can later serve the CLI (Phase 6).
2. **Cause kinds:** `ProjectArtifact{project, ecosystem}`, `PackageCache{tool}`, `Runtime{name}`,
   `ContainerDisk{docker|wsl}`, `Other{category}`. Unknown stays unknown: an unattributable
   remainder is stated, never guessed (same rule as the classifier).
3. **Regrowth rate** is a least-squares slope over the folder's size at up to the last 6 complete
   analyses, shown only when there are at least 3 points spanning at least 3 days; the sentence
   says "about N GB a week, from K analyses". Below that it says there is not enough history.
   Shrinks after a cleanup are detected (drop explained by an audit record on the same path) and
   excluded from the slope so cleanup does not read as "negative growth".
4. **Cost to get it back** comes from a small static table keyed by cause kind (rebuild, redownload,
   reindex, nothing) with typical effort in words only, no time estimates that could be wrong.
5. **First screen:** the Overview's first card becomes "What grew since <date>" with the top
   three causes and a "Free this safely" button that opens the Cleanup page with that provider
   or project pre-selected and previewed (read-only until the person confirms).
6. **Scheduled analysis** (3.4): off by default; `scan_schedule` preference `off | daily | weekly`,
   runs only while Sentinel is open or in background mode, at most one drive at a time, uses the
   incremental update when reliable, skipped on battery saver and when the drive is under heavy
   use is not detected (YAGNI: skip detection, just run low priority via
   `THREAD_MODE_BACKGROUND_BEGIN`). Never starts a scan the person cancelled in the last hour.
7. **Alert thresholds** (3.5): preferences `alert_free_percent` (default 10, range 1 to 50) and
   `alert_growth_gb_per_day` (default off). `lowspace.rs` decision logic stays pure and gains a
   growth rule: alert when a drive's free-space slope over the last 24 h projects zero free within
   72 h, once per recovery cycle like today's alert.

## Interfaces

- `sentinel_insight::explain(report: &[ContributorInput], projects: &[ProjectInput], history: &[FolderSeries]) -> Vec<Cause>`
- `Cause { kind: CauseKind, label: String, path: String, grew_bytes: i64, share_of_growth: f32, regrowth_bytes_per_week: Option<u64>, regrowth_basis: Option<u32>, rebuild: RebuildCost, cleanup: Option<CleanupHint> }`
- `CleanupHint { provider_id: Option<String>, project: Option<String>, estimated_bytes: u64 }`
- Command `growth_causes(root: String) -> Vec<Cause>`; preferences `scan_schedule`, `alert_free_percent`, `alert_growth_gb_per_day`.

## Risks and tests

| Risk | Test |
|---|---|
| Regrowth claimed from two points | `no_regrowth_rate_below_three_points` |
| A cleanup reads as negative regrowth | `cleanup_drop_excluded_from_slope` |
| Cause named for a folder that belongs to no known project | `unknown_folder_stays_other` |
| Alert storm | `growth_alert_fires_once_until_recovery` |
| Scheduled scan during a cancelled-by-user window | `schedule_respects_recent_cancel` |

## Non-goals

No predictions beyond the stated slope. No cloud. No per-process disk attribution.
