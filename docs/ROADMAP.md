# Sentinel Roadmap

Legend: ✅ done · 🚧 in progress · ⬜ not started

Each milestone is a vertical slice: implementation + tests + docs + commit. The order
follows the master directive, adjusted for what was discovered in Phase 0.

## Phase 0 – Reconnaissance & design ✅
- ✅ Inspect repo, git, environment, toolchain
- ✅ Architecture, threat model, safety model, development docs
- Finding: Rust toolchain was missing (now installed); C: has only ~37 GiB free.

## Phase 1 – Foundations ✅
1. ✅ Rust 1.98 installed to `D:\Installed\Rust`
2. ✅ Cargo workspace; `sentinel-core` deferred until it has a real consumer (no premature abstraction)
3. ✅ `sentinel-safety`: path canonicalization, protected-path set, risk levels, `Policy::validate` → `ValidatedTarget` with identity revalidation (20 tests)
4. ✅ Tauri 2 shell + React/Vite/Tailwind, `ts-rs` IPC types, file logging; Overview and Settings show real protected-location data, other pages are honest placeholders
5. ✅ CI on `windows-latest`: fmt, typecheck, lint, tests, build, clippy, binding freshness, Tauri build, npm/cargo audit

## Phase 2 – Storage intelligence ✅
1. ✅ Drive discovery (`sentinel-scanner`): Win32 volume enumeration, capacity, low-space flag; Storage page and Overview summary on real data; typed `CommandError`
2. ✅ Cancellable parallel directory scanner (budgets, exclusions, link safety, largest files) with live progress, cancel, folder drill-down and largest files in the Storage page
3. ✅ SQLite persistence (`sentinel-store`): analyses survive restarts, per-folder change since the previous analysis, hourly drive capacity snapshots with 30-day free-space trend
4. ✅ Deterministic classifier (`sentinel-classify`): rule table with reasons, category breakdown per analysis, category tags on folders and files; unknown stays unknown

Deferred from Phase 2 to Phase 7 (monitoring): incremental rescans and a scan scheduler.

## Phase 3 – Cleanup framework 🚧
Decisions approved 2026-09-30: per-volume quarantine (14 days), unelevated app, no permanent deletion in v1.

1. ✅ `sentinel-cleanup`: provider contract, user-TEMP provider, dry-run preview (validation, protected descendants, age, links, limits)
2. ✅ Cleanup page with dry-run preview: provider description, risk and minimum age; what would be removed vs kept, with the reason for each item
3. ✅ Executor (`sentinel-quarantine`, fixture-tested, **not wired to the app**): audit-first, re-assessment before each move, rename by verified handle, manifest, restore without overwrite, 14-day purge without following links, in-use items skipped
3b. ✅ Wired into the app: "Move N items to quarantine…" with a confirmation listing every item, run result with reasons for anything left in place, Quarantine panel with Restore, purge of expired items at startup
4. ✅ Append-only, hash-chained audit log (SQLite triggers + SHA-256 chain + verifier); previews recorded as dry runs; Activity page with integrity check
5. More providers: crash dumps, Recycle Bin; Windows TEMP / Update cache after the elevation design

## Phase 4 – Dev ecosystem 🚧
1. ✅ `sentinel-devenv`: read-only project detection (Node, Python, Rust, Java/Maven/Gradle, .NET, Go, Ruby, Docker), package managers from lockfiles, runtime requirements, Git, last activity, rebuildable artifacts with sizes (real run: 19 projects under D:\Projects in under a second)
2. ✅ Projects page: folders chosen with the system folder picker, saved searches (store v4), rebuildable space, projects inactive for 90+ days, per-project runtimes and artifacts
3. ✅ Package caches: npm, Yarn and pip cleanable (default locations only, named cache folders only, 1-day minimum age); pnpm store analysis-only. Real machine: Yarn 592 MB and pip 438 MB eligible
4. ✅ Inactive project cleanup from the Projects page: re-inspected at preview and run time, 90-day inactivity over the whole project tree, artifact folders only, never anything Git tracks (own index parser). Real machine: 1.15 GB eligible in 3 projects; a committed venv correctly protected
5. ✅ Maven/Gradle cache analysis (read-only, Projects page): sizes, multiple versions, failed downloads, Gradle versions no searched project uses, exact declared versions. Real machine: Maven 101.5 MB, 452 versions, 50 artifacts with several versions (11.1 MB older)

