# Changelog

All notable changes to Sentinel are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The release workflow takes each
release's notes from its own section below, so write the section before tagging.

---

## [Unreleased]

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
