# Changelog

All notable changes to Sentinel are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The release workflow takes each
release's notes from its own section below, so write the section before tagging.

---

## [Unreleased]

---

## [0.2.0-beta.1] - 2026-12-12

This is a beta. Several things below have not been tried in the running app or on a second machine (see docs/ANALYSIS.md and the notes in each section).

### Added
- **Delete now** for output a tool regenerates (node_modules, build output, npm, Yarn and pip caches, idle Rust incremental caches), after typing DELETE. The result states the free space actually gained, measured on the drive.
- **Idle Rust build caches**: Cargo incremental caches that nothing has written to for your idle period are offered even while the project is in use, and skipped while a build is running.
- **Idle period setting** (Settings, Cleanup): how long build output must be unchanged, 7 to 365 days.
- **Caches in other folders**: a variable that moves the npm, Yarn or pip cache is only a suggestion until you approve that folder.
- **Quarantine on every drive**: items on a second drive are moved to an owner-only folder on that drive instead of being skipped.
- **Delete from quarantine** and an hourly purge while Sentinel runs. Deleting is paused if the clock reads earlier than before.

- **What grew** on Overview: names the biggest growth since the previous analysis in developer terms (a project's build output, a package cache), how fast it has come back after earlier cleanups, what it costs to get back, and a button to the safe cleanup. Growth it cannot attribute is stated, not guessed.
- **Alert settings**: choose the free-space level (5 to 25 percent) and an optional "filling quickly" warning for a drive that would be full within three days at its last-24-hours rate.
- **Scheduled refresh** (off by default): update the saved analysis daily or weekly while Sentinel runs, at background priority, never during another analysis and not for a day after you cancel one.

- **Tool caches** (Cargo, Go, uv, NuGet, Playwright, crash dumps, VS Code logs) are listed with their size and the tool's own command to clear them. They stay analysis-only until each is measured on a real machine.
- **Old Git worktrees**: lists linked worktrees that are clean, whose work is merged or on a remote, and untouched for your idle period, with the removal command to run yourself.
- **Get the space back** (Containers): ordered, quoted steps to return Docker and WSL disk space to your drive, a check that measures the real gain afterwards, and a history of what Docker uses. Sentinel runs none of the steps.

- **Gradle, Maven and conda caches** are listed for size (analysis-only; Maven is marked medium risk because it can hold locally installed artifacts).
- **Per-item cleanup types**: Android emulator images and Hugging Face model caches, with nothing preselected; Ollama models are listed for size.
- **Recycle Bin**: check and empty a local drive's bin after typing EMPTY; recorded in Activity.
- **pnpm**: the prune command is shown with a copy button and a measure-again button.
- **`sentinel` command**: version, audit verify, report (with --redact and --json), preview, and `clean TYPE --yes`, which moves to quarantine through the same engine as the window. Exit codes are fixed. Deleting at once, restore and plan files are not in the command line yet.
- **Names the program** that has an item open when it cannot be moved or deleted, using the Windows Restart Manager.
- **Community plugins**: two example plugins (Slack and Discord caches) with a validation test.

### Changed
- Sizes that include hard links now count shared data once, and zero if another name outside the item keeps it.
- Wording no longer promises that moving frees space: it frees none until deleted.

## [0.1.0-beta.1] - 2026-12-12

The first public pre-release. Everything below is new since the project started. It is a beta:
the installer is not code-signed yet, so Windows SmartScreen will warn on first run.

### Added
- **Storage**: analyze a drive and see what uses it by category, folder and file, what grew
  since the last analysis, and one-click searches. Incremental updates after a restart.
- **Cleanup**: dry-run previews, a "free up N GB" planner that takes the safest items first,
  and a 14-day quarantine with restore. Nothing is deleted immediately.
- **Developer views**: projects and their rebuildable folders (node_modules, target, .venv
  and more), package caches, Maven and Gradle caches, runtimes, Docker and WSL disk use,
  installed software. All read-only except the reviewed cleanup of inactive projects.
- **Plugins**: data-only plugin files that describe more cleanup folders, under the same
  checks, preview and confirmation as built-in cleanup.
- **Safety**: protected locations that no rule can lower, an append-only hash-chained audit
  log, no administrator rights, no network use and no telemetry.
- **Interface**: compact pages with headline figures, tabs instead of long scrolling,
  explanations behind (i) buttons, a category bar chart, and a first-run guided tour that
  can be taken again from the sidebar.
- **Background mode** (optional): notification-area icon, low-space alerts, start at sign-in.
- **Releases**: a tag-driven workflow that checks the tag, CI and versions, builds the
  installer and a portable zip, writes SBOMs and checksums, attests build provenance,
  generates winget manifests and publishes the reusable crates when enabled.

### Changed
- **Licence: MIT → Apache-2.0**, with a NOTICE file naming the author and a trademark
  policy (TRADEMARKS.md) reserving the Sentinel name and logo. Copies published before this
  change remain available under MIT.
- The installer's publisher is now the author's name, Viraj Jadhao.
