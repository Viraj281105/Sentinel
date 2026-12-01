# Sentinel product roadmap

Written 2026-12-01. Status: **direction approved 2026-12-01; planning only.** The maintainer
asked for no execution for now: nothing here is built, and no work starts until they ask. Each
phase gets its own short design for approval before code changes. `docs/ROADMAP.md` stays the
record of what has been built.

## Intent

Sentinel is a storage tool **for developers** whose disks fill with build output, dependencies,
caches and virtual disks, often spread over several drives.

**Scope test for every feature:** does it help a developer see what uses the space, understand
why it grew, or get it back safely? If not, it stays out.

### Decided by the maintainer (2026-12-01)

- The audience is developers.
- The person chooses the idle period before build output may be cleaned (replaces the fixed
  90 days).
- **Windows only.** macOS, Android and iOS were considered and dropped.
- Idle *incremental compiler caches* may be cleaned in active projects.
- Rebuildable output may be deleted at once, only when the person chooses it for that run and
  confirms a second time. Quarantine stays the default for everything else
  ([ADR 0002](../../adr/0002-delete-rebuildable-output.md)).
- Cleanup is fixed before the public release.

## What was found (evidence)

Measured or read on the maintainer's machine on 2026-12-01. Gaps 1 and 2 come from reading the
code and were not reproduced in the running app.

1. **Quarantine frees no space.** It is a same-drive move, there is no "delete now", and expired
   items are purged only when the app starts (`src-tauri/src/lib.rs`). The plan nevertheless
   says it "frees about" an amount.
2. **Only the profile drive can be cleaned.** The executor skips items on other drives
   (`crates/sentinel-quarantine/src/lib.rs`).
3. **Relocated caches are missed.** Package caches are looked for only in default locations
   (`providers/package_cache.rs`). The npm cache here is on D: (3.4 GB); the default holds
   0.03 GB.
4. **Idle projects are not where the space is.** `D:\Projects` (searched four levels deep) holds
   71.4 GB in `target` folders: 69.6 GB is Sentinel's own and 1.7 GB one of its worktrees, both
   written that day. All others total about 0.2 GB.
5. **Sentinel's `target\debug\incremental`** holds 35.0 GB; 597 of its 756 folders (27.5 GB) were
   not written for 30 days or more. Write time shows age, not whether Cargo still wants a file.
6. **The largest virtual disk** is Docker's data disk, 43.8 GB. WSL Ubuntu is 2.7 GB. Sentinel's
   code looks for both kinds of disk (not re-run here) and offers no way to shrink them.
7. **Hard links are counted once per link** (`ARCHITECTURE.md`), so totals for folders that use
   them (Cargo `target`, pnpm) can overstate what removal frees. How much is not measured.
8. Temporary files on C: take 21.5 GB (Sentinel can clean the eligible part today).

## Approaches to ordering

| Approach | Gets | Gives up |
|---|---|---|
| **Trust first (recommended):** fix cleanup, release, then growth explanation, then coverage | The promise becomes true before anyone relies on it | New cleanup types arrive later |
| Coverage first: many more cleanup types | Impressive list | More of what still cannot free space; competes where many tools already are |

## Phases

Size is a relative estimate: S (days), M (one to two weeks), L (more). Not a schedule.

### Phase 1: cleanup that actually frees space

| ID | Work | Done when | Size | Needs |
|---|---|---|---|---|
| 1.1 | Quarantine on every fixed local drive, in a folder only the user can access, with ownership verified | Items on D: move and restore; a pre-created or foreign-owned folder is refused (tests) | L | Design + threat model update |
| 1.2 | Honest space reporting: "moved" versus "freed", measured from drive free space | No screen claims space was freed while it is only quarantined | S | |
| 1.3 | "Delete now" for quarantined items, and delete-at-once for rebuildable output; purge also while the app keeps running | Free space rises by the stated amount; second confirmation; audited; never offered for user data | M | 1.1 |
| 1.4 | Preview refuses what the run would refuse | An item shown as eligible is never skipped for a reason knowable at preview time | S | |
| 1.5 | Find relocated caches: tool settings and variables (npm, pip, Yarn, Cargo, NuGet, Gradle, Go) | Each found location is shown with its source, **approved once by the person**, checked for the tool's own layout, and passes every existing protection | M | Design |
| 1.6 | Chosen idle period for build output, applied to the project and the folder-age checks | Setting persisted, shown in each preview, with a minimum of at least 1 day; stale plans re-checked at run time | S | 1.1 |
| 1.7 | Idle incremental caches in active Rust projects, one session folder at a time; refuse while a build is running | A following `cargo build` succeeds on a fixture and on this repository | M | 1.6 |
| 1.8 | Count hard-linked files once in reclaimable estimates | Estimate matches the measured free-space change on a Cargo fixture within a stated tolerance | M | |

#### Open for the phase 1 design: how to reach other drives

Not decided.

| Approach | Gets | Gives up |
|---|---|---|
| **A. Delete first (recommended):** immediate deletion of rebuildable output on any drive, then quarantine for other drives | Space back sooner | No undo for items on other drives until quarantine exists |
| B. Quarantine first: per-drive quarantine, then "delete now" on top | Undo on every drive from the start | The harder permissions work delays any cleanup there |

