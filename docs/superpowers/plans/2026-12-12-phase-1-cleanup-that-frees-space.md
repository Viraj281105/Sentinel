# Phase 1: Cleanup That Frees Space Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A developer can reclaim measured free space from rebuildable output on any fixed drive, with honest numbers, then get undo on every drive through per-drive quarantine.

**Architecture:** New crate `sentinel-delete` (irreversible code isolated) consumes `sentinel-cleanup` assessments; providers opt in with `ProviderInfo.rebuildable`. Tool-cache locations come from approved, re-validated roots stored in the profile database. Per-drive quarantine extends `sentinel-quarantine`.

**Tech Stack:** Rust 2024 (MSRV 1.90), `windows` 0.62 (already a dependency), rusqlite via `sentinel-store`, ts-rs bindings, React/TypeScript with Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-1-cleanup-that-frees-space.md`

## Global Constraints

- Windows only; unelevated; no network use; no telemetry.
- `sentinel-cleanup` must keep containing no call that modifies the filesystem.
- Audit record `Started` is written before anything is touched; if it cannot be written, nothing happens.
- Protected locations (Documents, Desktop, Downloads, Git data, `.env`, SSH/cloud credentials, browser profiles, virtual disks) can never be lowered by any setting, approval or plugin.
- Plugins never qualify for deletion (ADR 0002).
- `idle_days` is 1 to 365, default 90.
- Checks that must pass before every commit: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (regenerates `src/bindings`; commit changes), `npm run typecheck`, `npm run lint`, `npm test`.
- No `unwrap`/`expect` in non-test code (workspace lint).
- Tests first for anything that moves or deletes; each security test must be shown to fail against a deliberately broken implementation, as `docs/ROADMAP.md` Phase 12 did.

## Review Focus

- A directory junction or symlink inside a deletable folder points to `C:\Users\<me>\Documents`: nothing outside the item is touched.
- A cache environment variable points at a drive root, a user folder or a parent of Git repos: refused, not offered.
- Two items share hard links (Cargo `target`): the plan's estimate does not count shared bytes twice and the measured gain is shown beside it.
- The drive is full and the audit database cannot be written: nothing is deleted, the error says why.
- The system clock moves back a month: nothing is purged early.

---

### Task 1: Honest space measurement

**Files:**
- Modify: `crates/sentinel-scanner/src/drives.rs`
- Modify: `src-tauri/src/commands/quarantine.rs`, `src-tauri/src/recovery.rs`
- Modify: `src/pages/Cleanup.tsx` (result text), `src/pages/Cleanup.test.tsx`
- Test: `crates/sentinel-scanner/tests/drives.rs`

**Interfaces:**
- Produces: `pub fn free_bytes(root: &str) -> Option<u64>` in `drives.rs`; `CleanupRunResponse.moved_bytes: u64`, `.deleted_bytes: u64`, `.free_gained_bytes: Option<i64>` (signed: free space can fall during a run).

- [ ] **Step 1: Write failing test `free_bytes_matches_query_drive`** asserting `free_bytes(r"C:\") == query_drive(r"C:\").space.map(|s| s.free_bytes)` and `free_bytes("Z:\\nonexistent") == None`.
- [ ] **Step 2: Run** `cargo test -p sentinel-scanner free_bytes` → FAIL (function not defined).
- [ ] **Step 3: Implement `free_bytes`** as a wrapper over `query_drive`.
- [ ] **Step 4: Write failing UI test `result_never_says_freed_for_quarantined_bytes`** in `Cleanup.test.tsx`: render a run response with `movedBytes: 5e9, deletedBytes: 0, freeGainedBytes: 0`; assert text matches `/moved 5\.0 GB to quarantine/` and `/free space gained: 0 B/` and does not match `/freed/i`.
- [ ] **Step 5: Change `cleanup_run` and `run_recovery_plan`** to read `free_bytes` of each affected drive before and after and fill the three fields; update `Cleanup.tsx` and the plan screen wording ("frees about" becomes "would move about … (frees nothing until deleted)" for quarantine, "would free about …" only for delete).
- [ ] **Step 6: Run all checks; commit** `fix(cleanup): report moved, deleted and measured free space separately`.

### Task 2: Preview refuses what the run refuses (1.4)

**Files:**
- Modify: `crates/sentinel-cleanup/src/preview.rs`, `crates/sentinel-quarantine/src/lib.rs`
- Test: `crates/sentinel-cleanup/tests/preview.rs`

**Interfaces:**
- Produces: `pub fn refusal_reasons_knowable_at_preview(path: &Path, quarantine_volume: Option<&str>) -> Option<String>` in `sentinel-cleanup`, used by both preview and `move_one`.

- [ ] **Step 1: Write failing tests** `preview_marks_other_drive_item_skipped_when_quarantine_is_elsewhere` and `preview_and_run_agree_on_every_fixture` (table of fixtures: other drive, symlink, protected descendant; assert `preview` decision equals `assess` decision equals what `move_one` reports).
- [ ] **Step 2: Run** `cargo test -p sentinel-cleanup -p sentinel-quarantine` → FAIL.
- [ ] **Step 3: Move the "different drive" and in-use-knowable checks** into the shared function; call it from `preview()` and from `move_one`.
- [ ] **Step 4: Run tests → PASS; run all checks; commit** `fix(cleanup): preview refuses what the run would refuse`.

### Task 3: `rebuildable` flag on providers

**Files:**
- Modify: `crates/sentinel-cleanup/src/lib.rs`, `providers/package_cache.rs`, `providers/project_artifacts.rs`, `providers/user_temp.rs`, `crates/sentinel-plugins/src/provider.rs`
- Test: each file's `tests` module

**Interfaces:**
- Produces: `ProviderInfo.rebuildable: bool` (default false).

- [ ] **Step 1: Write failing tests** `npm_yarn_pip_and_project_artifacts_are_rebuildable`, `temp_is_not_rebuildable`, `plugin_providers_are_never_rebuildable` (a plugin whose manifest asks for it still yields `false`).
- [ ] **Step 2: Run → FAIL. Step 3: Add the field** (all constructors set it explicitly; plugin provider hard-codes `false`).
- [ ] **Step 4: Run tests and `cargo test --workspace` (bindings) → PASS; commit** `feat(cleanup): providers state whether their output is rebuildable`.

### Task 4: The `sentinel-delete` crate

**Files:**
- Create: `crates/sentinel-delete/Cargo.toml`, `src/lib.rs`, `tests/delete.rs`
- Modify: root `Cargo.toml` (members), `src-tauri/Cargo.toml`

**Interfaces:**
- Consumes: `assess`, `CleanupProvider`, `Policy`, `AuditSink`, `Context` (from quarantine, re-exported or duplicated types moved to `sentinel-store`; choose re-export).
- Produces:
  `pub fn delete_now(policy: &Policy, provider: &dyn CleanupProvider, approved: &[PathBuf], ctx: &Context<'_>, audit: &mut AuditSink<'_>) -> Result<DeleteReport, DeleteError>`;
  `DeleteReport { deleted: Vec<DeletedItem>, skipped: Vec<SkippedItem>, bytes_deleted: u64 }`; `DeleteError::{NotRebuildable(String), AuditUnavailable(String), Io{..}}`; `AuditKind::Delete` added in `sentinel-store`.

- [ ] **Step 1: Write failing tests in `tests/delete.rs`:** `refuses_provider_that_is_not_rebuildable`; `delete_removes_folder_and_reports_bytes`; `delete_does_not_follow_junction` (junction to a sibling temp dir; sibling content survives); `delete_skips_item_that_gained_protected_file`; `delete_skips_in_use_item` (open file handle without share-delete); `audit_failure_before_start_deletes_nothing`; `crash_leaves_started_record_and_item_intact` (audit sink that errors on the outcome record).
- [ ] **Step 2: Run** `cargo test -p sentinel-delete` → FAIL.
- [ ] **Step 3: Implement `delete_now`:** reject non-rebuildable first; write `Started`; per item re-run `assess`, `ValidatedTarget::open_verified`, then `std::fs::remove_dir_all`/`remove_file`; measure bytes before removal; write one outcome record; never retry.
- [ ] **Step 4: Run → PASS. Step 5: Break it on purpose** (replace removal with a manual recursive walk that follows links) and confirm `delete_does_not_follow_junction` fails; restore. Record this in `docs/SECURITY_REVIEW.md`.
- [ ] **Step 6: Run all checks; commit** `feat(delete): immediate removal of rebuildable output`.

### Task 5: Delete command and two-step confirmation UI

**Files:**
- Create: `src-tauri/src/commands/delete.rs`; modify `commands/mod.rs`, `lib.rs` (handler list), `src/pages/Cleanup.tsx`, `src/components/ConfirmDialog.tsx` (or the existing dialog), `src/lib/api.ts`
- Test: `src/pages/Cleanup.test.tsx`

**Interfaces:**
- Produces: command `cleanup_delete_run(provider_id: String, paths: Vec<String>, confirmation: String) -> Result<CleanupRunResponse, CommandError>`; `confirmation` must equal `"DELETE"` typed by the person, else `CommandError::Refused`.

- [ ] **Step 1: Write failing UI tests** `delete_option_hidden_for_non_rebuildable_provider`, `delete_requires_second_confirmation_typed_word`, `delete_result_shows_measured_gain`.
- [ ] **Step 2: Write failing Rust test** `cleanup_delete_run_rejects_wrong_confirmation`.
- [ ] **Step 3: Implement command and UI** (default button stays "Move to quarantine"; "Delete now (cannot be undone)" is secondary, opens a dialog listing every item then asks for the typed word).
- [ ] **Step 4: Run all checks; run the real app once on a throwaway `node_modules` fixture and record free space before/after in `docs/RELEASING.md`; commit** `feat(cleanup): delete now with a second confirmation`.

### Task 6: Idle period setting (1.6)

**Files:**
- Modify: `src-tauri/src/prefs.rs`, `src-tauri/src/commands/prefs.rs`, `crates/sentinel-cleanup/src/providers/project_artifacts.rs`, `src-tauri/src/recovery.rs`, `src/pages/Settings.tsx`, `src/pages/Projects.tsx`
- Test: `crates/sentinel-cleanup/tests/preview.rs`, `src/pages/Settings.test.tsx` (create)

**Interfaces:**
- Produces: `Preferences.idle_days: u32` (normalized to 1..=365); `ProjectArtifacts::for_projects_with_idle(projects: &[PathBuf], now_ms: i64, idle_days: u32) -> Self` (`for_projects` calls it with `INACTIVE_DAYS`).

- [ ] **Step 1: Write failing tests** `idle_days_is_clamped_to_1_and_365`, `project_idle_for_30_days_is_candidate_at_idle_30_but_not_at_90`, `preview_states_the_idle_period_used`, `changed_idle_days_invalidates_stored_plan`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** setting, provider parameter, text in preview ("idle for at least N days") and plan invalidation.
- [ ] **Step 4: Run all checks; commit** `feat(cleanup): person chooses the idle period for build output`.

### Task 7: Incremental caches in active Rust projects (1.7)

**Files:**
- Create: `crates/sentinel-cleanup/src/providers/cargo_incremental.rs`; modify `providers/mod.rs`
- Test: same file `tests`, `crates/sentinel-cleanup/tests/preview.rs`, `crates/sentinel-delete/tests/delete.rs`

**Interfaces:**
- Produces: `CargoIncremental::for_projects(projects: &[PathBuf], now_ms: i64, idle_days: u32) -> Self`; candidates are `target/<profile>/incremental/<session>` folders whose newest file is older than `idle_days`; `rebuildable = true`; `fn cargo_busy(profile_dir: &Path) -> bool` using `File::try_lock` on `.cargo-lock`.

- [ ] **Step 1: Write failing tests** `only_session_folders_under_incremental_are_candidates`, `session_newer_than_idle_days_is_kept`, `incremental_refused_while_lock_held`, `git_tracked_target_is_never_offered`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** provider and register it for saved projects only.
- [ ] **Step 4: Verify on this repository:** after deleting idle sessions with `delete_now`, `cargo build -p sentinel-safety` succeeds (record result in the PR).
- [ ] **Step 5: Run all checks; commit** `feat(cleanup): idle incremental caches in active Rust projects`.

### Task 8: Relocated caches, approved once (1.5)

**Files:**
- Create: `crates/sentinel-cleanup/src/cache_roots.rs`; `src-tauri/src/commands/cache_roots.rs`
- Modify: `crates/sentinel-store/src/lib.rs` (schema v8), `providers/package_cache.rs`, `src/pages/Cleanup.tsx`
- Test: `crates/sentinel-cleanup/tests/cache_roots.rs`, `crates/sentinel-store/tests/store.rs`

**Interfaces:**
- Produces: `pub struct Suggestion { kind: CacheKind, path: PathBuf, source: String }`; `pub fn suggestions_from(env: &dyn Fn(&str) -> Option<String>) -> Vec<Suggestion>`; `pub fn validate_root(kind: CacheKind, path: &Path, policy: &Policy) -> Result<PathBuf, RootRefusal>`; `PackageCache::with_approved_roots(kind, roots: Vec<PathBuf>)`; store methods `approve_cache_root`, `approved_cache_roots`, `forget_cache_root`.

- [ ] **Step 1: Write failing tests** `env_var_is_only_a_suggestion`, `suggestion_in_protected_location_is_refused`, `drive_root_is_refused`, `junction_root_is_refused`, `root_without_expected_child_names_is_refused`, `approved_root_revalidated_each_use_and_dropped_when_invalid`, `store_v8_migrates_from_v7`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** suggestion reading from process environment and `HKCU\Environment` (via `winreg`, already a dependency), validation, store table and provider wiring; never read `.npmrc`.
- [ ] **Step 4: UI:** "Found a cache elsewhere: D:\npm-cache (from npm_config_cache). Use it?" with Approve/Ignore; test `unapproved_suggestion_is_not_cleaned`.
- [ ] **Step 5: Run all checks; commit** `feat(cleanup): find relocated package caches, approved once`.

### Task 9: Hard-linked files counted once (1.8)

**Files:**
- Modify: `crates/sentinel-cleanup/src/preview.rs`, `crates/sentinel-scanner/src/dirent.rs` (file id), `docs/ARCHITECTURE.md`
- Test: `crates/sentinel-cleanup/tests/preview.rs`

**Interfaces:**
- Produces: `PreviewItem.freeable_bytes: u64`; helper `fn file_identity(path: &Path) -> io::Result<(u64 /*volume serial*/, u64 /*index*/, u32 /*links*/)>`.

- [ ] **Step 1: Write failing tests** `two_links_inside_item_count_once`, `file_with_link_outside_item_counts_zero`, `estimate_matches_measured_free_space_change_on_fixture` (hard-link fixture on a scratch folder; tolerance 1% or 1 MiB).
- [ ] **Step 2: Run → FAIL. Step 3: Implement** with `GetFileInformationByHandle`; use `freeable_bytes` in the planner and UI.
- [ ] **Step 4: Run all checks; commit** `fix(cleanup): hard links no longer overstate what removal frees`.

### Task 10: Per-drive quarantine (1.1)

**Files:**
- Create: `crates/sentinel-quarantine/src/acl.rs`
- Modify: `crates/sentinel-quarantine/src/lib.rs`, `src-tauri/src/commands/quarantine.rs`, `src-tauri/src/lib.rs`, `docs/THREAT_MODEL.md`
- Test: `crates/sentinel-quarantine/tests/executor.rs`, `tests/volume.rs` (create)

**Interfaces:**
- Produces: `Quarantine::for_volume(volume_root: &Path) -> Result<Quarantine, QuarantineError>`; `acl::create_owner_only(dir: &Path) -> io::Result<()>`; `acl::verify_owner_only(dir: &Path) -> Result<(), QuarantineError>`; `Manifest.volume: String`; command `quarantine_contents` lists every volume.

- [ ] **Step 1: Write failing tests** `item_on_second_volume_moves_and_restores` (needs a second volume; use a VHD fixture created in the test or mark `#[ignore]` with a documented manual run), `precreated_folder_is_refused`, `foreign_owned_folder_is_refused`, `reparse_point_folder_is_refused`, `manifest_seal_mismatch_blocks_restore`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** ACL creation/verification with `windows::Win32::Security`, per-volume selection in `quarantine()`, manifest `volume` and HMAC seal (key in store setting `quarantine_seal_key`, generated with `uuid`/OS randomness).
- [ ] **Step 4: Update** `THREAT_MODEL.md` (new rows) and `SECURITY_REVIEW.md`; run all checks; commit** `feat(quarantine): per-drive quarantine with owner-only folders`.

### Task 11: Delete from quarantine and live purge (1.3b)

**Files:**
- Modify: `crates/sentinel-quarantine/src/lib.rs`, `src-tauri/src/commands/quarantine.rs`, `src-tauri/src/lib.rs`, `crates/sentinel-store/src/lib.rs`, `src/pages/Cleanup.tsx`
- Test: `crates/sentinel-quarantine/tests/executor.rs`

**Interfaces:**
- Produces: `Quarantine::purge_operation(&self, ctx, audit, operation_id: &str) -> Result<PurgeReport, QuarantineError>` (audit marks `early`); `fn clock_is_plausible(now_ms: i64, last_seen_ms: i64) -> bool` (false if `now < last_seen - 24h`); an hourly purge task started with the app.

- [ ] **Step 1: Write failing tests** `purge_operation_removes_only_that_operation`, `purge_skipped_when_clock_goes_back`, `purge_operation_does_not_follow_links`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement**, store `last_seen_ms` hourly, show banner when skipped.
- [ ] **Step 4: Run all checks; commit** `feat(quarantine): delete now from quarantine and purge while running`.

### Task 12: Docs, review and release gate

**Files:**
- Modify: `docs/SAFETY_MODEL.md`, `docs/THREAT_MODEL.md`, `docs/SECURITY_REVIEW.md`, `docs/ROADMAP.md`, `docs/adr/0002-delete-rebuildable-output.md` (status: implemented), `README.md`, `CHANGELOG.md`

- [ ] **Step 1: Update documents** listed in the spec's last section.
- [ ] **Step 2: Run** `/code-review high` and the security review on the whole phase diff; fix real findings with failing tests first.
- [ ] **Step 3: Run Archify analysis** with `ARCHIFY_UPDATE_CHECK_DISABLED=1`, report into `docs/ANALYSIS.md`.
- [ ] **Step 4: Hand-test on the real machine:** plan "free 10 GB" across C: and D:, delete, compare measured gain to estimate; record in `docs/RELEASING.md`. Ask the maintainer before pushing or opening a PR.
