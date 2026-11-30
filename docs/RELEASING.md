# Building and releasing the installer

## What the installer is

A Windows NSIS installer built by Tauri (`bundle.targets = ["nsis"]`).

- **Per user, no administrator rights.** `installMode` is `currentUser`: it installs under the
  user's profile, adds a Start menu entry and an uninstaller, and never asks for elevation. This
  matches how Sentinel runs (unelevated by decision; see ARCHITECTURE.md).
- **WebView2** is required by Tauri. Windows 11 ships it; on older systems the installer downloads
  the Microsoft bootstrapper.
- **Not code-signed.** Windows SmartScreen will say the publisher is unknown the first time it is
  run ("More info" then "Run anyway"). Removing the warning needs a code-signing certificate, which
  is a purchase and an identity decision for the maintainer, not something the build can supply.
  Until then, publish the SHA-256 beside the file so people can verify what they downloaded.
- **Uninstalling** removes the program. It does not touch Sentinel's data (database, logs and the
  quarantine folder), so quarantined items stay restorable; delete those folders by hand to remove
  everything (`%LOCALAPPDATA%\dev.sentinel.app`, and the quarantine folder shown in Cleanup).

## Verified install and uninstall

Run by hand on 2026-10-14 with the installer built from commit `ac7f5e3` (silent mode, the same
steps the interactive installer performs; the interactive screens themselves were not clicked
through):

| Step | Result |
|---|---|
| Install (`Sentinel_0.1.0_x64-setup.exe /S`, no elevation) | Exit code 0 in about 2 s. Installs `sentinel-app.exe` and `uninstall.exe` into `%LOCALAPPDATA%\Sentinel`; registers "Sentinel 0.1.0" (publisher Sentinel) under the current user's uninstall list; adds a Start Menu shortcut. No desktop shortcut, no startup entry, and the app is not launched |
| Run the installed program | Reports `0.1.0` (not a debug build), all ten pages load without errors, uses the existing database in `%LOCALAPPDATA%\dev.sentinel.app` |
| Background mode from the installed copy | Hides on close; the Start Menu shortcut raises the hidden window with a single process; the sign-in entry holds the installed path and is removed when switched off |
| Uninstall (`uninstall.exe /S`) | Exit code 0. Removes the program, the uninstaller, the uninstall entry and the shortcut. Leaves the quarantine, the database and the logs untouched, and no startup entry behind |

The install folder (`%LOCALAPPDATA%\Sentinel`) is also the parent of the quarantine
(`%LOCALAPPDATA%\Sentinel\.sentinel-quarantine`). That is safe because the uninstaller deletes only the
files it installed and then removes the folder without recursion, so a folder that still holds the quarantine
stays. The one recursive delete is the interactive uninstaller's optional "delete the application data"
checkbox, which targets `%LOCALAPPDATA%\dev.sentinel.app` (database, logs, saved scan tree) and never the
quarantine. Do not change the installer to remove its folder recursively.

Installing the same version twice in a row (setup run again over an existing install) also exits 0, leaves
the program unchanged, keeps a single uninstall entry and no duplicate files, and leaves the quarantine intact.

## Release-candidate pass (2026-11-30)

Run with installers built from the working tree after the dependency updates (rusqlite 0.43 with
SQLite 3.54.1, npm lockfile refresh), as 0.1.0 and, through `--config '{"version":"0.1.1"}'`, as 0.1.1.

