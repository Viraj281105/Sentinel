# Phase 5: Containers and Virtual Disks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a developer exactly how to get the space back from Docker and WSL disks, measure the real gain, and chart what is inside Docker's use over time.

**Architecture:** A pure `reclaim` module in `sentinel-containers` builds an ordered, quoted command guide from inspected state; the app re-measures disk files on request and stores Docker snapshots. Sentinel executes none of the commands.

**Tech Stack:** Rust 2024, `sentinel-containers`, `sentinel-store` v9, React/TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-12-phase-5-containers-and-virtual-disks.md`

## Global Constraints

- Sentinel never starts Docker, stops WSL, runs prune, or needs administrator rights.
- Docker volumes and WSL distribution data are never removed by Sentinel.
- Commands shown are built only from fixed text plus quoted inspected names.
- Image names beyond the top 5 by size are not stored.
- Standard checks before every commit (see Phase 1 plan).

## Review Focus

- A distro name with spaces, quotes or `&`: the shown command is correctly quoted for PowerShell.
- Docker not installed, WSL not installed, or only one of them: the page explains, no empty steps.
- `.vhdx` is on another drive than C:: sizes still read, command paths quoted.
- Re-measure after the person ran nothing: gain 0 is reported plainly.
- Docker reports a negative or missing reclaimable figure: no number shown.

---

### Task 1: Study (5.1) and ADR

**Files:**
- Create: `docs/adr/0007-reclaiming-wsl-and-docker-disks.md`, `docs/spikes/PHASE5_VHDX_RECLAIM.md`

- [ ] **Step 1: Ask the maintainer** before touching WSL or Docker on their machine; use a disposable distro (`wsl --import` of a small rootfs) for anything that writes.
- [ ] **Step 2: Record** versions (`wsl --version`, `docker version`), `wsl --manage` sparse support and effect, whether Docker data disk shrinks after `docker system prune -a` and a fstrim, and which steps need elevation.
- [ ] **Step 3: Write the compatibility table and ADR** (decision: guide only; which steps are offered by version).
- [ ] **Step 4: Commit** `docs: study of WSL and Docker disk reclaim`.

### Task 2: Reclaim guide builder

**Files:**
- Create: `crates/sentinel-containers/src/reclaim.rs`, `crates/sentinel-containers/tests/reclaim.rs`
- Modify: `crates/sentinel-containers/src/lib.rs`

**Interfaces:**
- Produces: `guide(...)`, `Step`, `ReclaimGuide` as in the spec; `fn ps_quote(s: &str) -> String` (single-quote with doubled single quotes).

- [ ] **Step 1: Write failing tests** `commands_quote_distro_names` (names `a b`, `it's`, `x&y`), `guide_orders_prune_then_shutdown_then_compact`, `shutdown_step_flags_stops_running_distros`, `guide_warns_about_volumes_before_compact`, `unknown_inside_size_gives_no_number`, `no_docker_no_wsl_gives_empty_guide_with_reason`.
- [ ] **Step 2: Run → FAIL. Step 3: Implement** per the ADR's compatibility table (sparse option first when the study says it works unelevated).
- [ ] **Step 4: Run all checks; commit** `feat(containers): guided reclaim steps`.

### Task 3: Guide page and re-measure

**Files:**
- Create: `src-tauri/src/commands/reclaim.rs`, `src/pages/ContainersReclaim.tsx` (a tab on `Containers.tsx`), test file
- Modify: `crates/sentinel-store/src/lib.rs` (`AuditKind::GuidedReclaim`), `src-tauri/src/lib.rs`

**Interfaces:**
- Produces: `reclaim_guide() -> ReclaimGuide`; `reclaim_remeasure(before_bytes: u64, steps_ran: Vec<String>) -> RemeasureResult`.

- [ ] **Step 1: Write failing tests** UI `shows_each_step_with_copy_and_warnings`, `admin_steps_are_labelled`, `remeasure_reports_zero_plainly`; Rust `remeasure_writes_audit_record_with_before_and_after`.
- [ ] **Step 2: Implement, run all checks, check in a headless browser at 1280×820 and 960×600; commit** `feat(containers): reclaim guide and re-measure`.

### Task 4: Docker history (5.3)

**Files:**
- Modify: `crates/sentinel-store/src/lib.rs` (v9 migration), `src-tauri/src/commands/containers.rs`
- Create: `src/components/DockerHistory.tsx` and test
- Test: `crates/sentinel-store/tests/store.rs`

**Interfaces:**
- Produces: `Store::record_docker_snapshot(&self, s: &DockerSnapshot) -> Result<()>`, `Store::docker_history(&self, since_ms: i64) -> Result<Vec<DockerSnapshot>>`, `fn docker_snapshots_to_thin(...)` reusing `Retention`.

- [ ] **Step 1: Write failing tests** `v9_migrates_from_v8`, `snapshots_are_thinned`, `only_top_five_image_names_kept`, UI `chart_shows_gap_between_disk_and_used`.
- [ ] **Step 2: Implement; record a snapshot on each Containers load (rate-limited to one per hour); run all checks; commit** `feat(containers): history of what Docker uses`.

### Task 5: Docs and review

- [ ] **Step 1: Update** `README.md`, `ARCHITECTURE.md`, `THREAT_MODEL.md` (commands shown, not run), `ROADMAP.md`, `CHANGELOG.md`.
- [ ] **Step 2: Real-machine run** (ask first): follow the guide on a safe item, re-measure, record in `docs/RELEASING.md`; run `/code-review high`; commit `docs: phase 5`.
