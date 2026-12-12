# Sentinel Threat Model

Status: rows T1, T2 and T3 are implemented in `sentinel-safety` (see SAFETY_MODEL.md for
limits). T14 is partly implemented: strict CSP with no remote origins, `freezePrototype`,
and a single capability granting `core:default` plus `dialog:allow-open` (the native folder picker; it returns only what the user picks). The only command that accepts a path is
`start_scan`, which is read-only; the path must be an existing absolute folder and is
canonicalized by `sentinel-safety` before use. Drill-down takes opaque node ids, not paths. T17 has
CI `npm audit`/`cargo audit` and committed lockfiles. All other mitigations are still
requirements, not claims about existing code.

## Assets

1. User data (documents, source repos, credentials, browser profiles, databases)
2. System integrity (Windows, installed software, WSL distros, Docker volumes)
3. User privacy (paths, software inventory, project names)
4. Integrity of the audit log and quarantine

## Trust boundaries

```
[Filesystem contents] --untrusted--> [Scanner/Detectors]
[Project files, package.json...] --untrusted--> [Detectors]
[Plugin manifests/rules] --untrusted--> [Capability gate → Policy]
[Frontend/webview]  --semi-trusted--> [Tauri commands]
[Policy engine + Executor] = trusted computing base
```

The Trusted Computing Base is deliberately small: `sentinel-safety` and the executor
in `sentinel-cleanup`.

## Threats and mitigations

