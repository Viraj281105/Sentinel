# Phase 4: Developer Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sentinel recognises and safely cleans the caches of the tools a developer actually has, each only after a real-machine measurement.

**Architecture:** A table-driven `ToolCache` provider replaces per-tool code; each row is data plus tests. Per-item approval types are excluded from plans. Git worktrees are read-only discovery with a command shown.

**Tech Stack:** Rust 2024, existing `sentinel-cleanup`, Phase 1 `rebuildable` and approved roots, React/TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-4-developer-coverage.md`

## Global Constraints

- Requires Phase 1 merged (`ProviderInfo.rebuildable`, approved cache roots, `sentinel-delete`).
- A row ships `can_clean: false` until its fixture test and a real-machine measurement are recorded in `docs/ANALYSIS.md`.
- Only exact named child folders are candidates; `ChildRule::All` is allowed only for `uv-cache`.
- Per-item-approval providers never enter a recovery plan and never use delete-now.
- Sentinel never runs package-manager commands; it shows them.
- Standard checks before every commit (see Phase 1 plan).

## Review Focus

- User files that live beside caches (`gradle.properties`, `init.d`, `.cargo\bin`, `GOPATH\src`, `.conda\envs`) are never offered.
- A tool is installed on a non-default drive: found only through an approved root.
- A cache is in use by a running build: item skipped as in use, not an error.
- Two providers see the same folder (Gradle caches and the existing JVM analysis): counted once in a plan.
- Recycle Bin on a drive with BitLocker or a network drive: refused with a reason.

---

### Task 1: Generic `ToolCache` and migration of `PackageCache`

**Files:**
- Create: `crates/sentinel-cleanup/src/providers/tool_cache.rs`
- Modify: `providers/mod.rs`, `providers/package_cache.rs`, `crates/sentinel-cleanup/src/lib.rs`
- Test: `crates/sentinel-cleanup/tests/preview.rs`, `tool_cache.rs` tests

**Interfaces:**
- Produces: `ToolSpec`, `ChildRule`, `RootSpec`, `ToolCache::for_spec(&ToolSpec, &[PathBuf]) -> ToolCache`; `ProviderInfo.per_item_approval: bool`; `pub fn builtin_specs() -> &'static [ToolSpec]`.

- [ ] **Step 1: Write failing tests** `existing_package_cache_tests_still_pass_through_toolspec` (copy the current npm/yarn/pip candidate tests against `ToolCache`), `all_child_rule_only_on_allowed_specs`, `unlisted_child_is_never_candidate`, `unset_root_yields_no_roots`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** `ToolCache` and re-express npm, Yarn, pip, pnpm as rows; keep `PackageCache` as a thin alias until callers move.
- [ ] **Step 4: Run all checks; commit** `refactor(cleanup): table-driven tool caches`.

### Task 2: Cargo, Go and uv rows

**Files:**
- Modify: `providers/tool_cache.rs` (rows), `docs/ANALYSIS.md`
- Test: `crates/sentinel-cleanup/tests/tool_rows.rs` (create)

- [ ] **Step 1: Write failing fixture tests** `cargo_registry_offers_cache_and_src_only`, `cargo_bin_is_never_candidate`, `cargo_git_offers_checkouts_and_db_only`, `go_build_offers_two_hex_folders_only`, `go_mod_offers_download_cache_only`, `go_src_is_never_candidate`, `uv_cache_all_children_offered`.
- [ ] **Step 2: Run → FAIL. Step 3: Add rows** as `can_clean: false`.
- [ ] **Step 4: Measure on the real machine** with `cargo run -p sentinel-cleanup --example breakdown`-style example `tool_preview`; record sizes and a regeneration check (`cargo fetch`, `go build`) in `docs/ANALYSIS.md`.
- [ ] **Step 5: Flip `can_clean: true`** for rows whose regeneration check passed; run all checks; commit `feat(cleanup): Cargo, Go and uv caches`.

### Task 3: NuGet, Gradle, Maven, Playwright, conda rows

**Files:**
- Modify: `providers/tool_cache.rs`, `crates/sentinel-devenv/src/jvm.rs` (declared versions input), `docs/ANALYSIS.md`
- Test: `crates/sentinel-cleanup/tests/tool_rows.rs`

- [ ] **Step 1: Write failing tests** `nuget_http_cache_offered_packages_folder_low_risk`, `gradle_user_files_are_never_candidates`, `gradle_wrapper_dist_only_unused_versions` (fed by `JvmCaches` declared versions), `maven_only_versions_no_project_declares`, `playwright_offers_browser_folders_only`, `conda_envs_never_candidate`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** rows; Gradle/Maven use the existing analysis of unused versions as an extra filter (`is_candidate` consults a `HashSet` built at construction).
- [ ] **Step 4: Measure and flip flags as in Task 2; commit** `feat(cleanup): NuGet, Gradle, Maven, Playwright and conda caches`.

### Task 4: IDE logs, crash dumps

