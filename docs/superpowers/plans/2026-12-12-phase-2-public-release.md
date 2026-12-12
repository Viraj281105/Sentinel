# Phase 2: Public Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish `0.1.0` (or the next beta) with verified provenance, evidence from a clean machine, and a startup that does not flash white.

**Architecture:** Mostly verification and operations around the existing `release.yml`, plus one small code change (window background and title-bar theme at creation) and one script (tray UI Automation).

**Tech Stack:** GitHub Actions, NSIS installer, Tauri 2 window API, PowerShell UI Automation, Windows Sandbox, winget.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-2-public-release.md`

## Global Constraints

- Tagging, pushing, opening pull requests, applying to SignPath and submitting to winget-pkgs each need the maintainer's explicit yes at that moment.
- Do not open app windows or send clicks without asking first (the maintainer may be gaming).
- Record every check as passed, failed or not tested, with date and machine; never write "passed" from assumption.
- Installer installs per user, no administrator prompt.
- Sentinel sends nothing over the network.

## Review Focus

- Start with the saved theme dark while Windows is light (and the reverse): no flash of the wrong colour.
- Upgrade over an older install keeps the database, quarantine and the single start-at-sign-in entry.
- Uninstall while background mode is on: no stray Run key, no running process.
- Tag on a commit whose CI is red or whose changelog section is missing: the workflow refuses.
- Provenance of the portable zip and the installer both verify, not only one.

---

### Task 1: Window background and title-bar theme at creation (ROADMAP Phase 11 item 8)

**Files:**
- Modify: `src-tauri/src/lib.rs` (window setup), `src-tauri/src/prefs.rs`, `src-tauri/tauri.conf.json`
- Test: `src-tauri/src/prefs.rs` tests

**Interfaces:**
- Produces: `pub fn startup_palette(saved: Option<&str>, windows_prefers_light: bool) -> Palette { background: (u8,u8,u8), dark_titlebar: bool }`.

- [ ] **Step 1: Write failing tests** `saved_dark_wins_over_windows_light`, `saved_light_wins_over_windows_dark`, `follow_windows_uses_windows_value`, `unknown_value_follows_windows`; assert the exact background colours equal the design tokens in `src/index.css` for dark glass and light.
- [ ] **Step 2: Run** `cargo test -p sentinel-app startup_palette` → FAIL.
- [ ] **Step 3: Implement `startup_palette`;** in setup create the window hidden or with `background_color` and `theme` from it, read `AppsUseLightTheme` via `winreg`.
- [ ] **Step 4: Verify by eye in a release build** (ask first), saved theme dark: no white frame. Record in `docs/RELEASING.md`.
- [ ] **Step 5: Run all checks; commit** `fix(ui): window starts in the saved theme without a flash`.

### Task 2: Tray menu check script

**Files:**
- Create: `scripts/check-tray.ps1`
- Modify: `docs/RELEASING.md`

**Interfaces:**
- Produces: script exit code 0 when "Open Sentinel" shows the window and "Quit Sentinel" ends the process.

- [ ] **Step 1: Write the script** with UI Automation: find the notification overflow, locate the Sentinel icon by name, open the context menu, invoke each item, assert window visible or process gone.
- [ ] **Step 2: Ask the maintainer to run it** (it opens windows); capture output.
- [ ] **Step 3: If UIA cannot reach the overflow, document the manual procedure and screenshot requirement instead and say so in `RELEASING.md`.** Commit `chore(release): tray menu check`.

### Task 3: Clean-account install, upgrade and uninstall evidence

**Files:**
- Create: `scripts/sandbox/sentinel.wsb`, `docs/release-evidence/2026-12-xx.md`
- Modify: `docs/RELEASING.md`

- [ ] **Step 1: Write a Windows Sandbox config** mapping a read-only folder with the built installer.
- [ ] **Step 2: Run in Sandbox** (ask first): install, first run tour, background mode on, uninstall, confirm data and no Run key (`reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Run`).
- [ ] **Step 3: Run the existing** `scripts/check-installer-upgrade.ps1` against a published beta installer and the new build.
- [ ] **Step 4: Record each result** (passed, failed, not tested: WebView2 absence if not testable) in the evidence file. Commit `docs(release): clean-account evidence`.

### Task 4: Release workflow dry run

**Files:**
- Modify: `.github/workflows/release.yml` (only if the dry run finds a defect), `docs/RELEASING.md`

- [ ] **Step 1: Ask the maintainer** for a private fork or a throwaway tag, then push the throwaway tag on a branch that mirrors `main` (their yes required).
- [ ] **Step 2: Watch the run** (use the `ccd_pr` status tools, no polling loops); expected: verify job refuses a tag not on `main`; with a valid tag, builds installer, zip, SBOMs, attestations.
- [ ] **Step 3: Verify** `gh attestation verify <file> --repo Viraj281105/Sentinel` for installer and zip, compare SHA-256 with a local build, run `winget validate` on generated manifests.
- [ ] **Step 4: Fix defects with a failing check first; delete the throwaway tag and release (their yes).** Commit `ci: fixes from the release dry run`.

### Task 5: Audits on the day and release notes

**Files:**
- Modify: `CHANGELOG.md`, `SECURITY.md`, `docs/LAUNCH.md`

- [ ] **Step 1: Run** `cargo audit` and `npm audit --audit-level=high`; fix or document each advisory.
- [ ] **Step 2: Run** `node scripts/release/version.mjs check vX.Y.Z` and `node --test scripts/release/release.test.mjs` → PASS.
- [ ] **Step 3: Write** the final changelog section (including what Phase 1 added if shipped) and the SmartScreen note.
- [ ] **Step 4: Commit** `docs: release notes and audit results`.

### Task 6: Signing application and winget (outward steps)

**Files:**
- Create: `docs/release-evidence/signpath-application.md` (draft text)

- [ ] **Step 1: Draft the SignPath Foundation application** (project description, Apache-2.0, repository, build is reproducible in CI, maintainer role). Do not send.
- [ ] **Step 2: Ask the maintainer** to approve and submit it themselves or to authorise submission.
- [ ] **Step 3: After the real GitHub release exists, prepare** the winget-pkgs pull request from the generated manifests; ask before opening it.
- [ ] **Step 4: Commit the drafts** `docs: signing application draft`.

### Task 7: Tag and publish

- [ ] **Step 1: Confirm** CI green on `main`, all evidence recorded, audits clean the same day.
- [ ] **Step 2: Ask the maintainer for a final yes**, then tag and push; watch the run; verify the published assets and provenance; update `ROADMAP.md` Phase 12 item 6 to done with the run link.