| # | Threat | Mitigation (required) |
|---|---|---|
| T1 | Path traversal (`..`, mixed separators, `\\?\`, 8.3 short names, alternate data streams, trailing dots/spaces, device names) | Single canonicalization routine in `sentinel-safety`; all paths validated post-canonicalization; deny ADS and device-namespace paths . *Fuzzed:* see `crates/sentinel-safety/tests/fuzz.rs` (oracle comparison on 200k random paths, 30k hostile strings, 6k mutated real paths including through a junction) |
| T2 | Symlink/junction redirection to a protected target | Never follow reparse points during scan or delete; delete the link, not the target; canonicalize and re-check ancestry before acting |
| T3 | TOCTOU (path swapped between validation and delete) | *Implemented:* the executor re-assesses each item immediately before acting, then `ValidatedTarget::open_verified` revalidates and opens the object itself, checking volume serial, file index and link status on the handle; the move is a rename through that handle (`SetFileInformationByHandle`, no replace, same volume only). Residual: a file added inside a folder item after its descendant check moves with the folder (reversible) |
| T4 | Malicious/erroneous cleanup rules | Rules are data validated against the same policy; a rule cannot lower a path below its protection level; built-in providers use an allowlist of roots |
| T20 | Misclassification leading to harmful advice or action (e.g. a folder named `node_modules` or `$Recycle.Bin` created to look disposable) | Classification rules are compiled in, not user-supplied; categories are display-only and never grant cleanup eligibility (SAFETY_MODEL principle 6); unmatched paths stay `Unknown` |
| T5 | Malicious plugin | *Implemented, see T23 to T28 and docs/PLUGINS.md.* Data-only in v1; capability manifest (`filesystem.read`, `filesystem.cleanup`, `process.inspect`, `network.none`); dangerous capabilities need explicit user approval; plugins cannot bypass the policy engine |
| T6 to T8, T22 | Threats of the AI assistant | *Removed with the feature* ([ADR 0001](adr/0001-remove-ai-assistant.md)): Sentinel has no model and no network client. The numbers are not reused; bringing a model back needs these rows reviewed again (git history up to `8b6303e`) |
| T9 | Privilege escalation via elevated helper | Helper accepts only typed, pre-validated operations over an authenticated local channel; re-validates independently; no arbitrary path/command input |
| T10 | Malicious project files (e.g. crafted `package.json`, `.git` config) triggering code execution during detection | *Implemented in `sentinel-devenv`:* files are parsed only (serde_json, toml, line parsing), never executed; no package manager, build tool, script or Git command is run (a test plants a `preinstall` script and proves nothing ran); files over 1 MB are not read; parse failures become per-project warnings; names and versions are length-limited; junctions are not followed. Maven `pom.xml` is parsed with `roxmltree` (no external entities, 1 MB limit) and `settings.xml` (may hold passwords) is never read |
| T11 | Compromised package manager output when querying versions/caches | Prefer reading files/registry over invoking tools; when invoking, use absolute resolved paths, fixed args, timeouts, no shell. *Implemented for package caches:* no package manager is invoked; only default cache locations are used, `.npmrc` (may hold tokens) is never read, and each cache provider only accepts its own named folders |
| T12 | Registry manipulation / bogus uninstall entries | Registry treated as untrusted display data; never used as a path to delete |
| T19 | Local database disclosure or tampering (another local process reads or edits `sentinel.db`) | Stores metadata only (folder names, 50 largest file paths, sizes, times), never contents or secrets; lives in the per-user `%LOCALAPPDATA%` with default user-only ACLs; values read back are display data and are never used as paths to act on (the future executor revalidates everything through `sentinel-safety`); corrupt rows surface as errors, not crashes |
| T21 | The inspector runs an external program (`docker.exe`, and `node.exe --version`) that could be replaced or abused | *Implemented:* only absolute, resolved paths are run (never the current folder); the command set is a closed enum with fixed arguments, so no user, project-file or Docker output ever becomes an argument; no shell; bounded time and output; output is parsed as data. Only read-only Docker commands are ever sent. Residual: a malicious `docker.exe` earlier on `PATH` than Docker Desktop's folder would run (Docker Desktop's own folder is tried first) |
| T23 | A plugin names a root in user data or a protected area so that it is offered for cleanup | *Implemented in `sentinel-plugins`:* roots are an anchor (`localAppData`, `roamingAppData`, `userProfile`) plus a relative path with no `..`, drive, stream, wildcard, short-name or reserved-name parts; personal folders and the built-in protected names are refused at validation; at run time the root goes through `allowed_root`, every candidate through `validate` and every descendant through `check_protected`, as for built-ins; a root that links lead out of its anchor is not used |
| T24 | A plugin misdescribes its folders ("harmless") to talk the person into approving | Risk is `lowRisk` or `mediumRisk` only (never `safe`, so never in a Safe-ceiling plan) and the age has a floor; the review screen shows the resolved absolute folder, the name patterns and a live dry run, not just prose; the plugin's own words are marked "written by the plugin"; every run still lists each item for confirmation |
| T25 | The plugin file is replaced after approval | The approved manifest is stored in the database in canonical form with its SHA-256 and re-verified on every use (an edited row is skipped and reported); the file is never read again after inspection; approval takes only the fingerprint of an inspection made in this session |
| T26 | A different plugin impersonates or silently replaces an approved one | Provider ids are namespaced `plugin:<id>:<type>`; identity is (id, fingerprint); a changed file under an installed id is shown as a different plugin that replaces the old one and needs its own approval; there is no auto-update and no download |
| T27 | Resource exhaustion through a huge manifest or pathological patterns | 64 KB cap, at most 16 cleanup types, 32 names, 8 path parts, bounded text; one `*` per pattern, matched in linear time; at most 8 inspections held in memory; the preview's entry and depth budgets apply |
| T28 | Deception in the review screen (lookalike or control characters, bidi overrides, very long text) | Control, zero-width and direction-changing characters are refused in every text field; lengths are bounded; text renders as plain text; the fingerprint is shown |
| T29 | Sentinel makes itself resident or adds itself to startup without the person knowing, or starts with no way to open it | *Implemented:* background mode and the sign-in entry are both off by default and each needs its own switch in Settings; the entry is a single per-user (`HKCU`) Run value holding one quoted path and the fixed argument `--background`, never written elsewhere, never with elevation, removed when switched off, and read back from the registry as the source of truth (removing it in Windows' Startup apps list shows the switch as off); a hidden start only happens when background mode is also on and the tray icon was created, otherwise the window is shown and closing quits; the sign-in switch cannot be on without background mode |
| T30 | Another process signals the running Sentinel through its single-instance objects | The named mutex and event live in the per-session `Local\` namespace (no other user or session); a signal can only make the existing window show itself: it carries no data and runs no command |
| T31 | Immediate deletion removes something that is not rebuildable, or something the person did not mean | *Implemented in `sentinel-delete` (ADR 0002):* only cleanup types whose `rebuildable` flag is set (npm, Yarn and pip caches, project build output, Cargo incremental caches) are accepted, never a plugin or pnpm; a typed word is required and checked again by the backend; the audit record is written first; every item is re-assessed (protected paths, Git tracking, age, links, live Cargo build) and opened by identity immediately before removal; a link is removed, never what it points to |
| T32 | A quarantine folder at a drive root is created in advance by another account, or replaced by a link | *Implemented in `sentinel-quarantine::acl`:* the folder is created with an owner-only access list (the person, the system and administrators, not inherited); an existing folder is used only if its owner is the person or administrators, its list is protected and holds no other allow entry (an entry kind that is not recognised is refused), and it is not a link. Tested on real folders |
| T33 | A manifest in a drive-root quarantine is edited so a restore goes somewhere else | *Implemented:* manifests are sealed with HMAC-SHA-256 over what a restore relies on (operation, drive, provider, times, each index and original path); a mismatch refuses restore and listing. The key is in the database, so a program running as the same person that can read the database is not stopped: the seal is a second lock behind the access list |
| T34 | The clock is set back or wrong so that deletion of expired quarantine items happens at the wrong time | *Implemented:* if the clock reads more than a day before the latest time recorded, nothing expired is deleted until it catches up, and the Quarantine page says so. A clock set forward is not detectable from here and would expire items early; the loss is bounded to items the person had already moved out of use |
| T35 | A variable (`npm_config_cache`, `PIP_CACHE_DIR`, `YARN_CACHE_FOLDER`) points the cache cleanup at a folder it should not touch | *Implemented:* a variable only suggests a folder. It is used only after the person approves that exact path, which must be a real folder (not a link), not a drive or top-level folder, not protected, and must already hold what that tool creates (`_cacache`, `http`, ...). It is checked again at every use. `.npmrc` is never read |
| T13 | Tampered audit log or quarantine | *Implemented for the audit log:* SQLite triggers reject UPDATE/DELETE; SHA-256 hash chain over canonical record JSON; verifier reports the first missing, reordered or edited record and the Activity page shows it. Known limits: an attacker with write access to the file can drop the triggers and rebuild a consistent chain, and truncating the newest records leaves a valid shorter chain (anchoring the head outside the database is a later hardening item). Quarantine (implemented and connected; items move only after explicit confirmation): lives in the user's private profile folder; must be a plain folder, not a link; manifests are versioned and operation ids restricted to `[A-Za-z0-9_-]` so they cannot escape the folder; restore never overwrites and re-checks the destination with the policy; purge deletes only inside the quarantine folder without following links. *Reviewed (docs/SECURITY_REVIEW.md):* a record is only honoured by the folder it sits in, a bad folder cannot stop other purges, and an item stranded by a crash is still restorable. Residual: the records are unsealed plain files, and purge trusts the system clock |
| T14 | Webview compromise (XSS) invoking commands | Strict CSP, no remote content, minimal Tauri capability allowlist, commands take opaque plan IDs not raw paths |
| T15 | Command injection | No shell invocation with constructed strings; typed args only |
| T16 | DoS via huge/infinite trees, hard-link loops, or unresponsive volumes | Depth/entry budgets, cancellation, reparse-point non-traversal. *Implemented:* drive discovery never queries network/optical drives, suppresses OS error dialogs and runs off the UI thread; the directory scanner never enters reparse points (junction loops are tested), and enforces depth/entry budgets, a bounded thread pool and cancellation |
| T17 | Supply-chain compromise of dependencies | `cargo-deny`/`cargo audit`, `npm audit`, lockfiles committed, minimal dependencies, CI checks |
| T18 | Sensitive data in logs | Redaction in `tracing` layer; never log contents/tokens |

## Out of scope (initially)

Malicious local administrator; kernel-level attackers; physical access.

## Security review gates

Any change under `sentinel-safety`, executor, elevation helper, or plugin capability
handling requires tests covering the relevant rows above and an update to this file.
