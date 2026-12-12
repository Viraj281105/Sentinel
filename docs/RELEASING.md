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

### Upgrades

Sentinel customises Tauri's NSIS installer so that upgrading keeps the person's data and settings.
The 2026-11-30 pass above ran the stock template, which is why it shows an "Already Installed" page.

| Upgrading | What setup does |
|---|---|
| Screens | Welcome, install folder (filled in with the current one), install, finish. There is no "Already Installed" page, so the old uninstaller and its "Delete the application data" option never appear |
| Same folder | Installs over the old program. Data and the quarantine are not touched, and sign-in start stays as it was |
| Different folder | Before copying, runs the old uninstaller silently with `/UPDATE` (keeps data, shortcuts and the sign-in entry), then removes the old `uninstall.exe`, and the old folder only if it is empty. It runs only the uninstaller that Windows currently lists for Sentinel |
| Sentinel running from the old folder | Interactive setup asks before closing it; silent setup closes it |
| The old program cannot be removed | Setup says which file is left and installs the new version anyway |
| "Start Sentinel when I sign in" | If the entry exists, it is rewritten to the program just installed. It is never created |
| Shortcuts | Start Menu and desktop shortcuts that named the old program are pointed at the new one. Taskbar pins are not |

If copying the new files fails after an old install in another folder was removed (a full disk, for
example), neither version is installed; run setup again. Data is not affected.

**Still Tauri's behaviour, outside upgrades.** Installing an *older* version over a newer one shows
the "Already Installed" page, and its default *Uninstall before installing* opens the uninstaller
with "Delete the application data" and removes the sign-in entry. Re-running the same version and
choosing to uninstall does what any uninstall does.

#### How the customisation is built

- `src-tauri/windows/installer.nsi` is Tauri's template from `@tauri-apps/cli` 2.12.0 with a header
  comment and two changes, marked `Sentinel:`: the upgrade branch of the reinstall page aborts, which
  skips the page; and the folder of an install made under the old publisher name is pre-filled
  (see "Publisher change" below). The commit "vendor Tauri's NSIS template unchanged" holds the original, so
  `git diff <that commit> -- src-tauri/windows/installer.nsi` is the whole change.
