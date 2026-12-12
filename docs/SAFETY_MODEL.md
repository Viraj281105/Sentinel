# Sentinel Safety Model

Status: path validation (`sentinel-safety`), dry-run previews (`sentinel-cleanup`), the
audit log (`sentinel-store`) and the quarantine executor (`sentinel-quarantine`) are
implemented. The executor is connected to the app (maintainer approval, 2026-09-30):
items move only after the user confirms a list of exactly those items on the Cleanup
page, and the backend re-checks each one. Expired quarantine is purged in the background
at startup. The first real run on the maintainer's machine has not happened yet.

**Audit rule for the executor:** the audit record for an operation is written before any
file is touched, and if it cannot be written the operation does not run. A second record
states the outcome. Previews change nothing, so a failed preview record is logged but the
preview is still shown.

## Maintainer decisions (2026-09-30)

1. **Quarantine location:** a per-volume `.sentinel-quarantine` folder at each drive root,
   so removal is a same-volume move (instant, no copy, reversible). Items are kept for
   14 days, then purged; the purge is itself audited. The folder name is a built-in
   protected name, so no provider can target it.
2. **Elevation:** the app always runs unelevated. Targets that need administrator rights
   (Windows TEMP, Windows Update cache) wait for a separate minimal elevated helper or a
   per-operation UAC prompt, designed and reviewed separately.
3. **No permanent deletion in v1:** every removal goes to quarantine. *Changed on 2026-12-01 for
   rebuildable output by [ADR 0002](adr/0002-delete-rebuildable-output.md); not implemented, so
   this is still how the app behaves.*

**Refinement of decision 1 (confirmed by the maintainer, 2026-09-30):** on the
volume that holds the user profile, quarantine lives at
`%LOCALAPPDATA%\Sentinel\.sentinel-quarantine`, not `C:\.sentinel-quarantine`. Reason: a
folder created at a drive root inherits that root's ACL, and other local accounts can
create folders there (so could pre-create it) and often read their contents. The profile
location is private to the user by default ACL, is on the same volume as the user's TEMP
folder (moves stay instant renames), and keeps the protected folder name. Quarantine on
other volumes is not implemented; items there are refused until a location with an
owner-only protected ACL and ownership verification is designed.

## Quarantine executor

In the app: `cleanup_run(provider, approved)` accepts 1 to 10,000 paths, which the UI
takes only from a preview's eligible items after the user confirms a dialog listing every
one (focus starts on Cancel; Escape cancels). `quarantine_restore` restores one item.
Both write audit records through the same database-backed sink as previews.

For `quarantine(policy, provider, approved, …)`:

1. Write a `Started` audit record. If it fails, return without creating anything.
2. Ensure the quarantine folder exists, is a plain folder (not a link) and is in canonical
   form; otherwise refuse the whole operation.
