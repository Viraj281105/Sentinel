//! The reclaim guide: ordered, quoted, honest about what it does not know.

#![allow(clippy::unwrap_used)]

use sentinel_containers::{
    DockerOverview, DockerState, DockerVolume, PruneCategory, PruneItem, PrunePreview, PruneRisk,
    UsageRow, WslDisk, WslDistro, WslInventory, gained_bytes, guide, ps_quote,
};

const GB: u64 = 1024 * 1024 * 1024;

fn distro(name: &str, docker_desktop: bool, path: &str, bytes: u64) -> WslDistro {
    WslDistro {
        name: name.into(),
        version: Some(2),
        is_default: false,
        docker_desktop,
        base_path: None,
        disks: vec![WslDisk {
            path: path.into(),
            bytes,
            modified_ms: None,
        }],
        disk_bytes: bytes,
    }
}

fn wsl(distros: Vec<WslDistro>) -> WslInventory {
    let total = distros.iter().map(|d| d.disk_bytes).sum();
    WslInventory {
        distros,
        total_disk_bytes: total,
        warnings: vec![],
    }
}

fn docker(state: DockerState) -> DockerOverview {
    DockerOverview {
        state,
        cli_path: None,
        server_version: None,
        usage: vec![],
        containers: vec![],
        images: vec![],
        volumes: vec![],
        build_cache: vec![],
        warnings: vec![],
        prune_preview: None,
    }
}

fn row(kind: &str, size: Option<u64>, reclaimable: Option<u64>) -> UsageRow {
    UsageRow {
        kind: kind.into(),
        total: None,
        active: None,
        size_bytes: size,
        reclaimable_bytes: reclaimable,
    }
}

fn category(id: &str, risk: PruneRisk) -> PruneCategory {
    PruneCategory {
        id: id.into(),
        title: format!("Remove {id}"),
        command: format!("docker {id} prune"),
        risk,
        items: vec![PruneItem {
            label: "x".into(),
            detail: String::new(),
            bytes: Some(GB),
        }],
        item_bytes: Some(GB),
        docker_reclaimable_bytes: Some(GB),
        caution: "caution".into(),
    }
}

#[test]
fn commands_quote_distro_names() {
    assert_eq!(ps_quote("a b"), "'a b'");
    assert_eq!(ps_quote("it's"), "'it''s'");
    assert_eq!(ps_quote("x&y"), "'x&y'");
    let g = guide(
        &docker(DockerState::NotInstalled),
        &wsl(vec![distro(
            "it's a & b",
            false,
            r"D:\wsl\it's\ext4.vhdx",
            GB,
        )]),
    );
    let sparse = g
        .steps
        .iter()
        .find(|s| s.command.contains("--set-sparse"))
        .unwrap();
    assert_eq!(
        sparse.command,
        "wsl --manage 'it''s a & b' --set-sparse true"
    );
}

#[test]
fn disk_paths_are_quoted_in_the_compact_command() {
    let g = guide(
        &docker(DockerState::Running),
        &wsl(vec![distro(
            "docker-desktop",
            true,
            r"D:\my docker's\docker_data.vhdx",
            40 * GB,
        )]),
    );
    let c = g
        .steps
        .iter()
        .find(|s| s.command.starts_with("Optimize-VHD"))
        .unwrap();
    assert_eq!(
        c.command,
        r"Optimize-VHD -Path 'D:\my docker''s\docker_data.vhdx' -Mode Full"
    );
    assert!(c.needs_admin);
}

#[test]
fn guide_orders_prune_then_shutdown_then_compact_then_start() {
    let mut d = docker(DockerState::Running);
    d.prune_preview = Some(PrunePreview {
        categories: vec![category("builder", PruneRisk::Low)],
    });
    let g = guide(
        &d,
        &wsl(vec![distro(
            "docker-desktop",
            true,
            r"C:\d\docker_data.vhdx",
            40 * GB,
        )]),
    );
    let titles: Vec<&str> = g.steps.iter().map(|s| s.title.as_str()).collect();
    assert_eq!(
        titles,
        [
            "Remove builder",
            "Stop WSL",
            "Shrink a Docker Desktop disk",
            "Start again"
        ]
    );
}

