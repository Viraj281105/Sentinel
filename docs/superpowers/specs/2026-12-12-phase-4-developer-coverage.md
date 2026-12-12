# Phase 4 design: developer coverage

Written 2026-12-12. Status: **design for approval; nothing is built.** Parent:
[2026-12-01-sentinel-roadmap-design.md](2026-12-01-sentinel-roadmap-design.md) (items 4.1 to 4.9).
Plan: [../plans/2026-12-12-phase-4-developer-coverage.md](../plans/2026-12-12-phase-4-developer-coverage.md).
Depends on Phase 1 (`rebuildable` flag, approved cache roots, `sentinel-delete`).

## Problem

Cleanup knows temp files, npm/Yarn/pip caches and inactive project output. A developer's disk
also holds Cargo registry and git checkouts, NuGet, Gradle/Maven, Go, Playwright browsers,
conda/uv, AI model caches, Android emulators, stale Git worktrees and IDE caches. Each is a
separate tool with its own layout, so a wrong rule is the main risk.

## Decisions

1. **One generic table-driven provider, `ToolCache`,** replaces per-tool copies of
   `PackageCache`'s logic. A `ToolSpec` declares: id, name, default root(s), env var that may
   suggest a root (Phase 1 approval flow), the **exact child folder names** that are candidates,
   `min_age_days`, `risk`, `rebuildable`, `on_removal` text, and `can_clean`. Everything outside the
   named children is never listed. Existing `PackageCache` becomes three `ToolSpec` rows; its
   tests must keep passing unchanged (regression gate).
2. **Measure on real machines before each row is enabled.** A row ships `can_clean: false`
   (analysis only) until a fixture test and one real-machine run (size, age, regeneration check)
   are recorded in `docs/ANALYSIS.md`. The plan's tasks flip the flag.
3. **Rows in this phase** (names exact; verify each against the tool's current layout when
   building, since layouts change):

   | Id | Default root | Candidate children | Risk | Rebuildable |
   |---|---|---|---|---|
   | `cargo-registry` | `%CARGO_HOME%\registry` | `cache`, `src` | Safe | yes (re-download) |
   | `cargo-git` | `%CARGO_HOME%\git` | `checkouts`, `db` | Low | yes |
   | `nuget-http` | `%LOCALAPPDATA%\NuGet` | `v3-cache`, `plugins-cache` | Safe | yes |
   | `nuget-packages` | `%USERPROFILE%\.nuget` | `packages` | Low (restore needed per project) | yes |
   | `gradle-caches` | `%GRADLE_USER_HOME%` (default `~\.gradle`) | `caches`, `wrapper\dists` older versions only | Low | yes |
   | `go-build` | `%LOCALAPPDATA%\go-build` | all 2-hex folders | Safe | yes |
   | `go-mod` | `%GOPATH%\pkg` | `mod\cache\download` | Low | yes |
   | `playwright` | `%LOCALAPPDATA%\ms-playwright` | `chromium-*`, `firefox-*`, `webkit-*` | Low | yes |
   | `uv-cache` | `%LOCALAPPDATA%\uv\cache` | all | Safe | yes |
   | `conda-pkgs` | `%USERPROFILE%\.conda\pkgs` (or approved) | all except `cache` index lock | Low | yes |
   | `ide-logs` | VS Code and JetBrains log folders | `logs` only | Safe | yes |

   Maven (`~\.m2\repository`) and Gradle already have read-only analysis (`jvm.rs`); they gain
   cleaning only for versions no searched project declares.
4. **Per-item approval types** (never in a "free up N GB" plan, never deleted at once):
   Android emulator images/AVDs (4.3) and AI model caches (Hugging Face, Ollama; 4.4). The plan
   lists them; a `per_item_approval: bool` on `ProviderInfo` makes the planner skip them and the
   UI require ticking each item. Reason: re-download is huge or data (AVD user data) is lost.
5. **Stale Git worktrees (4.6)** use `git worktree list --porcelain` through a read-only
   Git invocation of fixed arguments (same approach as the Docker CLI: fixed commands, no shell,
   no user text). Offered only when: the worktree is clean (`git status --porcelain` empty),
   its branch is merged into the default branch or the worktree's HEAD is reachable from a
   remote, no process holds a file inside, and it has been idle for `idle_days`. Removal is
   `git worktree remove` shown as a command for the person (consistent with Docker previews),
   not run by Sentinel in this phase. Uncommitted work is protected by default.
6. **Old build output (4.2)** is a research task, not a build task: study how `cargo-sweep`
   decides "still used" (by timestamp of last build with the installed toolchain). Output is an
   ADR with a go/no-go. Without a reliable signal nothing ships beyond Phase 1's idle rule.
7. **pnpm (4.7):** guided `pnpm store prune` (command shown, never run), with before/after
   measurement when the person says it ran (Phase 5 pattern).
8. **Recycle Bin and crash dumps (4.9):** `Recycle Bin` is permanent loss of what the person put
   there, so it is `per_item_approval`, listing top-level items by deletion date, and removal
   goes through `SHEmptyRecycleBin` for the drive only after a typed confirmation. Crash dumps:
   `%LOCALAPPDATA%\CrashDumps` and `%LOCALAPPDATA%\Microsoft\Windows\WER\ReportArchive`, `min_age_days` 7, Safe.

## Interfaces

- `ToolSpec { id, name, roots: Vec<RootSpec>, children: ChildRule, min_age_days: u32, risk: Risk, rebuildable: bool, can_clean: bool, per_item_approval: bool, on_removal: &'static str }`
- `ChildRule::{Names(&'static [&'static str]), Glob(&'static str), All}`; `All` only allowed for
  `uv-cache` (a test asserts it is used nowhere else).
- `ToolCache::for_spec(spec: &ToolSpec, approved_roots: &[PathBuf]) -> ToolCache`
- `ProviderInfo.per_item_approval: bool`.

## Risks and tests

| Risk | Test |
|---|---|
| A tool's layout puts user data beside caches (`~\.gradle\init.d`, `gradle.properties`) | `gradle_user_files_are_never_candidates` |
| `~\.cargo\bin` (installed tools) removed | `cargo_bin_is_never_candidate` |
| `GOPATH\src` (user code) removed | `go_src_is_never_candidate` |
| `All` child rule leaks to another provider | `all_child_rule_only_on_allowed_specs` |
| Worktree with stash or untracked files | `dirty_or_untracked_worktree_not_offered` |
| Emulator user data deleted without per-item approval | `avd_never_in_a_plan` |

## Non-goals

No uninstalling tools. No cleaning inside project source folders. No running package-manager
commands (prune) from Sentinel.
