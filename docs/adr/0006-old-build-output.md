# ADR 0006: Do not offer "old build output inside a target folder" yet

Status: no-go for now, 2026-12-12. Revisit only with measurements (below).

## Context

A Rust `target` folder holds many generations of build output. Tools such as `cargo-sweep` remove
files older than a time, or not used by the installed toolchain, and keep the rest. That could free
most of a large `target` without making the next build start from nothing.

Sentinel already offers whole build folders (with an age limit, a check that nothing Git tracks is
inside, and a check that no build is running) and Cargo's incremental caches.

## What was not done

The study the plan asked for was **not run**: `cargo-sweep` was not read or installed, and no
`target` folder here was measured before and after. No figures are claimed.

## Decision

Do not write code for it. Reasons that do not need measurements:

- Deciding which files inside `target` the next build will still use depends on the toolchain, the
  profile, the features and the build script output. Sentinel would be guessing about files another
  program owns, and a wrong guess means a surprise full rebuild.
- Today's choices are simple to explain: the whole folder goes after N idle days, or it stays.
- A person who wants the finer tool can run `cargo sweep` themselves; the Projects page can say so.

## Go conditions

Reopen when someone records, on at least three real projects: bytes freed, whether the next build
recompiled more than the changed crates, and the exact tool version and flags. A go also needs the
removal limited to files below `target\<profile>\deps`, `build` and `incremental`, re-checked for
being in use at the moment of removal, and a failing test first.

## Consequences

No change to what Sentinel removes. The pnpm guidance (command shown, person runs it, Sentinel
measures again) shipped separately and does not depend on this decision.