## Phase 5 – Inventory & graph ✅
Software inventory (registry, winget, Store), runtime inventory, dependency graph.

1. ✅ Runtime inventory (Projects page, read-only): Node.js, Python, Java, .NET, Rust, Go and Android SDK installs with sizes, matched to the runtime versions searched projects state. Real machine: 25 installs found (Node 24.19.0, Python 3.11.9, Rust 1.98.1, JDK 21.0.9, .NET 10.0.102, Android SDK 34-36)
2. ✅ Software inventory from the uninstall registry (Software page, read-only): name, version, publisher, scope, install date, installer-reported size, with updates and system components left out. Real machine: 129 programs (475 entries skipped). Store apps (registry, per user) added: 86 apps, 39 frameworks, 62 system packages on this machine. Winget is not asked
3. ✅ Dependency graph (Dependencies page): projects ↔ installed runtimes they state a need for, unmet requirements, per-install footprint, installs nothing states a need for. Real machine: 20 projects, none state a runtime version, so only package-manager links exist; the page says so rather than guessing

## Phase 6 – Docker / WSL ✅
Read-only inspection first (this machine has Docker 29.x and two WSL2 distros). Volumes and WSL data are never auto-deleted.

1. ✅ Docker (through the CLI, fixed read-only commands) and WSL (registry + disk file sizes) on the Containers page. Verified against the live engine: 3 images (6.2 GB), 2 volumes, 23 build-cache entries (5.6 GB); WSL disks: docker-desktop 20.9 GB (data disk 19.8 GB), Ubuntu 2.6 GB. Docker is never started by Sentinel
2. ✅ Docker cleanup *preview*: what each prune command would remove, Docker's own reclaimable estimate beside the listed items, risk levels, the command shown for you to run yourself. Nothing is executed. Real engine: images 6.2 GB reclaimable, 51 MB of volumes, build cache 5.6 GB listed but 0 B reclaimable (all shared with images)

## Phase 7 – Monitoring ✅
Incremental change tracking (spike: USN vs `ReadDirectoryChangesW`), growth history, anomaly attribution.

1. ✅ Spike (docs/spikes/PHASE7_CHANGE_TRACKING.md): unelevated, the USN journal's metadata is readable but its records are not; `ReadDirectoryChangesW` lost no events with a fast reader and lost whole intervals when the reader stalled. Decision: watch with `ReadDirectoryChangesW` as a dirty-directory hint, rescan on overflow, and use the journal position to skip unchanged volumes
2. ✅ Folder watcher and incremental rescan in `sentinel-scanner` (crate level): overlapped watch with the first request issued before `start` returns, reader that only enqueues, dirty-directory set with noisy-folder coalescing, overflow and loss collapse to `root_dirty`; incremental rescan verified equal to a fresh scan. Wired into the app (see 3)
3. ✅ App wiring: watcher starts with each analysis, the Storage page shows how many folders changed and offers Update (incremental when reliable, otherwise a full analysis); never rescans by itself. The last tree is retained in memory up to 400,000 nodes

4. ✅ Growth history: the drive's size across analyses with a first-to-last summary and category changes, and one folder's size by path (known, below the storage threshold, or absent). Partial analyses excluded from trends; the span and the ten-analysis limit are stated

5. ✅ Anomaly attribution: what grew or shrank most since the previous complete analysis, traced down to the responsible folders with a driver and share of the net change, the unattributed remainder stated, small-in-baseline growth marked as a lower bound, and new or bigger large files listed only where certain

6. ✅ Analysis thinning: scans are thinned as they age (newest three always, one per day for two weeks, one per week beyond, incomplete old ones dropped, hard ceiling of 30 per root) so frequent updates cannot use up the history; about four months of history fit in the ceiling

7. ✅ Surviving a restart: the last full tree is saved to a file after every analysis or update (hand-written, checksummed, strictly validated format; a damaged or impossible file is refused, never repaired), together with the drive's change-journal position read *before* the scan (unelevated, per the spike). At startup the tree is brought back only if the journal shows nothing was recorded on the drive meanwhile; then updates stay incremental. If it moved, was recreated, or cannot be read, the file is discarded and the banner says why. The journal says only that something changed somewhere on the drive, never where, so this helps most on quiet data drives; on a busy system drive it will usually report a change

