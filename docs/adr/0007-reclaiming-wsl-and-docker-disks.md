# ADR 0007: Reclaiming WSL and Docker disk space is a guide, not an action

- Status: accepted (guide shipped); the study that would let a step be recommended without a warning is **not done**
- Date: 2026-12-12

## Context

Pruning inside Docker or a WSL distribution frees space inside its virtual disk, but the `.vhdx`
file on the drive does not shrink by itself. The person sees no gain. Getting it back needs
commands that stop every running distribution (`wsl --shutdown`) and, for the classic route,
administrator rights (`Optimize-VHD` needs the Hyper-V module, which Windows Home lacks;
`diskpart` works without it).

## Decision

Sentinel builds an ordered guide (`sentinel_containers::guide`) and runs none of it: prune what
the preview listed (never volumes), stop WSL, shrink each disk (sparse mode for the person's own
distributions on WSL 2.0 or newer, compaction for Docker Desktop's disks), start again. Every step
shows its exact command (quoted for PowerShell), whether it needs administrator rights, whether it
stops running distributions, and what could go wrong. An "I ran it" button reads the disk files'
sizes again and reports the real gain, zero included, and writes an activity record
(`guidedReclaim`) that states Sentinel changed nothing.

## What has not been verified

The plan called for a study on a disposable distribution first (does `--set-sparse` work
unelevated, does Docker's disk shrink after a prune, what breaks if compaction is interrupted).
That study needs WSL and Docker on the maintainer's machine and a disposable `wsl --import`, so
it was not run. The guide therefore carries a fixed warning that the steps follow Microsoft's and
Docker's documentation and have not been run end to end by this project. Do not remove that
warning until `docs/spikes/PHASE5_VHDX_RECLAIM.md` records a run.

## Consequences

- No elevation, no stopped distributions, no deleted volumes from Sentinel itself.
- The expected gain is shown only when Docker's own figures are all present; otherwise no number.
- Docker history (store v9) records at most one point an hour and keeps only the five largest
  image names per point.