3. Create `<quarantine>\<operation id>\` and write `manifest.json` listing every approved
   item as `pending` (written again after every move; atomic replace).
4. For each approved path, independently:
   - it must be a direct child of one of the provider's roots, or it is skipped;
   - `sentinel_cleanup::assess` re-runs the full preview check (validation, every
     descendant against protected locations, minimum age); anything no longer eligible
     is skipped with the reason;
   - it must be on the quarantine folder's volume;
   - `ValidatedTarget::open_verified` revalidates and opens the object itself with
     rename access, checking volume serial, file index and link status on the handle;
     a sharing or access error means "in use" and the item is skipped;
   - the handle is renamed to `<operation id>\<n>` with `SetFileInformationByHandle`
     (`ReplaceIfExists = false`). A rename cannot cross volumes, so a move is never a
     copy-and-delete, and nothing is overwritten.
5. Write an outcome audit record (`succeeded`, `partiallySucceeded`, `noChanges` or
   `failed`, with every entry's status). If that write fails the moves stand (the
   manifest and the `Started` record describe them) and the failure is logged.

**Restore** refuses if anything exists at the original path, re-checks the destination
with `allowed_root` and `check_protected`, writes a `Started` audit record first, and
renames by handle without replacing.

**Purge** removes operations whose 14-day retention has ended: `Started` record first,
then each quarantined item is deleted without following links (`remove_dir_all` does not
traverse junctions on Windows; a quarantined link is removed as a link), then the
operation folder. Nothing outside the quarantine folder is ever deleted.

**Known limit:** between the descendant check in step 4 and the rename, another process
could add a file inside a folder item. That file would be quarantined with the folder
(reversibly, and listed nowhere in the manifest). The window is milliseconds; closing it
would need per-file moves.

## Principles

1. Sentinel never deletes what it cannot explain.
2. Deterministic code decides.
3. Default action is reversible (quarantine), not permanent deletion.
4. Every destructive operation is dry-runnable, approved, and audited.
5. Protected always wins: no rule, plugin or user setting lowers a
   `PROTECTED` path.
6. Classification describes; it never authorizes. A storage category (e.g. "Package
   caches", "Temporary files") is display information from `sentinel-classify`. Cleanup
   eligibility comes only from a cleanup provider's own allowed roots and rules, validated
   by `sentinel-safety`. Nothing may treat "classified as X" as "safe to delete".

## Risk levels

| Level | Meaning | Examples | Automation |
|---|---|---|---|
| `SAFE` | Regenerable, no user data | user TEMP (aged), expired crash dumps, known package caches | May be auto-cleaned only if the user enabled auto-cleanup |
| `LOW_RISK` | Regenerable with some cost | stale build artifacts | Per-plan approval |
| `MEDIUM_RISK` | Regenerable but costly / may affect a project | inactive `node_modules`, unused Docker images | Explicit approval with project impact shown |
| `HIGH_RISK` | Hard or impossible to recover | runtime versions, WSL data, Docker volumes | Never automatic. Runtimes/WSL: recommendation only (no uninstall in v1). Volumes: manual confirmation with typed acknowledgement |
| `PROTECTED` | Never touched | credentials, source, user documents, system-critical | Cannot be selected, planned, or executed |

A planner given a risk ceiling never includes candidates above it.

## Protected paths (minimum set)

Desktop, Documents, Downloads, Pictures, Videos, OneDrive roots, `.ssh`, any Git
working tree contents and `.git`, `.env*`, credential stores (Windows Credential
Manager vault, `.aws`, `.azure`, `.kube`, `.gnupg`, npm/pip auth config), browser
profile directories, application databases, WSL distribution VHDX files
(`ext4.vhdx`), Docker volume storage, the Windows directory itself (except specific
allowlisted cache subfolders), and Sentinel's own data/quarantine/audit directories.

Enforcement is **not string matching**. Procedure:

1. Canonicalize (resolve `..`, case-fold per NTFS rules, expand 8.3 names, strip `\\?\`
   prefix consistently, reject ADS and device namespaces).
2. Resolve known-folder locations via `SHGetKnownFolderPath`, not environment strings.
3. Reject if the path or any ancestor is a reparse point that leaves the provider root.
4. Test containment by component-wise ancestry, never by `starts_with` on strings.
5. Re-run steps 1–4 on the open handle immediately before the operation.

### Implemented behavior and known limits (`sentinel-safety`)

- Protection is checked in three directions: the path is *inside* a protected root, *is* one,
  or would *contain* one (so deleting a parent can never take a protected child with it).
  Provider roots may contain protected children; those are guarded per target.
- Folder redirection is handled: on a machine where Documents lives in OneDrive, the stale
  `%USERPROFILE%\Documents` is protected as well as the redirected location.
- A target must be in canonical form. A path using a junction, symlink or 8.3 alias in any
  ancestor is refused (`NotCanonical`). The final component may itself be a link and is then
  reported as `TargetKind::Link`; only the link may be removed.
- `revalidate` catches an object being swapped (different file index) or replaced by a
  junction between validation and use. It narrows, but cannot fully close, the
  check-to-use window; the executor must additionally operate through handles.
- **Not yet implemented:** working-tree protection for Git repositories (only `.git` itself
  is protected today; project-aware rules arrive with project detection, Phase 4) and
  per-descendant checks during recursive deletion (`Policy::check_protected` exists for
  the executor to use on each enumerated entry).
- Any reparse point, including cloud-file placeholders, is treated as a link.

## Dry-run preview (implemented)

`sentinel_cleanup::preview` contains no filesystem-mutating call. For each provider root:

1. Missing roots are reported, not errors. The root must pass `Policy::allowed_root`.
2. Every direct child is a candidate and must pass `Policy::validate` (canonical form, no
   link or short-name ancestors, inside the root, not protected, not containing a
   protected location). Refusals become `Protected` or `Skipped` with the reason.
3. Folders are walked without following links; **every** entry inside is checked with
   `Policy::check_protected`. One protected item (a `.git`, a `.env`, a key file) makes
   the whole candidate `Protected`.
4. The newest modification time anywhere inside, links included, must be older than the
   provider's minimum age, otherwise `TooRecent`. A newly created link counts as recent
   activity.
5. Anything that cannot be read completely (access denied, depth or entry limits,
   cancellation) is `Skipped`, never assumed safe.
6. A top-level link is shown as `Link` with zero size: a real run would remove the link
   only.

Tests prove the preview leaves a fixture byte-for-byte unchanged (paths, sizes, times).
Not yet shown: which applications or projects an item belongs to (needs Phase 4/5
inventory), and whether files are in use (only knowable at execution, where locked files
will be skipped).

## Cleanup providers (contract)

Each provider declares: name, category, allowed roots, discovery, eligibility
(including minimum age), risk level, explanation, regenerability, recovery behavior,
execution strategy, and validation. The provider is *data plus pure logic*; execution
always goes through the shared executor. Providers cannot touch paths outside their
declared roots.

Implemented contract (`CleanupProvider`): `info()` (including `min_age_days`,
`can_clean`, `note`), `roots()`, `is_candidate(root, name)` and `exclusions()`. A provider
that names its candidates (package caches, project artifacts) can never have any other
child of its root listed or moved: preview filters on it and the executor re-checks it
for every approved path. Exclusions are shown in previews as protected or skipped items
with the reason. An analysis-only provider (`can_clean = false`, e.g. the pnpm store,
whose files are hard-linked into projects) is previewed for size but nothing is eligible,
and the executor refuses it before writing anything.

### Inactive project artifacts (`project-artifacts`, medium risk)

Built for an explicit list of project folders at preview time and again at run time; saved
search results are never trusted. Per project:

1. The folder must still exist and still be a project (`sentinel_devenv::inspect`).
2. It must be inactive: its newest change anywhere in its own files (dependency, VCS and
   artifact folders excluded; bounded walk, unknown if the bound is hit) must be at least
   90 days old. Folder timestamps alone are not enough on Windows: they do not change when
   a file deep inside is edited.
3. Only the artifact folders the detector identified for that project type are candidates
   (`node_modules`, `.next`, folders with `pyvenv.cfg`, Python tool caches, Cargo `target`,
   Gradle `build`/`.gradle`, .NET `bin`/`obj`).
4. Git must track nothing under the folder, determined by parsing the repository's index
   (v2-v4, worktrees). If the index cannot be read reliably (e.g. split index), the folder
   is excluded. On the maintainer's machine this protected a committed virtual
   environment.
5. The usual preview and executor checks then apply (90-day age of the folder's own
   contents, protected descendants, in-use skip, confirmation, quarantine, audit).

## Operation lifecycle

```
discover → analyze → preview (dry-run) → plan (opaque IDs)
   → policy validate → user approval → re-validate → execute (quarantine|recycle|delete)
   → verify → audit