## Phase 8 – AI abstraction (removed)
Built on 2026-10-06 (local Ollama only) and removed on 2026-12-01 before the first release:
[ADR 0001](adr/0001-remove-ai-assistant.md). What remains is the read-only query it was built
on, now the `sentinel-query` crate: folders by size, path text, category and age, and files from
the saved largest-files list, validated at a single entry point; change times are recorded per
folder and large file.

## Phase 9 – Planner & recommendations ✅
Deterministic "recover N GB" planner with risk ceiling; explainability panel.

1. ✅ Planner (`sentinel-cleanup::planner`, pure and deterministic): candidates are only items a provider's own preview judged eligible; the ceiling is at most medium risk (high and protected are refused and never offered); lowest risk tier first, a higher tier only when the lower is used up; inside a tier largest first, except the smallest item that finishes the plan, so overshoot is minimal; duplicates and nested items counted once, lower risk winning; input order never changes the result. Every entry carries the reason it was chosen; a short plan says by how much and what exists above the ceiling
2. ✅ "Free up space" panel on the Cleanup page (`plan_recovery`): previews every cleanable provider plus the saved projects (re-inspected, inactive only, never Git-tracked), shows the plan with per-item reasons, what removal costs, and what each source offered. Read-only
3. ✅ Run a plan: one confirmation lists every item, then each source's items go through the existing quarantine executor as their own audited operation (so every item is re-assessed immediately before it moves; anything that changed, is in use, or gained a protected file stays). Moves to quarantine only, restorable for 14 days. The project list is rebuilt on the backend from saved searches, never taken from the caller; a stale plan cannot be run twice

## Phase 10 – Plugins ✅
Declarative plugin format, capability manifest, user approval flow.

1. ✅ Design (docs/PLUGINS.md) and decisions: data-only plugins that can only describe cleanup candidates for the existing provider, planner and quarantine path
2. ✅ `sentinel-plugins`: strict, I/O-free manifest validator (anchored roots, protected names and personal folders refused, no `safe` risk, an age floor, bounded plain text, one wildcard), canonical form and SHA-256; 23 tests (validator and provider) including a seeded fuzz of root paths, checked against deliberate breaks
3. ✅ A validated plugin as an ordinary cleanup type (`DeclarativeProvider`), with a plugin label, namespaced id, and a root that is dropped if links lead out of its anchor
4. ✅ Store v7 (approved plugins, audit kind) and the application layer: inspect (live dry run, stores nothing), approve by fingerprint of this session's inspection, switch, remove, re-verification on every use, integration into Cleanup, previews, runs and recovery plans (never in a Safe plan); all audited
5. ✅ Plugins page with the review screen, plugin labels on Cleanup
6. ✅ Threat model rows T23 to T28, authoring guide (docs/PLUGIN_AUTHORING.md) and a sample plugin that a test keeps valid

## Phase 11 – Polish 🚧
UI polish, notifications, installer, startup integration.

