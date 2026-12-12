//! A guide for getting disk space back from Docker and WSL.
//!
//! Pruning inside Docker or a distribution frees space *inside* its virtual disk, but the
//! `.vhdx` file on the drive does not shrink by itself. Getting it back takes an ordered series
//! of commands, some of which stop every running distribution. Sentinel builds the list and runs
//! none of it: each step carries the exact command, why it is there, whether it needs
//! administrator rights, and what could go wrong. Commands are fixed text plus inspected names
//! and paths, each quoted for PowerShell.
//!
//! The steps follow Microsoft's and Docker's documentation. They have not yet been run end to
//! end on a test distribution by this project (docs/spikes/PHASE5_VHDX_RECLAIM.md), and the
//! guide says so.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::docker::{DockerOverview, DockerState};
use crate::prune::PruneRisk;
use crate::wsl::{WslDisk, WslInventory};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Step {
    pub title: String,
    /// For a person to run in PowerShell. Empty when the step is something to do, not type.
    pub command: String,
    pub needs_admin: bool,
    /// Running this stops every running distribution, and Docker Desktop with them.
    pub stops_running_distros: bool,
    pub why: String,
    pub risk: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DiskToWatch {
    pub path: String,
    #[ts(type = "number")]
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReclaimGuide {
    pub steps: Vec<Step>,
    /// What the disk files could shrink by after the steps, when Docker's own figures allow it.
    #[ts(type = "number | null")]
    pub expected_gain_bytes: Option<u64>,
    pub warnings: Vec<String>,
    /// Why there are no steps, when there are none.
    pub reason: Option<String>,
    /// The virtual disk files whose size the "I ran it" check reads again.
    pub disks: Vec<DiskToWatch>,
}

/// Single-quote text for PowerShell: a single quote is doubled, nothing else is special.
pub fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

const UNTESTED: &str = "These steps follow Microsoft's and Docker's documentation. Sentinel has not run them end to end on a test distribution yet, so back up anything you cannot recreate first.";

fn docker_disks(wsl: &WslInventory) -> Vec<(&str, &WslDisk)> {
    wsl.distros
        .iter()
        .filter(|d| d.docker_desktop)
        .flat_map(|d| d.disks.iter().map(move |disk| (d.name.as_str(), disk)))
        .collect()
}

/// What compaction could return from Docker Desktop's disks after the prune steps, or `None`
/// when any figure it needs is missing. Slack already in the file plus what pruning frees.
fn expected_gain(docker: &DockerOverview, wsl: &WslInventory) -> Option<u64> {
    if docker.state != DockerState::Running {
        return None;
    }
    let disk_bytes: u64 = docker_disks(wsl).iter().map(|(_, d)| d.bytes).sum();
    if disk_bytes == 0 {
        return None;
    }
    let mut used: u64 = 0;
    let mut reclaimable: u64 = 0;
    for row in &docker.usage {
        used = used.checked_add(row.size_bytes?)?;
        // Volumes are never part of the guide's prune steps.
        if row.kind != "Local Volumes" {
            reclaimable = reclaimable.checked_add(row.reclaimable_bytes?)?;
        }
    }
    let after = used.saturating_sub(reclaimable);
    Some(disk_bytes.saturating_sub(after))
}

/// Build the guide from what was inspected. Never fails: with nothing to reclaim it says why.
pub fn guide(docker: &DockerOverview, wsl: &WslInventory) -> ReclaimGuide {
    let disks: Vec<DiskToWatch> = wsl
        .distros
        .iter()
        .flat_map(|d| d.disks.iter())
        .map(|d| DiskToWatch {
            path: d.path.clone(),
            bytes: d.bytes,
        })
        .collect();
    if disks.is_empty() {
        let reason = if docker.state == DockerState::NotInstalled {
            "Neither Docker nor any WSL distribution with a virtual disk was found, so there is nothing to shrink."
        } else {
            "No WSL virtual disk was found. Docker on this machine does not keep its data in one, so pruning frees space directly."
        };
        return ReclaimGuide {
            steps: vec![],
            expected_gain_bytes: None,
            warnings: vec![],
            reason: Some(reason.to_owned()),
            disks,
        };
    }

    let mut warnings = vec![UNTESTED.to_owned()];
    let mut steps = Vec::new();

    // 1. Remove what Docker no longer needs. Volumes are never given as a command here.
    if docker.state == DockerState::Running
        && let Some(preview) = &docker.prune_preview
    {
        for c in preview
            .categories
            .iter()
            .filter(|c| c.risk != PruneRisk::High && !c.items.is_empty())
        {
            steps.push(Step {
                title: c.title.clone(),
                command: c.command.clone(),
                needs_admin: false,
                stops_running_distros: false,
                why: "Frees space inside Docker's disk. The disk file itself stays the same size until the steps below.".to_owned(),
                risk: c.caution.clone(),
            });
        }
    }
    if !docker.volumes.is_empty() {
        warnings.push(
            "Docker volumes can hold databases and other data that exists nowhere else. Sentinel gives no command that removes volumes; review them yourself before pruning any."
                .to_owned(),
        );
    }
    if docker.state == DockerState::NotRunning {
        warnings.push("Docker is installed but not running, so Sentinel cannot see what is inside its disk or estimate the gain. Start Docker Desktop, then look again.".to_owned());
    }

    // 2. Stop everything that has a disk open.
    steps.push(Step {
        title: "Stop WSL".to_owned(),
        command: "wsl --shutdown".to_owned(),
        needs_admin: false,
        stops_running_distros: true,
        why: "A disk file cannot shrink while a distribution has it open.".to_owned(),
        risk: "Stops every running distribution and Docker Desktop's engine. Save your work in them first. Unsaved work in a running distribution is lost.".to_owned(),
    });

    // 3. Shrink each disk. A distribution of the person's own can use sparse mode; Docker
    // Desktop's disks are compacted from Windows.
    for d in &wsl.distros {
        if !d.docker_desktop && !d.disks.is_empty() {
            steps.push(Step {
                title: format!("Let {} give space back by itself", d.name),
                command: format!("wsl --manage {} --set-sparse true", ps_quote(&d.name)),
                needs_admin: false,
                stops_running_distros: true,
                why: "Sparse mode lets the disk file shrink as files are deleted inside. Needs WSL 2.0 or newer: check with wsl --version.".to_owned(),
                risk: "Changes how the disk file is stored. Microsoft marks sparse disks as experimental in some versions, so keep a backup (wsl --export) of anything you cannot recreate.".to_owned(),
            });
        }
    }
    for (_, disk) in docker_disks(wsl) {
        steps.push(Step {
            title: "Shrink a Docker Desktop disk".to_owned(),
            command: format!("Optimize-VHD -Path {} -Mode Full", ps_quote(&disk.path)),
            needs_admin: true,
            stops_running_distros: true,
            why: "Compacting returns the empty space inside the file to your drive. Run it in an administrator PowerShell. It needs the Hyper-V PowerShell module, which Windows Home does not include; in that case use diskpart (select vdisk file=..., attach vdisk readonly, compact vdisk, detach vdisk).".to_owned(),
            risk: "Edits the disk file directly. If it is interrupted the file can be damaged: quit Docker Desktop first and keep a copy of anything you cannot recreate.".to_owned(),
        });
    }

    // 4. Start again.
    steps.push(Step {
        title: "Start again".to_owned(),
        command: String::new(),
        needs_admin: false,
        stops_running_distros: false,
        why: "Open Docker Desktop or your distribution as usual, then use \"I ran it\" so Sentinel can measure what you really got back.".to_owned(),
        risk: "None.".to_owned(),
    });

    ReclaimGuide {
        steps,
        expected_gain_bytes: expected_gain(docker, wsl),
        warnings,
        reason: None,
        disks,
    }
}

/// How much smaller the disk files are now, plainly. Zero when nothing shrank; never negative.
pub fn gained_bytes(before: u64, after: u64) -> u64 {
    before.saturating_sub(after)
}