```

- **Dry-run**: full pipeline minus the final mutation. Reports file count, bytes,
  reason, risk, affected apps and projects. Provably performs no writes (tested via
  a read-only filesystem fixture).
- **Quarantine**: move to Sentinel's quarantine on the same volume when possible
  (cheap, atomic); manifest records original path, timestamp, reason, operation ID.
  Restore is supported; automatic expiry purges quarantined items after a
  configurable period (default 14 days), itself audited.
- **Audit**: append-only, hash-chained records: timestamp, user, operation ID,
  provider, files, bytes, policy decision, approval, result, errors.

## Special cases

- **Docker**: distinguish running/stopped containers, used/unused/dangling images,
  build cache, volumes, networks. Volumes are HIGH_RISK, never auto-deleted. Cleanup,
  when eventually implemented, calls typed Docker API operations, not shell strings.
- **WSL**: detect and report only. Never delete or modify distributions.
- **Maven/Gradle**: analysis only until cache structure handling is proven by tests.
- **Runtimes**: recommendation only; Sentinel does not uninstall software.
- **Files in use / locked**: skipped and reported as `Locked`, never forced.

## Real-machine safety during development

Destructive tests run only against temp fixtures created by the test itself. Any code
path that deletes is compiled with a test hook to root all operations under a
sandbox directory. Inspection of the real machine is read-only.

## Docker prune is never run

The Containers page previews what Docker's prune commands would remove, but Sentinel
never executes `docker ... prune` (or any Docker command that changes state). Docker
deletes outright; there is no quarantine, restore or audit trail Sentinel could provide
for it, so offering it would break the rule that every deletion is reversible and
audited. Adding it would need a separate maintainer decision and a design for what
"reversible" means for images, build cache and volumes.

## Immediate deletion, per-drive quarantine and hard links (phase 1)

- **Delete now** exists only for output a tool regenerates (`ProviderInfo.rebuildable`). It lives in `sentinel-delete`, is refused for plugins, pnpm and anything else, needs the typed word `DELETE`, and re-checks every item exactly as a preview does before removing it. See ADR 0002.
- **Quarantine is per drive.** A move is a rename and cannot cross drives, so an item on `D:` goes to an owner-only folder at the root of `D:`; the profile drive keeps the folder in the person's profile. `sentinel_quarantine::set::QuarantineSet` picks the quarantine for each path and finds the one holding an operation.
- **Hard links.** `PreviewItem.freeable_bytes` is what removal gives back: a file with several names inside the item counts once, and a file with another name outside it counts zero. `bytes` stays the space the item occupies. The plan and the eligible totals use `freeable_bytes`.
- **Measured, not estimated.** After a run the app reports the change in free space on the drive, measured before and after, rather than the size of what was selected.
- **Idle period.** How long a project's build output must be unchanged is the person's choice (1 to 365 days, default 90) and is what every preview, plan and message uses.
- **Not covered.** The seal key and the manifests are readable by a program running as the same person. Deleting from quarantine and the hourly purge cannot detect a clock set forward.
