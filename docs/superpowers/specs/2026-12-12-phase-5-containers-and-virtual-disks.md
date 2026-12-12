# Phase 5 design: containers and virtual disks

Written 2026-12-12. Status: **design for approval; nothing is built.** Parent:
[2026-12-01-sentinel-roadmap-design.md](2026-12-01-sentinel-roadmap-design.md) (items 5.1 to 5.3).
Plan: [../plans/2026-12-12-phase-5-containers-and-virtual-disks.md](../plans/2026-12-12-phase-5-containers-and-virtual-disks.md).

## Problem

On the maintainer's machine the largest single item is Docker's data disk (43.8 GB). Today
Sentinel shows image, volume and build-cache sizes and prune *previews* (`sentinel-containers`:
`docker.rs`, `prune.rs`, `wsl.rs`), but after a prune the `.vhdx` does not shrink, so the person
sees no gain. Sentinel also keeps no history of what is inside Docker's use.

## Decisions

1. **Study first (5.1), written as an ADR with measurements, before any UI.** Questions, each
   answered on this machine with commands that change nothing or only a disposable test distro:
   - Does `wsl --manage <distro> --set-sparse true` work unelevated, on which WSL version, and does
     it reclaim space automatically after a prune (it is the unelevated route if so)?
   - Does Docker Desktop's data disk shrink after prune without manual compaction on this version?
   - Which commands need administrator rights (`Optimize-VHD`, `diskpart compact vdisk`) and what
     breaks if the distro is running (`wsl --shutdown` stops everything, including Docker).
   - What is lost if compaction fails mid-way? (Back-up advice is part of the guide.)
   Result is a compatibility table keyed by WSL and Docker Desktop versions the study actually ran.
2. **Sentinel runs nothing that needs elevation and nothing that stops a running distro.** The
   guide shows the exact commands (copy button), ordered: 1) prune what the preview listed, 2) stop
   WSL (explicit warning: this stops all distros and Docker), 3) compact, 4) start again. Each step
   says what it does, what could go wrong and whether it needs administrator rights.
3. **"I ran it" re-measure:** one button reads the `.vhdx` file sizes again (existing
   `inspect_wsl` and Docker disk lookup) and reports the real gain beside the prune estimate.
   It writes an audit record `kind: GuidedReclaim` with before and after bytes and the steps the
   person said they ran. Nothing in it claims Sentinel did the work.
4. **Expected gain** = Docker's own reclaimable estimate (already shown) bounded above by
   `vhdx size - used size inside` when the inside size is known (from `docker system df`); if not
   known, the guide says so instead of showing a number.
5. **History of Docker use (5.3):** one row per Containers visit or scheduled analysis in
   `docker_snapshots(at_ms, images_bytes, containers_bytes, volumes_bytes, build_cache_bytes, vhdx_bytes)`,
   store v9, thinned like analyses (the existing thinning approach). A chart shows each segment
   over time and the gap between `vhdx_bytes` and used bytes, which is exactly the space prune
   cannot return without compaction. Never stores image names beyond the top 5 by size.
6. **Volumes and distribution data are never removed automatically**; the guide labels volume
   pruning "can delete databases" and lists volumes with last-used time when Docker reports it.

## Interfaces

- `sentinel_containers::reclaim::guide(docker: &DockerOverview, wsl: &WslInventory, versions: &Versions) -> ReclaimGuide { steps: Vec<Step>, expected_gain_bytes: Option<u64>, warnings: Vec<String> }`
- `Step { title, command: String, needs_admin: bool, stops_running_distros: bool, why: String, risk: String }`
- Commands: `reclaim_guide() -> ReclaimGuide`, `reclaim_remeasure(before_bytes: u64) -> RemeasureResult { after_bytes, gained_bytes }`, `docker_history() -> Vec<DockerSnapshot>`.
- Store v9 table `docker_snapshots`; `AuditKind::GuidedReclaim`.

## Risks and tests

| Risk | Test |
|---|---|
| Command text built from distro names with spaces or quotes | `commands_quote_distro_names` |
| Guide suggests compaction while Docker data disk is the only copy of volumes | `guide_warns_about_volumes_before_compact` |
| Gain claimed when sizes are unknown | `unknown_inside_size_gives_no_number` |
| History grows without bound | `docker_snapshots_are_thinned` |
| Guide shown when Docker/WSL absent | `no_docker_no_wsl_gives_empty_guide_with_reason` |

## Non-goals

Sentinel does not start Docker, stop WSL, run `docker prune`, or edit `.wslconfig`.
