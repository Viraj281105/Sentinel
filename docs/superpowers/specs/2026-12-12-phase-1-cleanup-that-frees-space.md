# Phase 1 design: cleanup that actually frees space

Written 2026-12-12. Status: **design for approval; nothing is built.** Parent:
[2026-12-01-sentinel-roadmap-design.md](2026-12-01-sentinel-roadmap-design.md) (items 1.1 to 1.8).
Plan: [../plans/2026-12-12-phase-1-cleanup-that-frees-space.md](../plans/2026-12-12-phase-1-cleanup-that-frees-space.md).
Decision record: [ADR 0002](../../adr/0002-delete-rebuildable-output.md).

## Problem

Quarantine is a same-drive move, so a "cleanup" frees nothing for 14 days, and the executor skips
anything not on the profile drive (`crates/sentinel-quarantine/src/lib.rs`, `drive_of` check in
`move_one`). Package caches are found only at default paths. The plan screen says it "frees
about N GB" without measuring. A developer with a full D: gets nothing.

## Decisions

1. **Approach A, delete first** (the maintainer chose it on 2026-12-01): immediate deletion of
   *rebuildable* output on any fixed drive ships first. Per-drive quarantine (1.1) follows and
   adds undo for other drives. Reason: space back sooner; the hard permissions work (ACLs) does
   not delay the main value.
2. **Deleting code lives in its own crate, `sentinel-delete`.** `sentinel-cleanup` stays unable
   to modify the filesystem (its stated guarantee); `sentinel-quarantine` stays "moves only,
   purges only its own folder". A third crate keeps the blast radius of irreversible code small and
   gives the security review one place to read.
3. **A cleanup type must opt in.** `ProviderInfo` gains `rebuildable: bool`, default `false`.
   `true` only for project build output, npm/Yarn/pip download caches and (later) tool caches
   whose tool re-creates them. Plugin providers are always `false` (ADR 0002). Temp files are
   `false`: nothing re-creates them.
4. **Delete needs a second confirmation** in the UI and is chosen per run, never a saved default.
5. **Every existing check still applies**, in this order, immediately before each removal:
   audit `Started` written first; `assess()` re-run; `ValidatedTarget::open_verified`; removal
   through `std::fs::remove_dir_all` / `remove_file` on the verified path, which on Windows does
   not follow links; the outcome is audited with bytes measured, not estimated.
6. **Honest numbers.** Every result shows `moved` (to quarantine), `deleted`, and
   `free space gained`, the last measured as `free_after - free_before` of the drive. No screen
   uses "freed" for quarantined bytes.
7. **Idle period** is a setting (`idle_days`, 1 to 365, default 90 to keep today's behaviour),
   shown in every preview that uses it. A stored plan is re-checked at run time; a changed setting
   invalidates previews (the existing "stale plan cannot run twice" rule).
8. **Incremental caches in active Rust projects** (`target\<profile>\incremental\<session>`):
   one session folder at a time, candidate when its newest file is older than `idle_days`.
   Refused while Cargo holds the profile's `.cargo-lock` (tested with a non-blocking lock attempt)
   or any `cargo.exe`/`rustc.exe` process runs for this user.
9. **Relocated caches** (1.5): environment variables and the HKCU environment *suggest* a root
   (`npm_config_cache`, `PIP_CACHE_DIR`, `YARN_CACHE_FOLDER`, `CARGO_HOME`, `GRADLE_USER_HOME`,
   `GOCACHE`, `NUGET_PACKAGES`). A suggestion does nothing until the person approves that exact
   canonical path once. The approval is stored (store v8), re-validated at every use (not
   protected, not a link, not a drive root or a parent of a protected folder, expected child names
   present), and removed if validation fails. `.npmrc` is still never read (credentials). Reason:
   the temp provider ignores `%TEMP%` because any process can change it; the same logic applies.
10. **Hard links** (1.8): the previewer records `(volume serial, file index)` and the link count
    per file. Bytes are counted once per file inside the item, and a file whose link count exceeds
    the links seen inside the item counts as 0 freed (something outside still holds it).

## Interfaces (new or changed)

- `ProviderInfo.rebuildable: bool` (ts-rs binding regenerated).
- `sentinel_delete::delete_now(policy, provider, approved, ctx, audit) -> Result<DeleteReport, DeleteError>`
  with `DeleteReport { deleted: Vec<DeletedItem>, skipped: Vec<SkippedItem>, bytes_deleted: u64 }`.
- `sentinel_scanner::drives::free_bytes(root: &str) -> Option<u64>`, a thin wrapper over the existing
  `query_drive(root)` so that "free space gained" is measured the same way the Storage page shows it.
- `PreviewItem.freeable_bytes: u64` next to `bytes`.
- `Quarantine::for_volume(root_of_volume: &Path) -> Result<Quarantine, QuarantineError>` (1.1).
- Store v8: table `approved_cache_roots(kind TEXT, path TEXT PRIMARY KEY, source TEXT, approved_at_ms INTEGER)`;
  setting key `idle_days`.
- Commands: `cleanup_delete_run`, `cache_root_suggestions`, `cache_root_approve`, `cache_root_forget`,
  `set_idle_days` (through `set_preferences`).

## Per-drive quarantine (1.1) and delete from quarantine (1.3b)

- Location: `<drive>:\.sentinel-quarantine`, created hidden. Owner-only protected DACL (current
  user and SYSTEM only), applied at creation. On every open: owner must be the current user,
  the folder must be a plain directory (not a reparse point), DACL must not grant others write.
  A pre-created or foreign-owned folder is refused with `UnsafeLocation`, never "fixed".
- Manifests gain `volume` and are sealed with an HMAC over the manifest using a key held in the
  profile database (residual risk named in `SECURITY_REVIEW.md`); an entry whose seal fails is
  listed but cannot be restored or purged.
- "Delete now" for a quarantined operation reuses `purge` with an `early: true` audit marker.
- Purge also runs hourly while the app is open. **Clock guard**: the last seen time is stored in
  the database; if `now < last_seen - 24 h` purge is skipped and the banner says why.

## Non-goals

No deletion of anything user-authored, anything Git tracks, or anything a plugin offers. No
elevation. No running of `cargo clean` or other tools.

## Risks and how the tests pin them

| Risk | Pinned by |
|---|---|
| A junction inside the item points outside it and the delete follows it | `delete_does_not_follow_junction` |
| Item changes between preview and delete (becomes Git-tracked, gains `.env`) | `delete_skips_item_that_gained_protected_file` |
| Process holds a file | `delete_skips_in_use_item` |
| Crash between audit `Started` and removal | `crash_leaves_started_record_and_item_intact` |
| Env var set to `C:\Users\me\Documents` | `suggestion_in_protected_location_is_refused` |
| Cargo session folder removed while a build runs | `incremental_refused_while_lock_held` |
| Wrong system clock purges early | `purge_skipped_when_clock_goes_back` |

## Documentation to update when built

`SAFETY_MODEL.md` (decision 3 changes), `THREAT_MODEL.md` (new rows for delete, approvals, per-drive
quarantine), `SECURITY_REVIEW.md` (review of `sentinel-delete`), README ("every removal is a
reversible move" becomes "reversible unless you choose delete"), `ROADMAP.md`, changelog.