1. ✅ Installer: per-user NSIS installer (no administrator rights, Start menu entry, uninstaller; data and quarantine are kept on uninstall). Built locally: `Sentinel_0.1.0_x64-setup.exe`, 4.1 MiB. An on-demand/tag CI workflow builds it and keeps it with its SHA-256 as an artifact; it never publishes a release. Not code-signed (SmartScreen will warn), see docs/RELEASING.md. Install, run, background mode, and uninstall verified by hand on 2026-10-14 (docs/RELEASING.md); the quarantine, database and logs survive an uninstall. **Not yet tried on a clean account or a machine without WebView2, and not an upgrade over an older install**
2. ✅ Low-space alerts (Settings, off by default): while Sentinel is open it checks fixed drives every 15 minutes and shows one Windows notification when a drive drops under 10% free, naming only the drive and its free space; warns again only after a clear recovery (pure, tested decision logic). Uses the small Windows-only `tauri-winrt-notification` crate rather than the Tauri notification plugin, which pulled about 40 extra packages into the lockfile. Delivery seen on screen on 2026-11-30: a toast posted under the installed app's identifier shows as "Sentinel" with its icon (docs/RELEASING.md). A real drive under 10% free has not been available
3. ✅ Background mode (Settings, both options off by default): "keep running in the notification area" adds a tray icon (Open Sentinel, Quit Sentinel) and makes the close button hide the window, so low-space alerts work with the window closed; "start when I sign in" (needs the first) adds one per-user Run entry that starts Sentinel hidden in the tray. Only one Sentinel runs per user: starting it again shows the running window (named mutex and event, no new dependency). Sentinel is never hidden without a tray icon (a failed tray falls back to a visible window and normal close). Verified on the real app: one process after a second start; hide on close with the app still answering; a second start raises the hidden window; the registry entry is exactly one quoted path plus `--background` and is removed when switched off; a `--background` start comes up hidden; with the mode off, closing quits and nothing is left behind. **Not exercised:** clicking the tray icon and its menu items (Windows 11 keeps new icons in the hidden overflow, which cannot be driven here)
4. ✅ Hands-on pass with the real app (2026-10-14, driven over the DevTools protocol, scripts/drive-app.mjs): all ten pages load without errors; a real analysis of D: (936,535 files in 5.8 s cold); the Free up space plan, a plugin approved, previewed, moved to quarantine and restored through the UI with a verified audit trail; AI settings refused a remote address and reported a missing Ollama clearly; read-only Docker, WSL, runtime and dependency views; restart with the journal check live ("no changes recorded" and "something changed" both observed) followed by an incremental update of three changed folders in 1.6 s; an automated accessibility sweep (no unlabelled controls) and the light theme and keyboard focus ring checked by eye. Fixed what it found: Overview and Storage disagreed about free-space change (the trend ended at the last hourly snapshot, not the current figure), "changed by unchanged", "1 days", a not-changed list full of nested repeats, and a dead Environments page. **Not exercised:** the low-space toast (turned on only after asking), the installer, the AI assistant against a real model

5. ✅ Interface redesign, "Dark glass" (2026-12-01, [ADR 0003](adr/0003-dark-glass-interface.md)): design tokens and shared primitives; Dark glass, Light and Follow Windows themes with five accents and reduced-motion and reduced-transparency switches; bundled Geist fonts; CSS-only animation; all ten pages restyled; an Overview with a used-space ring, a 30-day free-space trend (new read-only `drive_history` command) and reclaimable space measured on request; six one-click searches on the Storage page in place of the removed assistant. Checked in a headless browser against a throwaway mock of the backend: every page in both themes at 1280×820 and at the 960×600 minimum with no errors or sideways scrolling, a keyboard walk with a visible focus ring at every stop, no unnamed controls, no animation running when idle, the build loaded under the app's own Content Security Policy with no violations, and the text and accessible names of the safety flows unchanged against the previous interface; contrast is tested for every theme and accent. **Not exercised:** the real application window (so start time, idle memory and CPU are unmeasured for this interface), and a screen reader
6. ✅ Older interface bugs found during the redesign, each with a test that failed first: the confirmation dialog keeps keyboard focus and returns it; a project cleanup preview is dropped when the project list changes (the executor already skipped paths outside the current list); older Activity entries cannot load twice and an old error clears; plugin-written text is marked on cleanup cards; a folder that fails to open keeps the folder trail; singular counts read correctly; search notes print a size rather than a byte count. Not marked yet: plugin-written removal text inside a recovery plan
7. ✅ Compact interface and first-run tour (2026-12-11, [ADR 0004](adr/0004-compact-interface-and-tour.md)): pages split into tabs with a stat strip on top, long explanations moved into (i) tips, a grouped sidebar, a segmented category bar and meter lists, and an eight-step tour on first start. Page heights at 1280×820 fell from up to 3,098 px (Storage) to under 960 px, and Storage's visible text from 657 to 280 words. Checked against the browser mock only; **not exercised in the real window**
8. ⬜ The window's own background colour and title-bar theme still follow Windows, so a dark-theme start can flash white before the page is painted

Also fixed here: `npm audit` reported a high-severity advisory in a build-time dependency (`source-map-js`), which would have failed the CI audit job; resolved with a three-line lockfile update.

## Phase 12 – Hardening & release 🚧
Security review, fuzzing of path handling, performance budget, public-release docs.