Running tools' own commands (such as `cargo clean`) was set aside as the main method: it cannot
select individual idle caches and runs external tools against projects.

Proposed order within phase 1: 1.1 to 1.4 (reach any drive, honest previews and reporting), then
1.6 and 1.7 (idle period), 1.5 (relocated caches), 1.8 (accurate sizes). The "Needs" column
assumes B; under A, 1.3 no longer waits for 1.1.

**Security note on 1.5.** The temp provider deliberately ignores `%TEMP%` because any process can
change it. Environment variables and tool settings must therefore only *suggest* a location; they
never authorize cleaning it.

### Phase 2: public release

| ID | Work | Done when | Size |
|---|---|---|---|
| 2.1 | Finish the redesigned interface and upgrade path already listed in `ROADMAP.md` (an unmerged branch, `claude/musing-lederberg-4757ad`, holds the first installer step) | Merged; upgrade keeps data and the startup entry | M |
| 2.2 | Security review of everything phase 1 changed in moving and deleting | Findings fixed or listed in `SECURITY_REVIEW.md` | M |
| 2.3 | Release checks: clean account, machine without WebView2, tray menu, audits on the day, performance gaps in `PERFORMANCE.md` | Each recorded as passed | S |
| 2.4 | Code signing. Apply to SignPath Foundation (free for qualifying open-source projects; acceptance not guaranteed) | Signed installer, or unsigned and clearly documented | S |
| 2.5 | GitHub release, then a winget package | A person can install it with one command | S |

Updates go through winget or GitHub. Sentinel has no network client (ADR 0001); adding an
in-app updater would need a new decision.

### Phase 3: "Why did my disk fill up?" (the headline)

| ID | Work | Size |
|---|---|---|
| 3.1 | Make growth since the last analysis the first screen, with one step from a grown folder to its safe cleanup | M |
| 3.2 | Name the cause in developer terms: which project, tool or cache grew | M |
| 3.3 | Regrowth rate ("this returns about N GB a week") and cost to get it back (rebuild or re-download) | M |
| 3.4 | Optional scheduled analysis while running in the background (off by default) | M |
| 3.5 | Alert thresholds the person sets (today fixed at 10% free), including fast growth | S |

### Phase 4: developer coverage

Ordered by likely size. Measure on real machines before building each.

| ID | Cleanup type | Risk to the person |
|---|---|---|
| 4.1 | Cargo registry and git caches; NuGet; Gradle and Maven; Go build and module caches | Re-download or rebuild |
| 4.2 | Old build output beyond incremental caches, only if a reliable "still used" signal is found (study `cargo-sweep`) | Long rebuilds |
| 4.3 | Android SDK system images and emulator devices | Emulator data lost; per-item approval |
| 4.4 | Downloaded AI models (Hugging Face, Ollama) | Large re-downloads; per-item approval |
| 4.5 | Playwright browsers, conda, uv | Re-download |
| 4.6 | Stale Git worktrees, including ones AI coding agents leave, only when clean and merged | Uncommitted work: protected by default |
| 4.7 | pnpm: guided `pnpm store prune` | None beyond re-download |
| 4.8 | IDE caches and logs | Re-indexing |
| 4.9 | Recycle Bin and crash dumps (already listed in `ROADMAP.md`) | Permanent |

New protections come with each type (for example, never a project's own virtual environment that
Git tracks).

### Phase 5: containers and virtual disks

| ID | Work | Size |
|---|---|---|
| 5.1 | Study: how a WSL or Docker disk can be shrunk, whether it needs administrator rights, and what can go wrong | S |
| 5.2 | Guided reclaim: prune, then compact, with the commands, expected gain and warnings. Sentinel runs nothing that needs elevation | M |
| 5.3 | Explain what is inside Docker's use (images, build cache, volumes) over time | M |

Volumes and distribution data are never removed automatically.

### Phase 6: reach and polish

| ID | Work | Size |
|---|---|---|
| 6.1 | Command line: analyze, plan, clean, with the same safety checks and audit log | M |
| 6.2 | Export a report (what uses space, what grew) without file contents | S |
| 6.3 | Show which program holds an item that is in use | M |
| 6.4 | Community plugins for more tools: a reviewed examples folder | S |

### Continuous, with every phase

- Tests first for anything that moves or deletes; fuzz path handling when it changes.
- Residual risks in `SECURITY_REVIEW.md`: guard purge against a wrong system clock; seal
  quarantine records (more important once quarantine exists on several drives).
- Maintenance from `ANALYSIS.md`: split `query::run`, `recognize`, `scans.rs`.
- Measure memory, hard-disk scan time and large incremental updates.
- Accessibility check on every new screen.

## Not doing

Registry cleaning, RAM or startup boosters, antivirus, uninstalling software, general duplicate
finding on the desktop, chat assistants, cloud accounts or telemetry, running as administrator,
cleaning Windows system locations (would need an elevation helper for little developer value;
this drops the Windows TEMP and Update cache providers listed in `ROADMAP.md` Phase 3), and any
platform other than Windows (macOS, Android, iOS, Linux).

## Not verified

- Other tools were compared from their own web pages only; none was installed.
- Sizes, phases and the order within phase 4 are estimates.

## Sources

- Signing: <https://signpath.org/terms>
