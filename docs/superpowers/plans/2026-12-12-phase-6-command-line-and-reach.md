# Phase 6: Command Line and Reach Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything Sentinel does safely in the window can be scripted from a `sentinel` command, with the same checks and audit trail, plus shareable redacted reports and a named holder for in-use items.

**Architecture:** Move the Tauri-free modules of `src-tauri` into `crates/sentinel-engine`; the app and the new `crates/sentinel-cli` both depend on it. The CLI is a thin argument layer. Mutating commands serialise through a named mutex.

**Tech Stack:** Rust 2024, `clap` (vetted first), `windows` 0.62 (Restart Manager), existing crates.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-6-command-line-and-reach.md`

## Global Constraints

- Task 1 changes no behaviour: every existing test passes unchanged before and after.
- Exit codes: 0 success, 1 nothing to do, 2 usage, 3 refused by policy, 4 partial, 5 audit unavailable or busy, 10 internal.
- `clean` never prompts; it needs `--yes`; `--delete` additionally needs `--i-understand-this-cannot-be-undone`.
- A plan file is valid for 1 hour and only if a fresh re-preview reproduces its fingerprint.
- Reports never contain file contents or file names inside folders.
- Before adding `clap`, state where it fetches from, review its advisories (`cargo audit`) and get the maintainer's yes.
- Standard checks before every commit (see Phase 1 plan).

## Review Focus

- Two `sentinel clean` runs started together, or one beside the GUI: one waits, the other reports busy or completes; no item moved twice.
- Output piped to a file or `--json` on a non-UTF-8 console: valid JSON, paths escaped.
- Paths with spaces, unicode and very long names in plan files and reports.
- Interrupted `clean` (Ctrl+C): audit shows `Started` and an honest outcome; rerun is safe.
- Redacted report of a profile whose user name is a common word (`admin`): replaced only as a path segment under the profile, not everywhere the word appears.

---

### Task 1: Extract `sentinel-engine`

**Files:**
- Create: `crates/sentinel-engine/Cargo.toml`, `src/lib.rs`
- Move: `src-tauri/src/{anomaly,audit,db,history,plugins,prefs,query,recovery,scans}.rs` to `crates/sentinel-engine/src/`
- Modify: root `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs` (`pub use sentinel_engine::*` per module), `src-tauri/src/commands/*.rs` imports
- Test: all existing tests

**Interfaces:**
- Produces: `sentinel_engine::{anomaly, audit, db, history, plugins, prefs, query, recovery, scans}` with unchanged public items; ts-rs bindings still generate to `src/bindings` (check the export path in each `#[ts(export)]` attribute and `TS_RS_EXPORT_DIR`).

- [ ] **Step 1: Run the baseline** `cargo test --workspace` and `npm test`; save the counts (492 Rust tests at the last record) to compare.
- [ ] **Step 2: Move one module at a time** (`prefs`, `db`, `audit`, `history`, `anomaly`, `plugins`, `query`, `recovery`, `scans`), running `cargo test --workspace` after each; if a module needs `tauri::`, stop and leave only that seam in the app.
- [ ] **Step 3: Split `scans.rs`** only at existing seams if it compiles without logic changes; otherwise leave it and record why.
- [ ] **Step 4: Run all checks; compare test counts and `git diff --stat src/bindings` (must be empty); commit** `refactor: move Tauri-free modules into sentinel-engine`.

### Task 2: CLI skeleton, exit codes and `version`/`audit verify`

**Files:**
- Create: `crates/sentinel-cli/Cargo.toml`, `src/main.rs`, `src/exit.rs`, `tests/cli.rs`
- Modify: root `Cargo.toml`

**Interfaces:**
- Produces: `pub enum Exit { Ok = 0, NothingToDo = 1, Usage = 2, Refused = 3, Partial = 4, Busy = 5, Internal = 10 }` with `fn code(self) -> i32`; binary name `sentinel`.

- [ ] **Step 1: Get the maintainer's yes for `clap`;** run `cargo audit` after adding.
- [ ] **Step 2: Write failing tests** with `std::process::Command` on the built binary: `version_prints_semver_and_exits_0`, `unknown_flag_exits_2`, `audit_verify_on_fixture_db_exits_0`, `audit_verify_on_tampered_db_exits_3` (fixture db built in the test with a flipped byte).
- [ ] **Step 3: Implement; run all checks; commit** `feat(cli): sentinel binary with version and audit verify`.

### Task 3: `analyze`, `why`, `report`

**Files:**
- Create: `crates/sentinel-cli/src/{analyze,why,report}.rs`, `crates/sentinel-engine/src/report.rs`
- Test: `crates/sentinel-engine/tests/report.rs`, `crates/sentinel-cli/tests/cli.rs`

**Interfaces:**
- Produces: `sentinel_engine::report::build(store: &Store, redact: bool) -> Report`; `Report::to_markdown(&self) -> String`; `redact_path(path: &str, user: &str, projects: &[String]) -> String`.

- [ ] **Step 1: Write failing tests** `report_contains_no_file_names_inside_folders`, `redacted_report_has_no_user_name`, `redaction_replaces_only_profile_path_segments` (user `admin` and a folder named `administration`), `json_output_is_valid_with_unicode_paths`, `analyze_exits_1_when_nothing_changed`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** (progress to stderr, results to stdout).
- [ ] **Step 4: Run all checks; commit** `feat(cli): analyze, why and report`.

### Task 4: `plan` and `clean`

**Files:**
- Create: `crates/sentinel-cli/src/{plan,clean,mutex}.rs`
- Modify: `crates/sentinel-engine/src/recovery.rs` (plan fingerprint)
- Test: `crates/sentinel-cli/tests/cli.rs`, `crates/sentinel-engine/tests/recovery.rs`

**Interfaces:**
- Produces: `PlanFile { version: u32, created_at_ms: i64, idle_days: u32, risk_ceiling: Risk, entries: Vec<PlanFileEntry>, fingerprint: String }`; `fn fingerprint(entries: &[PlanFileEntry], idle_days: u32) -> String` (SHA-256 hex); `MutationGuard::acquire(timeout: Duration) -> Result<MutationGuard, Busy>` on `Local\SentinelMutation` (also taken by the GUI's run commands).

- [ ] **Step 1: Write failing tests** `plan_writes_file_and_moves_nothing`, `clean_refuses_plan_with_wrong_fingerprint`, `clean_refuses_old_plan`, `clean_without_yes_exits_2_without_prompt`, `delete_flag_refused_for_non_rebuildable`, `delete_needs_second_flag`, `second_mutation_waits_then_reports_busy`, `partial_run_exits_4_and_lists_skipped`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** by calling the existing recovery planning and run functions; write audit user as `<name> (cli)`.
- [ ] **Step 4: Make the GUI's `cleanup_run`, `cleanup_delete_run`, `run_recovery_plan`, `quarantine_restore` take `MutationGuard` too;** test `gui_run_reports_busy_while_cli_holds_guard`.
- [ ] **Step 5: Run all checks; commit** `feat(cli): plan and clean with the same safety path`.

### Task 5: `quarantine` subcommands

**Files:**
- Create: `crates/sentinel-cli/src/quarantine.rs`
- Test: `crates/sentinel-cli/tests/cli.rs`

- [ ] **Step 1: Write failing tests** `list_prints_operations_with_expiry`, `restore_never_overwrites_exits_3`, `purge_only_expired_without_flag`, `purge_operation_requires_yes`.
- [ ] **Step 2: Implement over the engine; run all checks; commit** `feat(cli): quarantine list, restore and purge`.

### Task 6: Name the program that holds an item (6.3)

**Files:**
- Create: `crates/sentinel-quarantine/src/holders.rs`
- Modify: `crates/sentinel-quarantine/src/lib.rs` (skip reason), `crates/sentinel-delete/src/lib.rs`
- Test: `crates/sentinel-quarantine/tests/executor.rs`

**Interfaces:**
- Produces: `pub fn holders(path: &Path) -> Vec<String>` (application names only; empty on any failure).

- [ ] **Step 1: Write failing tests** `holder_names_the_test_process_for_an_open_file` (open a file without sharing delete in the test; expect the test binary's name), `holders_empty_when_api_fails`, `skip_reason_names_program_when_known`.
- [ ] **Step 2: Implement with** `RmStartSession`, `RmRegisterResources`, `RmGetList`, `RmEndSession` (ensure `RmEndSession` on every path); **Step 3: run all checks; commit** `feat: name the program holding an item that is in use`.

### Task 7: Community plugins folder (6.4)

**Files:**
- Create: `plugins/community/README.md`, `plugins/community/*.plugin.json` (start with 2 reviewed examples drawn from Phase 4 findings), `crates/sentinel-plugins/tests/community.rs`

- [ ] **Step 1: Write failing test** `every_community_plugin_validates` (iterates the folder; at least one file must exist) and `community_plugins_never_claim_rebuildable_delete`.
- [ ] **Step 2: Add the two manifests;** run the test → PASS; update `docs/PLUGIN_AUTHORING.md` with the contribution rules; commit `docs: community plugin examples with a validation test`.

### Task 8: Packaging, docs and review

**Files:**
- Modify: `src-tauri/tauri.conf.json` or the installer template (add `sentinel.exe` beside the app; optional PATH checkbox default off), `.github/workflows/release.yml` (portable zip includes CLI), `README.md`, `docs/DEVELOPMENT.md`, `docs/RELEASING.md`, `THREAT_MODEL.md`, `CHANGELOG.md`

- [ ] **Step 1: Build the installer locally;** check install, `sentinel version` from a new shell with and without the PATH option, uninstall removes the PATH entry (ask before running installers).
- [ ] **Step 2: Run** `/code-review high` and the security review on the CLI diff; Archify analysis; fix findings with failing tests first.
- [ ] **Step 3: Commit** `docs: command line`.