1. ✅ Fuzzing of path handling (`sentinel-safety/tests/fuzz.rs`, seeded and reproducible, no new dependency): the protected-path rules are checked against an independently written oracle on 200,000 random paths (random case, separators, doubled and trailing separators, every protected name and extension); `is_within` against a component oracle on 100,000 pairs (never a string-prefix test); 30,000 hostile strings (device and UNC prefixes, streams, reserved names, control and bidi characters, 400-character names) must never panic or yield a target outside the root; and 6,000 mutated real paths (including through a junction to a folder outside the root) must only ever validate to a real, unlinked, unprotected child of the root. **Checked that the tests can fail**: deliberately breaking the code (string-prefix `is_within`, dropping `.kube`, dropping the `pem` extension, removing both junction defences) was caught each time; removing only one of the two junction defences is correctly not caught, because the second layer still holds
2. ✅ Security review of the executor, quarantine and recovery-plan paths (docs/SECURITY_REVIEW.md): the main guarantees hold; three defects found and fixed with tests that fail on the old code (purge acting on the id inside a record rather than its folder, one odd folder aborting every later purge, an item stranded by a crash between rename and record update); residual risks listed, chiefly that purge relies on the system clock
3. ✅ Performance budget (docs/PERFORMANCE.md): measured scan, save and saved-tree costs (34 MiB and under 70 ms to restore at the 400,000-folder limit), budgets with reasons, and an explicit list of what was **not** measured (hard-disk drives, memory in use, application start, large incremental updates)
4. ✅ Public-release documentation: README.md (what it does and will not do, install and uninstall, where data lives), SECURITY.md (private reporting, scope). License: MIT (LICENSE) at the time, Apache-2.0 with a name and logo policy since 2026-12-11 ([ADR 0005](adr/0005-apache-license-and-trademark.md)); GitHub private vulnerability reporting enabled on the repository. **Still needs a first install on a clean account**
5. ✅ Release-candidate pass (2026-11-30): every CI check run locally after moving the toolchains (492 Rust tests); `npm audit` and `cargo audit` had gone red since October (14 npm advisories in build and test tools, none shipped; a SQLite CVE in `libsqlite3-sys`, plus `url` and `cookie`), fixed by a lockfile refresh and rusqlite 0.37 → 0.43 (SQLite 3.54.1) with no code changes. The recovery plan run on real data: a 6.90 GB temporary folder planned, moved to quarantine and restored identical (1,142 files by name, size and time), with the audit chain verified. Interactive install, an interactive upgrade, first run on a fresh profile, the low-space toast, background mode, start time and idle memory checked on the installed build (docs/RELEASING.md, docs/PERFORMANCE.md). Fixed: a plan reason that claimed the least overshoot when the planner prefers fewer items, "all 0 entries are intact" on an empty history, and a test that left an empty registry key behind. Archify static analysis: no blocking findings (docs/ANALYSIS.md). **Not exercised:** the tray menu by right-click, a clean account, a machine without WebView2, the AI assistant against a real model
6. 🚧 Release pipeline (2026-12-11, docs/RELEASING.md): a tag-driven `release.yml` modelled on ArogyaRakshak's: verify (tag on main, CI green on the commit, versions and changelog agree), Windows installer and portable zip, SBOMs, build provenance, winget manifests, crates `sentinel-safety` and `sentinel-query` packaged and optionally published through crates.io trusted publishing; actions pinned to SHAs with Dependabot. **Never run on GitHub yet**

## Next implementation milestone

Order of future work (direction approved 2026-12-01; each phase still needs its design):
[superpowers/specs/2026-12-01-sentinel-roadmap-design.md](superpowers/specs/2026-12-01-sentinel-roadmap-design.md).
Per-phase designs and implementation plans (2026-12-12, approved). Status: phase 1 (cleanup that frees space) is implemented on branch `feat/phases-1-6`; later phases follow the same index:
Per-phase designs and implementation plans (2026-12-12, planning only, awaiting approval):
[superpowers/2026-12-12-index.md](superpowers/2026-12-12-index.md).

Release 0.1.0 is not published yet. Before publishing: phase 1 of the roadmap above (cleanup
that actually frees space; not started, its design is still open), then the remaining checks in
docs/RELEASING.md ("Before tagging a version"): a clean account, the tray menu, audits on the day,
and a look at the redesigned interface in the real window (one interactive upgrade was done by
hand on 2026-12-01, docs/RELEASING.md).
After it: the maintenance items from docs/ANALYSIS.md.

## Completed first milestone (historical)

`chore: initialize cargo workspace with sentinel-core and sentinel-safety` —
canonical path handling and protected-path policy with tests. This is deliberately the
first code because every later component depends on it and it is the highest-risk logic.
