# ADR 0002: Allow rebuildable output to be deleted at once

Status: accepted, 2026-12-01 (maintainer's decision). Implemented 2026-12-12 in phase 1 (`sentinel-delete`, the typed-word confirmation, measured free space). Changes decision 3 of
2026-09-30 in `docs/SAFETY_MODEL.md` ("no permanent deletion in v1").

## Context

Quarantine is a same-drive move, so it frees no space until items are purged 14 days later.
Someone with a full disk needs the space now. The largest candidates for developers are build
output and caches that their tools can make again.

## Decision

- Rebuildable output may be deleted at once.
- Only when the person chooses it for that run, and confirms a second time.
- Quarantine stays the default, and the only option for everything else.
- In active projects, incremental compiler caches idle longer than the person's chosen period
  count as candidates.
- Every existing check still applies: protected locations, nothing Git tracks, nothing in use,
  re-assessment just before acting, and an audit record written first.

## Consequences

- A deletion cannot be undone. A mistake in what counts as rebuildable now costs more, so each
  cleanup type must say whether it qualifies, and plugins do not qualify without a new decision.
- The deleting code needs its own tests (links, items in use, interruption) and a security review
  before release.
- `SAFETY_MODEL.md` and `THREAT_MODEL.md` are updated when the behaviour is built.
