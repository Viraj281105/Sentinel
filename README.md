# Sentinel

Sentinel shows what is using the disk space on a Windows PC, and helps you get it back
**safely**. It is built for developers' machines (project dependencies, package caches, Docker
and WSL disks, old toolchains) but works for anyone.

> **Status: pre-release.** Everything described here exists and is tested, but there is no
> signed release yet.

**New here?** Sentinel opens with a short guided tour; Settings → About → *Take the tour again*
replays it.

## What it does

- **Storage**: analyzes a drive and shows which folders and files use the space, grouped into
  plain categories (Windows, applications, developer dependencies, package caches, containers,
  and so on). Anything it cannot explain stays "Not classified"; it does not guess. It keeps
  history, so it can tell you what grew since last time and where.
- **Cleanup**: shows exactly what a cleanup would remove and why, then moves approved items to a
  private **quarantine** folder on the same drive where you can restore them for 14 days. Output a
  tool regenerates (node_modules, build output, package caches, idle Rust incremental caches)
  can also be deleted at once after you type DELETE; the result reports the free space actually
  gained. Everything else is only ever moved to quarantine.
- **More tools it knows about**: Cargo, Go, uv, NuGet, Gradle, Maven, conda, Playwright, VS Code logs and crash dumps are measured and explained (listed for size; Sentinel does not remove them yet), old Git worktrees are shown with the command that removes them, and emulator images and AI model caches can be moved to quarantine one ticked item at a time. The Recycle Bin of a local drive can be emptied after you type EMPTY.
- **Free up space**: tell it how much you want back and the highest risk you accept; it proposes
  items, safest first, with a reason for each. Nothing moves until you confirm the full list.
- **Projects, Software, Dependencies, Containers**: read-only views of your development
  projects, installed programs, the runtimes they need, and Docker and WSL disk use. It never
  starts Docker, and it never removes software or touches Docker volumes or WSL disks.
- **Plugins** (optional): data files that teach Sentinel about another tool's cache folders. A
  plugin cannot run code, and everything it offers goes through the same checks, preview and
  confirmation as Sentinel's own cleanup types. See [docs/PLUGIN_AUTHORING.md](docs/PLUGIN_AUTHORING.md).
- **Background mode** (optional, off by default): keep Sentinel in the notification area so alerts work
  with the window closed, and optionally start it hidden when you sign in. Sentinel adds nothing to startup
  unless you turn that on, and removes it when you turn it off.
- **Low-space alerts** (optional, off by default): a Windows notification when a drive drops under
  10% free.

## What it will not do

- It does not run as administrator, and does not need to.
- It does not remove anything without your confirmation, and every removal is a reversible move.
- It does not touch protected locations: Documents, Desktop, Downloads, Pictures, Videos,
  OneDrive, program files, the Windows folder, Git repositories and their data, SSH and cloud
  credentials, `.env` files, browser profiles, virtual disks and password databases. No rule,
  or setting can lower that.
- It does not send your data anywhere. Sentinel has no account, no telemetry and no network
  features.
- It does not read your documents or files. It reads folder listings, sizes and dates, plus a
  few small project and tool files to recognise projects (such as `package.json`, `Cargo.toml`
  and Git's index). Those files are parsed as data, never run.

How this is enforced is written down in [docs/SAFETY_MODEL.md](docs/SAFETY_MODEL.md) and
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md); a security review of the code that moves files is in
[docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).

## Install

There is no public release yet. When there is, each release on GitHub carries the installer, a
portable zip, `SHA256SUMS` and build provenance you can check with
`gh attestation verify <file> --repo Viraj281105/Sentinel`. To build the installer yourself, see
[docs/RELEASING.md](docs/RELEASING.md). The installer installs for the current user only, with
no administrator prompt. It is **not code-signed**, so Windows SmartScreen will warn you the first
time you run it.

**Uninstalling** removes the program but keeps Sentinel's data, so quarantined items stay
restorable. To remove everything, delete `%LOCALAPPDATA%\dev.sentinel.app` (database and logs)
and the quarantine folder shown on the Cleanup page. If you turned on "Start Sentinel when I sign in", turn it off
first (Settings), or remove "Sentinel" under Windows Settings, Apps, Startup.

## Build and run from source

Requirements: Windows, Rust (stable, MSVC), Node 20 or newer, WebView2 (included in Windows 11).
It is developed and tested on Windows 11 only.

```powershell
npm ci
npm run tauri dev
```

The checks that CI runs, and the rest of the development workflow, are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). The design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
and the plan in [docs/ROADMAP.md](docs/ROADMAP.md).

## Where your data lives

- Database (analyses, history, settings, audit log): `%LOCALAPPDATA%\dev.sentinel.app\sentinel.db`
- Logs: `%LOCALAPPDATA%\dev.sentinel.app\logs`
- Quarantine: `%LOCALAPPDATA%\Sentinel\.sentinel-quarantine` on the profile drive; on every other drive an owner-only `.sentinel-quarantine-<id>` folder at the drive root

The database holds folder names, the paths of the largest files, sizes and dates. Never file
contents or secrets.

## Security

Please report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License and name

Copyright 2026 Viraj Jadhao. Sentinel is free and open source under the
[Apache License 2.0](LICENSE): you may use, change and share it, including commercially, as long
as you keep the copyright and [NOTICE](NOTICE) and say what you changed.

The licence does not cover the **Sentinel name and logo**. A fork or a redistributed build that
you change must use a different name and icon; see [TRADEMARKS.md](TRADEMARKS.md). Versions
published before 2026-12-11 were under the MIT License.

The bundled Geist and Geist Mono fonts are under the SIL Open Font License 1.1
([Geist](public/licenses/Geist-OFL.txt), [Geist Mono](public/licenses/Geist-Mono-OFL.txt)).
