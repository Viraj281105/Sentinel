# Phase 6 design: command line, reports and reach

Written 2026-12-12. Status: **design for approval; nothing is built.** Parent:
[2026-12-01-sentinel-roadmap-design.md](2026-12-01-sentinel-roadmap-design.md) (items 6.1 to 6.4).
Plan: [../plans/2026-12-12-phase-6-command-line-and-reach.md](../plans/2026-12-12-phase-6-command-line-and-reach.md).
Best built after Phases 1 and 3 (it exposes their cleanup and causes).

## Problem

Developers script. Today every capability is behind the GUI, so Sentinel cannot run from a
scheduled task, a CI runner clean-up step, a dev-container hook or a bug report. The logic is
already mostly independent of Tauri: `anomaly.rs`, `audit.rs`, `db.rs`, `history.rs`, `plugins.rs`,
`prefs.rs`, `query.rs`, `recovery.rs` and `scans.rs` contain no `tauri::` (checked 2026-12-12),
but they sit inside the `src-tauri` crate, so nothing else can link them.

## Decisions

1. **Extract before building.** Move the Tauri-free modules into a new library crate
   `sentinel-engine` (`crates/sentinel-engine`), keeping module paths and tests unchanged; the app
   re-exports them. This is a mechanical move, done first as its own commit with all existing
   tests green and no behaviour change. `scans.rs` (1,574 lines) is split during the move only
   where the split falls on an existing seam (analysis, incremental update, persistence), as
   `docs/ANALYSIS.md` already recommends.
2. **A second binary, `sentinel` (`crates/sentinel-cli`),** not a mode of the GUI exe. Reasons:
   console subsystem, no WebView2 dependency, small, clean exit codes. It ships in the portable
   zip and the installer (added to PATH only if the person ticks an installer option; default off).
3. **Same safety path, same audit log.** The CLI calls the same engine functions, so every
   protection, preview, re-assessment and audit record applies. The audit user field reads
   `<name> (cli)`.
4. **Commands** (global flags: `--json`, `--quiet`, `--db <path>`):
   - `sentinel analyze <drive|path>`: runs or updates an analysis; prints top folders and the growth since last.
   - `sentinel why [--since <date>]`: the Phase 3 causes, one sentence each.
   - `sentinel plan --free <size> [--risk safe|low|medium] [--idle-days N]`: prints a plan and writes it to `--out plan.json` with a fingerprint; nothing moves.
   - `sentinel clean --plan plan.json [--delete] --yes`: runs a previously written plan. Refuses a plan older than 1 hour, or whose fingerprint no longer matches a fresh re-preview, and requires `--yes` (no prompt in non-interactive mode). `--delete` is the Phase 1 delete-now and additionally requires `--i-understand-this-cannot-be-undone`.
   - `sentinel quarantine list|restore <op>|purge`.
   - `sentinel audit verify`.
   - `sentinel report [--md|--json] [--redact]`: see 4.
   - `sentinel version`.
5. **Exit codes:** 0 success; 1 nothing to do; 2 usage; 3 refused by safety policy; 4 partial (some items skipped, listed); 5 audit log unavailable; 10 internal error. Documented and tested.
6. **One writer at a time.** The CLI and the GUI may both run. Operations that move or delete take a
   named mutex `Local\SentinelMutation`; a second one waits up to 10 s then exits with code 5
   ("busy") rather than interleave. Read-only commands never take it. SQLite WAL covers reads.
7. **Reports (6.2):** `report` writes: drive capacity, category totals, top folders (path and
   size), causes, history, cleanup eligible totals, Docker/WSL sizes. Never file contents or names
   of files inside folders. `--redact` replaces the user name and every path segment under the
   profile with `<user>` and project names with `project-1..n`, so a report can be pasted into an
   issue. A test scans a fixture report for the fixture user name and fails if it appears.
8. **Who holds an item (6.3):** the Restart Manager API (`RmStartSession`, `RmRegisterResources`,
   `RmGetList`) lists applications using a file, unelevated for the person's own processes. When
   the executor skips an item as in use, the result names the program (name only, no command line)
   when known. Failure to query is never an error, only "a program (unknown)".
9. **Community plugins (6.4):** a `plugins/community/` folder in the repository with reviewed
   example manifests; CI test `community_plugins_validate` runs every file through
   `sentinel-plugins` validation (the existing sample test pattern). Contributions need a
   maintainer's review; the README says plugins are data files and are never run.

## New dependencies

`clap` (argument parsing) and nothing else, vetted before adding (what it fetches, maintainers,
advisories) per the standing rule; `sentinel-engine` adds none.

## Risks and tests

| Risk | Test |
|---|---|
| A stale or tampered plan file is executed | `clean_refuses_plan_with_wrong_fingerprint`, `clean_refuses_old_plan` |
| Script runs without `--yes` and hangs on a prompt | `clean_without_yes_exits_2_without_prompt` |
| GUI and CLI move the same item | `second_mutation_waits_then_reports_busy` |
| Report leaks the user name | `redacted_report_has_no_user_name` |
| Extraction changes behaviour | all existing tests pass unchanged before any new code |
| `--delete` used on a non-rebuildable provider | `delete_flag_refused_for_non_rebuildable` |

## Non-goals

No daemon, no server, no network, no shell completion (later, only if asked), no GUI automation through the CLI.
