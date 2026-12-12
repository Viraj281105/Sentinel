# Phase 3: Why Did My Disk Fill Up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The first screen answers what grew, which project or tool caused it, how fast it returns, and offers one safe step to reclaim it; scans can run on a schedule and alerts use thresholds the person sets.

**Architecture:** New pure crate `sentinel-insight` builds `Cause` records from existing anomaly, project and history data. Thin Tauri commands expose it; the Overview page renders it. Scheduling and alert logic extend `background.rs` and `lowspace.rs`.

**Tech Stack:** Rust 2024, ts-rs bindings, React/TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-3-why-did-my-disk-fill-up.md`

## Global Constraints

- Read-only features: nothing in this phase moves or deletes files.
- Unknown stays unknown; no guessed causes.
- Scheduled scans and growth alerts are off by default; no new network use.
- `alert_free_percent` range 1 to 50, default 10 (today's fixed value).
- Standard checks before every commit (see Phase 1 plan, Global Constraints).

## Review Focus

- First analysis ever (no history): the screen says so instead of showing empty causes.
- A drive that shrank: causes list what shrank, labelled as shrink.
- Folder renamed between analyses: shown as new plus gone, not as an inflated growth.
- Clock change or analyses on the same day: slope needs a real span of at least 3 days.
- Scheduler running while the person starts a manual analysis: one scan only.

---

### Task 1: `sentinel-insight` crate and cause attribution

**Files:**
- Create: `crates/sentinel-insight/Cargo.toml`, `src/lib.rs`, `src/cause.rs`, `tests/cause.rs`
- Modify: root `Cargo.toml`, `src-tauri/Cargo.toml`

**Interfaces:**
- Produces: `pub fn explain(contributors: &[ContributorInput], projects: &[ProjectInput], series: &[FolderSeries]) -> Vec<Cause>`; types as in the spec.

- [ ] **Step 1: Write failing tests** `target_folder_in_known_rust_project_is_project_artifact`, `npm_cache_path_is_package_cache_npm`, `unknown_folder_stays_other`, `shares_sum_to_at_most_one_with_remainder_stated`, `shrink_is_labelled_not_negative_growth`.
- [ ] **Step 2: Run** `cargo test -p sentinel-insight` → FAIL.
- [ ] **Step 3: Implement** matching by canonical path prefix against `ProjectInput.artifacts` and known cache roots; no I/O.
- [ ] **Step 4: Run → PASS; run all checks; commit** `feat(insight): name the cause of growth in developer terms`.

### Task 2: Regrowth rate and rebuild cost

**Files:**
- Create: `crates/sentinel-insight/src/regrowth.rs`, `src/rebuild.rs`
- Test: `crates/sentinel-insight/tests/regrowth.rs`

**Interfaces:**
- Produces: `pub fn regrowth(series: &[Point], cleanups: &[CleanupMark]) -> Option<Regrowth { bytes_per_week: u64, basis: u32 }>`; `pub fn rebuild_cost(kind: &CauseKind) -> RebuildCost` (enum `Rebuild | Redownload | Reindex | Nothing` plus one sentence).

- [ ] **Step 1: Write failing tests** `no_regrowth_rate_below_three_points`, `no_rate_when_span_under_three_days`, `steady_growth_gives_expected_slope` (10 GB/week fixture within 1%), `cleanup_drop_excluded_from_slope`, `rebuild_cost_for_each_kind_has_text`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** least squares on the last 6 points with exclusion of intervals containing a cleanup mark.
- [ ] **Step 4: Run all checks; commit** `feat(insight): regrowth rate and rebuild cost`.

### Task 3: Command and first-screen card

**Files:**
- Create: `src-tauri/src/commands/insight.rs`, `src/components/GrowthCauses.tsx`, `src/components/GrowthCauses.test.tsx`
- Modify: `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`, `src/pages/Overview.tsx`, `src/pages/Overview.test.tsx`

**Interfaces:**
- Consumes: `explain`, `regrowth`. Produces: command `growth_causes(root: String) -> Result<Vec<Cause>, CommandError>`.

- [ ] **Step 1: Write failing UI tests** `shows_top_three_causes_with_sentence`, `shows_not_enough_history_when_one_analysis`, `free_this_safely_navigates_to_cleanup_with_provider`, `no_cause_card_when_nothing_grew`.
- [ ] **Step 2: Implement** the command (loads anomaly report, saved project searches, folder history; calls `explain`) and the card; "Free this safely" navigates with `{providerId, project}` state and the Cleanup page auto-runs its read-only preview.
- [ ] **Step 3: Run all checks; check in a headless browser against the mock at 1280×820 and 960×600** (no sideways scroll); commit `feat(ui): what grew is the first thing Overview shows`.

### Task 4: User-set alert thresholds (3.5)

**Files:**
- Modify: `src-tauri/src/lowspace.rs`, `src-tauri/src/prefs.rs`, `src/pages/Settings.tsx`
- Test: `src-tauri/src/lowspace.rs` tests

**Interfaces:**
- Produces: `Preferences.alert_free_percent: u8`, `.alert_growth_gb_per_day: Option<u32>`; `pub fn should_alert(state: &AlertState, sample: &Sample, rules: &Rules) -> Option<AlertKind>` where `AlertKind::{LowFree, FastGrowth}`.

- [ ] **Step 1: Write failing tests** `threshold_is_clamped_1_to_50`, `low_free_uses_configured_percent`, `growth_alert_when_projected_empty_within_72h`, `growth_alert_fires_once_until_recovery`, `notification_names_only_drive_and_free_space`.
- [ ] **Step 2: Implement; Step 3: Run all checks; commit** `feat(alerts): thresholds the person sets`.

### Task 5: Scheduled analysis (3.4)

**Files:**
- Modify: `src-tauri/src/background.rs`, `src-tauri/src/scans.rs` (entry point only), `src-tauri/src/prefs.rs`, `src/pages/Settings.tsx`
- Create: `src-tauri/src/schedule.rs`
- Test: `src-tauri/src/schedule.rs` tests

**Interfaces:**
- Produces: `pub enum ScanSchedule { Off, Daily, Weekly }`; `pub fn due(schedule: ScanSchedule, last_run_ms: Option<i64>, now_ms: i64, last_cancel_ms: Option<i64>, scan_running: bool) -> bool`.

- [ ] **Step 1: Write failing tests** `off_is_never_due`, `daily_due_after_24h`, `not_due_within_an_hour_of_cancel`, `not_due_while_scan_running`, `default_preference_is_off`.
- [ ] **Step 2: Implement** `due` and the timer (checks every 15 min with the low-space timer), run incremental update when reliable else full analysis at background thread priority; UI toggle with plain text.
- [ ] **Step 3: Run all checks; hand-test in the real app with a 1-minute test override env var `SENTINEL_SCHEDULE_TEST_MINUTES` that exists only in debug builds** (ask first); commit `feat(scan): optional scheduled analysis`.

### Task 6: Docs and review

- [ ] **Step 1: Update** `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CHANGELOG.md`, accessibility check of the new card (names, contrast tests), Archify run.
- [ ] **Step 2: Run** `/code-review high`; fix real findings; commit `docs: phase 3`.