| Step | Result |
|---|---|
| Interactive install, clicked through by the maintainer, into a folder on another drive | Installs into the chosen folder (the installer appends `\Sentinel` to it); uninstall entry, Start Menu shortcut and the finish page's "Run Sentinel" all correct |
| Interactive upgrade 0.1.0 → 0.1.1 into a different folder (`D:\Installed\Sentinel`) | The "Already Installed" page offers *Uninstall before installing* (default) or *Do not uninstall*; the default opens the old uninstaller, then installs. Windows' uninstall entry ends at 0.1.1 with the new folder and the shortcut points at the new program. **Only partly valid:** 0.1.0 had been installed from a shell inside a packaged app (see below), and the old 0.1.0 was still running, so its files stayed in the old folder. Whether the old uninstaller closes a running Sentinel and removes its files in a normal upgrade is **not verified** |
| First run of the installed 0.1.1 on a fresh profile | All eleven pages load; the database is created; Activity reads "Nothing has been recorded yet."; content after 0.88 s |
| Low-space notification | Posted under the app identifier `dev.sentinel.app` with the same crate and call the app uses: shown by Windows as **Sentinel** with its icon. This depends on the installer's Start Menu shortcut, which carries that AppUserModelID, so a copy run without installing will not show it. The decision of when to post it is unit-tested; a real drive under 10% free was not available |
| Background mode on the installed build | Closing the window hides it and the process stays; starting Sentinel again from the Start Menu shows the hidden window, still one process |

### Upgrades: what the installer does to settings and data

These come from Tauri's NSIS template and apply to every interactive upgrade until the template
is customised:

- **The default *Uninstall before installing* shows the old uninstaller's full page, including
  "Delete the application data".** Leave it unticked. Ticking it deletes `%LOCALAPPDATA%\dev.sentinel.app`
  (database, history, saved analysis, logs); the quarantine is kept. Release notes for an upgrade
  must say so.
- **"Start Sentinel when I sign in" is turned off by that uninstall** (the uninstaller removes the
  Run value unless it was started with `/UPDATE`, which the interactive path does not pass).
  Settings then shows it as off, because the registry is the source of truth; turn it on again.
- *Do not uninstall* keeps the startup entry, but if the new install goes to a different folder the
  entry still names the old program, and the old files stay behind.

### Testing from inside a packaged app

A shell running inside a packaged (MSIX) app, such as the Claude desktop app, sees a private,
redirected copy of `HKCU` and of new folders under `%LOCALAPPDATA%`. An installer or Sentinel
started from such a shell writes its uninstall entry, database and quarantine there, not to the
real profile, and later checks from the same shell read that copy. Start installers and the app
from Explorer, or through an unpackaged process (for example `Invoke-CimMethod Win32_Process
-MethodName Create`), and check results from one as well.

Not verified: the tray icon's right-click menu (Open Sentinel, Quit Sentinel), installing for
another account, and a machine without WebView2 (the installer is configured to download
Microsoft's bootstrapper in that case, Tauri's default).

## Building locally

```
npm ci
npx tauri build --ci
```

The installer is written to `target/release/bundle/nsis/Sentinel_<version>_x64-setup.exe`. The
first build downloads the NSIS tooling. Compute the checksum with
`Get-FileHash -Algorithm SHA256 <file>`.

## Building in CI

The **Installer** workflow (`.github/workflows/installer.yml`) runs on demand
(Actions → Installer → Run workflow) and when a `v*` tag is pushed. It builds the installer and
stores it, with `SHA256SUMS.txt`, as a workflow artifact. **It does not publish a release.**
Publishing is outward-facing and stays a manual step: download the artifact, check it, and attach
it to a release yourself.

## Before tagging a version

1. Versions agree in `Cargo.toml` (`[workspace.package]`), `package.json` and
   `src-tauri/tauri.conf.json`.
2. CI on `main` is green (including the security audit job).
3. The Phase 12 release checklist in ROADMAP.md is satisfied (security review, fuzzing of path
   handling, performance budget).
4. Install the artifact on a clean user account, run it, and uninstall it.
5. Right-click the tray icon with background mode on: *Open Sentinel* shows the window and
   *Quit Sentinel* ends the process.
6. `cargo audit` and `npm audit --audit-level=high` are clean on the day (advisories appear between
   CI runs; 14 npm and 3 Rust advisories had accumulated between 2026-10-14 and 2026-11-30).