#[test]
fn shutdown_step_flags_stops_running_distros() {
    let g = guide(
        &docker(DockerState::NotInstalled),
        &wsl(vec![distro("Ubuntu", false, r"C:\u\ext4.vhdx", GB)]),
    );
    let s = g
        .steps
        .iter()
        .find(|s| s.command == "wsl --shutdown")
        .unwrap();
    assert!(s.stops_running_distros && !s.needs_admin);
    assert!(s.risk.contains("Unsaved work"));
}

#[test]
fn guide_warns_about_volumes_and_never_gives_a_volume_command() {
    let mut d = docker(DockerState::Running);
    d.volumes = vec![DockerVolume {
        name: "pgdata".into(),
        driver: "local".into(),
        size_bytes: Some(GB),
        links: Some(0),
        compose_project: None,
    }];
    d.prune_preview = Some(PrunePreview {
        categories: vec![
            category("volume", PruneRisk::High),
            category("image", PruneRisk::Medium),
        ],
    });
    let g = guide(
        &d,
        &wsl(vec![distro(
            "docker-desktop",
            true,
            r"C:\d\docker_data.vhdx",
            40 * GB,
        )]),
    );
    assert!(
        g.warnings
            .iter()
            .any(|w| w.contains("volumes can hold databases"))
    );
    assert!(
        g.steps.iter().all(|s| !s.command.contains("volume")),
        "no step removes volumes"
    );
    assert!(g.steps.iter().any(|s| s.command == "docker image prune"));
}

#[test]
fn the_guide_says_it_is_untested_end_to_end() {
    let g = guide(
        &docker(DockerState::NotInstalled),
        &wsl(vec![distro("U", false, r"C:\u\ext4.vhdx", GB)]),
    );
    assert!(
        g.warnings
            .iter()
            .any(|w| w.contains("not run them end to end"))
    );
}

#[test]
fn expected_gain_is_slack_plus_what_pruning_frees() {
    let mut d = docker(DockerState::Running);
    // 40 GB file, 25 GB used inside, 10 GB of it reclaimable (images and cache): 25 GB comes back.
    d.usage = vec![
        row("Images", Some(20 * GB), Some(8 * GB)),
        row("Build Cache", Some(4 * GB), Some(2 * GB)),
        row("Local Volumes", Some(GB), Some(GB)),
    ];
    let g = guide(
        &d,
        &wsl(vec![distro(
            "docker-desktop",
            true,
            r"C:\d\docker_data.vhdx",
            40 * GB,
        )]),
    );
    assert_eq!(g.expected_gain_bytes, Some(25 * GB));
}

#[test]
fn unknown_inside_size_gives_no_number() {
    let disk = || {
        wsl(vec![distro(
            "docker-desktop",
            true,
            r"C:\d\x.vhdx",
            40 * GB,
        )])
    };
    let mut d = docker(DockerState::Running);
    d.usage = vec![row("Images", None, Some(GB))];
    assert_eq!(guide(&d, &disk()).expected_gain_bytes, None);
    let mut d = docker(DockerState::Running);
    d.usage = vec![row("Images", Some(5 * GB), None)];
    assert_eq!(guide(&d, &disk()).expected_gain_bytes, None);
    // Docker stopped: nothing is known about its inside.
    assert_eq!(
        guide(&docker(DockerState::NotRunning), &disk()).expected_gain_bytes,
        None
    );
}

#[test]
fn no_docker_no_wsl_gives_empty_guide_with_reason() {
    let g = guide(&docker(DockerState::NotInstalled), &wsl(vec![]));
    assert!(g.steps.is_empty() && g.disks.is_empty());
    assert!(g.reason.unwrap().contains("nothing to shrink"));
}

#[test]
fn docker_without_a_virtual_disk_says_pruning_frees_space_directly() {
    let g = guide(&docker(DockerState::Running), &wsl(vec![]));
    assert!(g.steps.is_empty());
    assert!(g.reason.unwrap().contains("pruning frees space directly"));
}

#[test]
fn a_gain_is_never_negative_and_zero_is_zero() {
    assert_eq!(gained_bytes(10 * GB, 4 * GB), 6 * GB);
    assert_eq!(gained_bytes(10 * GB, 10 * GB), 0);
    assert_eq!(
        gained_bytes(10 * GB, 12 * GB),
        0,
        "a disk that grew gained nothing"
    );
}