**Files:**
- Modify: `providers/tool_cache.rs`
- Test: `crates/sentinel-cleanup/tests/tool_rows.rs`

- [ ] **Step 1: Write failing tests** `ide_logs_offers_logs_folder_only`, `crash_dumps_older_than_7_days_only`, `wer_archive_not_queue`.
- [ ] **Step 2: Implement rows (`Safe`, `min_age_days` per spec), measure, flip flags; run all checks; commit** `feat(cleanup): IDE logs and crash dumps`.

### Task 5: Per-item approval providers: Android emulators, AI model caches

**Files:**
- Create: `providers/android.rs`, `providers/model_cache.rs`
- Modify: `crates/sentinel-cleanup/src/planner.rs`, `src/pages/Cleanup.tsx`
- Test: `crates/sentinel-cleanup/tests/planner.rs`, `src/pages/Cleanup.test.tsx`

**Interfaces:**
- Produces: providers with `per_item_approval: true`; planner filter `candidates_from_preview` skips them.

- [ ] **Step 1: Write failing tests** `per_item_providers_never_in_a_plan`, `avd_user_data_is_never_candidate_only_system_images` , `huggingface_offers_model_folders_not_token_file` (the `token` file under `~\.cache\huggingface` is never listed), `ollama_models_offered_per_item`, UI `per_item_requires_ticking_each_item`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement providers** (Android: `sdk\system-images\*` only; AVD folders listed analysis-only), planner filter and UI.
- [ ] **Step 4: Run all checks; commit** `feat(cleanup): emulator images and AI model caches with per-item approval`.

### Task 6: Stale Git worktrees (read-only discovery)

**Files:**
- Create: `crates/sentinel-devenv/src/worktrees.rs`; `src/pages/Projects.tsx` section
- Modify: `crates/sentinel-devenv/src/git.rs`
- Test: `crates/sentinel-devenv/tests/worktrees.rs`

**Interfaces:**
- Produces: `pub fn stale_worktrees(repo: &Path, idle_days: u32, now_ms: i64) -> Result<Vec<Worktree { path: PathBuf, branch: Option<String>, last_activity_ms: i64, merged: bool, clean: bool }>, GitError>`; `Worktree::removal_command(&self) -> String` returning `git worktree remove "<path>"`.

- [ ] **Step 1: Write failing tests** with a fixture repo built by `git` in a temp dir: `dirty_or_untracked_worktree_not_offered`, `merged_clean_idle_worktree_offered`, `unmerged_branch_not_offered`, `worktree_with_open_file_not_offered`, `paths_with_quotes_are_escaped_in_command`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** with fixed-argument `git` calls (no shell, `GIT_OPTIONAL_LOCKS=0`).
- [ ] **Step 4: UI list with copyable command; run all checks; commit** `feat(projects): show stale Git worktrees with the removal command`.

### Task 7: Recycle Bin (per-item approval)

**Files:**
- Create: `crates/sentinel-cleanup/src/providers/recycle_bin.rs`, `src-tauri/src/commands/recycle.rs`
- Test: provider tests; command test with a fake emptier trait

**Interfaces:**
- Produces: `trait BinEmptier { fn empty(&self, drive: &str) -> io::Result<()> }`; `SystemBinEmptier` using `SHEmptyRecycleBinW` with `SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI`.

- [ ] **Step 1: Write failing tests** `bin_never_in_plan`, `empty_requires_typed_confirmation`, `network_drive_refused`, `audit_written_before_empty`.
- [ ] **Step 2: Implement; run all checks; commit** `feat(cleanup): Recycle Bin with typed confirmation`.

### Task 8: Study: "still used" build output (4.2) and pnpm guide (4.7)

**Files:**
- Create: `docs/adr/0006-old-build-output.md`; modify `crates/sentinel-containers`-style guided panel for pnpm in `src/pages/Projects.tsx`

- [ ] **Step 1: Read** `cargo-sweep` behaviour (its repository and docs), then test on this repo's `target`: does "older than the last build with the installed toolchain" free space without causing a rebuild? Record numbers.
- [ ] **Step 2: Write the ADR** with go/no-go; no code if no-go.
- [ ] **Step 3: pnpm panel:** show `pnpm store prune` with copy button and "I ran it" re-measure; UI test `pnpm_panel_shows_command_and_remeasures`.
- [ ] **Step 4: Commit** `docs: ADR 0006 and pnpm guidance`.

### Task 9: Docs, security and measurements

- [ ] **Step 1: Update** `README.md` list of cleanable tools, `THREAT_MODEL.md` rows per new provider class, `docs/PLUGIN_AUTHORING.md` (what built-ins now cover), `CHANGELOG.md`.
- [ ] **Step 2: Run `/code-review high` and the security review; fuzz `ToolCache::is_candidate` with random names against the child rule oracle (seeded, like `sentinel-safety/tests/fuzz.rs`).
- [ ] **Step 3: Commit** `docs: phase 4`.