- `src-tauri/windows/installer-hooks.nsh` (Tauri's `installerHooks`) does everything else. It uses
  the template's macros `CheckIfAppIsRunning`, `IsShortcutTarget` and `SetLnkAppUserModelId`.
- **Updating the Tauri CLI** fails `src/installer.test.ts` until the template is updated too: take
  `crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi` for the new CLI version from Tauri's
  repository (the installed CLI binary embeds the same text), re-apply the header and the marked
  change, and run the checks below. If the template gains files to install (resources, sidecars),
  the different-folder case needs no change, because the old uninstaller removes its own files.

#### Checking an upgrade

Build both versions under a test name, so they share no registry entry, shortcut or data folder with
a real Sentinel. `old.json` turns the customisation off, giving the 0.1.0 installer as first built:

```
old.json  {"productName":"SentinelUpgradeTest","identifier":"dev.sentinel.upgradetest","version":"0.1.0",
           "bundle":{"windows":{"nsis":{"template":null,"installerHooks":null}}}}
new.json  {"productName":"SentinelUpgradeTest","identifier":"dev.sentinel.upgradetest","version":"0.1.1"}
npx tauri build --ci --config old.json      # copy the installer aside, then
npx tauri build --ci --config new.json
```

Then run `scripts/check-installer-upgrade.ps1 -Old <old setup> -New <new setup> -Work <empty folder>`
**from an unpackaged process** (see below). It installs silently, opens no window unless
`-IncludeRunningApp` is passed, removes what it installed, and checks that a real install did not
change. Back up `%LOCALAPPDATA%\dev.sentinel.app` first anyway.

Silent installs never show the setup pages, so also upgrade once interactively: no "Already
Installed" page, no "Delete the application data" box.

The test name does not isolate the running app: Sentinel's single-instance name and the name of
the sign-in entry it writes are fixed in the code, so close the real Sentinel before starting a test
build, and do not use the test build's startup setting.

#### Verified (2026-12-01)

| Check | Result |
|---|---|
| Silent upgrade 0.1.0 → 0.1.1, same folder | 0.1.1 installed, one uninstall entry, database file unchanged, sign-in entry kept |
| Silent upgrade into a different folder | Old program, uninstaller and folder removed; one uninstall entry naming the new folder; database and logs unchanged; sign-in entry and both shortcuts start the new program (also with `/NS`) |
| Old folder holding another file (standing for the quarantine) | Program files removed, the other file and its folder kept |
| Folder remembered but no longer registered, holding a stand-in `uninstall.exe` | Left untouched |
| Uninstall after upgrade | Entry and sign-in entry removed, database kept |
| The same script against an uncustomised 0.1.1 installer | The five checks that depend on the new steps fail, as expected |

The database was a stand-in file in the test data folder: the check is that setup leaves it alone.

##### One interactive upgrade of a real install (2026-12-01)

The maintainer upgraded their install from 0.1.1 to 0.1.2 into the same folder, clicking through
setup. The 0.1.2 installer was built from commit `a5b9214` with only the bundle version changed
(`--config '{"version":"0.1.2"}'`), so the app itself still reports the code's version, 0.1.0.

| Check | Result |
|---|---|
| Setup screens (observed by the maintainer) | No "Already Installed" page and no "Delete the application data" box |
| Program, uninstaller, uninstall entry | All 0.1.2, one entry, same folder |
| Start Menu and desktop shortcuts | Name the new program |
| Database | The same file as before the upgrade, written to by the new version afterwards |
| First launch | No warnings or errors in the log |

Sign-in start was off before and stayed off, so keeping it when on was not exercised here.

Not verified yet: closing a Sentinel that is running from the old folder, and the message shown
when the old program cannot be removed.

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

The **Installer** workflow (`.github/workflows/installer.yml`) runs only on demand
(Actions → Installer → Run workflow). It builds the installer and keeps it, with
`SHA256SUMS.txt`, as a workflow artifact: use it to try a build before tagging.

## Publishing a release

Releases are made by `.github/workflows/release.yml` when a tag `vX.Y.Z` (or
`vX.Y.Z-alpha.N`, `-beta.N`, `-rc.N`, published as a pre-release) is pushed. Pushing the tag is
the decision to publish; nothing else in the pipeline asks.

1. `node scripts/release/version.mjs set X.Y.Z` writes the version into `Cargo.toml`,
   `package.json`, its lockfile and `tauri.conf.json`. Run `cargo check` so `Cargo.lock` follows.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and start a new,
   empty Unreleased section. The release notes are that section, word for word.
3. Merge to `main` and wait for CI to pass on that commit.
4. `git tag -a vX.Y.Z -m "Sentinel X.Y.Z"` and `git push origin vX.Y.Z`.

What the workflow does, and refuses:

| Job | Does | Fails when |
|---|---|---|
| verify | runs the release scripts' tests | the tag is not a release tag, any version file differs, CHANGELOG has no section for it, the commit is not on `main`, or CI has no successful run on the commit |
| windows | builds from scratch (no cache): installer, portable zip (`Sentinel.exe` and the `sentinel.exe` command, with LICENSE, NOTICE, TRADEMARKS.md), CycloneDX SBOMs for the Rust and npm dependencies, build-provenance attestations for the installer and zip, and winget manifests | the build fails |
| crates | `cargo publish --dry-run` for `sentinel-safety` and `sentinel-query` | either would not package |
| publish-crates | publishes both crates | runs only if the repository variable `PUBLISH_TO_CRATES` is `true`, in the `crates` environment |
| github-release | creates the release with every file, `SHA256SUMS` and the notes | runs in the `release` environment |

Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) proposes updates weekly.

### One-time repository set-up (maintainer, on GitHub)

- Environments **release** and **crates**, each with the maintainer as required reviewer, so
  every publish waits for an approval click.
- A tag ruleset on `v*`: only the maintainer may create, update or delete release tags.
- Branch protection on `main`: pull requests, CI required.
- crates.io: publish the two crates once by hand (trusted publishing needs the crate to exist),
  then add a trusted publisher for repository `Viraj281105/Sentinel`, workflow `release.yml`,
  environment `crates`, and set the variable `PUBLISH_TO_CRATES` to `true`.
- npm: nothing is published there. The frontend is part of the app, not a library.

### winget

Each release carries `Sentinel_X.Y.Z_winget-manifests.zip` (package `VirajJadhao.Sentinel`).
Submitting it to `microsoft/winget-pkgs` is a manual pull request by the maintainer
(`wingetcreate submit` or a fork of that repository). Check it first with
`winget validate --manifest <folder>`.

### Publisher change (2026-12-11)

The publisher changed from "Sentinel" to "Viraj Jadhao" (ADR 0005). Tauri stores the install
folder under `Software\<publisher>\<product>`, so an installer from before the change wrote
`Software\Sentinel\Sentinel`. `installer-hooks.nsh` falls back to that key to find the previous
folder and removes it afterwards. **Before the first release, upgrade a "Sentinel"-published
install with the new installer once** (the "Checking an upgrade" steps above) and confirm the
new folder is pre-filled and one uninstall entry remains.

## Before tagging a version

1. `node scripts/release/version.mjs check vX.Y.Z` passes (the release workflow checks it too).
2. CI on `main` is green (including the security audit job).
3. The Phase 12 release checklist in ROADMAP.md is satisfied (security review, fuzzing of path
   handling, performance budget).
4. Install the artifact on a clean user account, run it, and uninstall it.
5. Right-click the tray icon with background mode on: *Open Sentinel* shows the window and
   *Quit Sentinel* ends the process.
6. `cargo audit` and `npm audit --audit-level=high` are clean on the day (advisories appear between
   CI runs; 14 npm and 3 Rust advisories had accumulated between 2026-10-14 and 2026-11-30).
