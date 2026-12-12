//! Docker and WSL inspection. Read-only; Docker is asked through its CLI with fixed
//! arguments and is never started.

use sentinel_containers::{DockerOverview, WslInventory, inspect_docker, inspect_wsl};

use super::error::CommandError;

#[tauri::command]
pub(crate) async fn docker_overview(
    state: tauri::State<'_, crate::AppState>,
) -> Result<DockerOverview, CommandError> {
    let overview = tauri::async_runtime::spawn_blocking(inspect_docker)
        .await
        .map_err(|e| CommandError::internal("inspecting Docker", e))?;
    // A running engine is worth a history point, at most one an hour. Best effort: a failure
    // here never hides what Docker reported.
    if overview.state == sentinel_containers::DockerState::Running {
        let now = crate::db::now_ms();
        let last = state.db.lock().latest_docker_snapshot_ms().ok().flatten();
        if due_for_snapshot(last, now) {
            let wsl = tauri::async_runtime::spawn_blocking(inspect_wsl).await.ok();
            let vhdx = wsl.map_or(0, |w| docker_disk_bytes(&w));
            if let Err(err) = state
                .db
                .lock()
                .record_docker_snapshot(&snapshot_from(&overview, vhdx, now))
            {
                tracing::warn!(error = %err, "could not save the Docker history point");
            }
        }
    }
    Ok(overview)
}

/// What Docker used over time: the pieces it reported and the size of its disk file.
#[derive(Debug, Clone, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DockerPoint {
    #[ts(type = "number")]
    pub at_ms: i64,
    #[ts(type = "number | null")]
    pub images_bytes: Option<u64>,
    #[ts(type = "number | null")]
    pub containers_bytes: Option<u64>,
    #[ts(type = "number | null")]
    pub volumes_bytes: Option<u64>,
    #[ts(type = "number | null")]
    pub build_cache_bytes: Option<u64>,
    /// Size of the disk file on the drive.
    #[ts(type = "number")]
    pub disk_bytes: u64,
    /// The largest images at the time, name and size.
    pub top_images: Vec<TopImage>,
}

#[derive(Debug, Clone, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TopImage {
    pub name: String,
    #[ts(type = "number")]
    pub bytes: u64,
}

/// Docker's use over the last `days` days (at most a year), oldest first.
#[tauri::command]
pub(crate) fn docker_history(
    state: tauri::State<'_, crate::AppState>,
    days: u32,
) -> Result<Vec<DockerPoint>, CommandError> {
    let since = crate::db::now_ms() - i64::from(days.clamp(1, 365)) * 86_400_000;
    Ok(state
        .db
        .lock()
        .docker_history(since)?
        .into_iter()
        .map(|s| DockerPoint {
            at_ms: s.at_ms,
            images_bytes: s.images_bytes,
            containers_bytes: s.containers_bytes,
            volumes_bytes: s.volumes_bytes,
            build_cache_bytes: s.build_cache_bytes,
            disk_bytes: s.vhdx_bytes,
            top_images: s
                .top_images
                .into_iter()
                .map(|(name, bytes)| TopImage { name, bytes })
                .collect(),
        })
        .collect())
}

const SNAPSHOT_EVERY_MS: i64 = 3_600_000;

/// One history point per hour at most; a clock that moved back does not block for ever.
pub(crate) fn due_for_snapshot(last_ms: Option<i64>, now_ms: i64) -> bool {
    last_ms.is_none_or(|l| l > now_ms || now_ms - l >= SNAPSHOT_EVERY_MS)
}

fn docker_disk_bytes(w: &WslInventory) -> u64 {
    w.distros
        .iter()
        .filter(|d| d.docker_desktop)
        .map(|d| d.disk_bytes)
        .sum()
}

pub(crate) fn snapshot_from(
    o: &DockerOverview,
    vhdx_bytes: u64,
    at_ms: i64,
) -> sentinel_store::DockerSnapshot {
    let size = |kind: &str| {
        o.usage
            .iter()
            .find(|r| r.kind == kind)
            .and_then(|r| r.size_bytes)
    };
    sentinel_store::DockerSnapshot {
        at_ms,
        images_bytes: size("Images"),
        containers_bytes: size("Containers"),
        volumes_bytes: size("Local Volumes"),
        build_cache_bytes: size("Build Cache"),
        vhdx_bytes,
        top_images: o
            .images
            .iter()
            .filter_map(|i| Some((format!("{}:{}", i.repository, i.tag), i.size_bytes?)))
            .collect(),
    }
}

#[tauri::command]
pub(crate) async fn wsl_distros() -> Result<WslInventory, CommandError> {
    tauri::async_runtime::spawn_blocking(inspect_wsl)
        .await
        .map_err(|e| CommandError::internal("reading WSL distributions", e))
}

/// Ordered steps for getting disk space back from Docker and WSL, built from what is installed.
/// Sentinel runs none of them.
#[tauri::command]
pub(crate) async fn reclaim_guide() -> Result<sentinel_containers::ReclaimGuide, CommandError> {
    tauri::async_runtime::spawn_blocking(|| {
        let docker = inspect_docker();
        let wsl = inspect_wsl();
        sentinel_containers::guide(&docker, &wsl)
    })
    .await
    .map_err(|e| CommandError::internal("building the reclaim guide", e))
}

/// What "I ran it" reports: the disk files' size now against before, and the steps the person
/// says they ran.
#[derive(Debug, Clone, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RemeasureResult {
    #[ts(type = "number")]
    pub before_bytes: u64,
    #[ts(type = "number")]
    pub after_bytes: u64,
    /// Zero when nothing shrank.
    #[ts(type = "number")]
    pub gained_bytes: u64,
}

/// Read the virtual disk files again and record, in the activity log, what the person says they
/// ran and what the files measure now. Changes nothing on the machine.
#[tauri::command]
pub(crate) async fn reclaim_remeasure(
    state: tauri::State<'_, crate::AppState>,
    before_bytes: u64,
    steps_ran: Vec<String>,
) -> Result<RemeasureResult, CommandError> {
    // Bounded: the log keeps what the person typed only up to a sane length.
    let steps: Vec<String> = steps_ran
        .into_iter()
        .take(20)
        .map(|s| s.chars().take(200).collect())
        .collect();
    let inv = tauri::async_runtime::spawn_blocking(inspect_wsl)
        .await
        .map_err(|e| CommandError::internal("reading WSL distributions", e))?;
    let result = remeasure(before_bytes, inv.total_disk_bytes);
    let rec = guided_record(
        &result,
        &steps,
        crate::audit::new_operation_id(),
        crate::db::now_ms(),
        crate::audit::current_user(),
    );
    if let Err(err) = crate::audit::record(&state.db, &rec) {
        tracing::warn!(error = %err, "could not write the guided reclaim record");
    }
    Ok(result)
}

pub(crate) fn remeasure(before_bytes: u64, after_bytes: u64) -> RemeasureResult {
    RemeasureResult {
        before_bytes,
        after_bytes,
        gained_bytes: sentinel_containers::gained_bytes(before_bytes, after_bytes),
    }
}

pub(crate) fn guided_record(
    r: &RemeasureResult,
    steps_ran: &[String],
    operation_id: String,
    at_ms: i64,
    user: String,
) -> sentinel_store::NewAuditRecord {
    sentinel_store::NewAuditRecord {
        at_ms,
        operation_id,
        kind: sentinel_store::AuditKind::GuidedReclaim,
        provider: None,
        user,
        items: steps_ran.len() as u64,
        bytes: r.gained_bytes,
        policy:
            "Sentinel ran nothing: the person ran the guide's steps and asked for a measurement."
                .to_owned(),
        approval: sentinel_store::Approval::NotRequired,
        outcome: sentinel_store::Outcome::Succeeded,
        errors: vec![],
        details: serde_json::json!({
            "beforeBytes": r.before_bytes,
            "afterBytes": r.after_bytes,
            "stepsRan": steps_ran,
        }),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn a_history_point_is_due_once_an_hour_and_survives_a_clock_that_went_back() {
        assert!(due_for_snapshot(None, 10));
        assert!(!due_for_snapshot(Some(1_000), 1_000 + 59 * 60_000));
        assert!(due_for_snapshot(Some(1_000), 1_000 + 60 * 60_000));
        assert!(
            due_for_snapshot(Some(9_000_000), 1_000),
            "last point is in the future"
        );
    }

    #[test]
    fn remeasure_reports_zero_plainly_and_never_negative() {
        assert_eq!(remeasure(10, 10).gained_bytes, 0);
        assert_eq!(remeasure(10, 12).gained_bytes, 0);
        assert_eq!(remeasure(10, 4).gained_bytes, 6);
    }

    #[test]
    fn remeasure_writes_audit_record_with_before_and_after() {
        let db = crate::db::Db::in_memory();
        let r = remeasure(100, 40);
        let rec = guided_record(
            &r,
            &["wsl --shutdown".to_owned()],
            "op-1".to_owned(),
            5,
            "u".to_owned(),
        );
        crate::audit::record(&db, &rec).unwrap();
        let got = db.lock().audit_records(10, None).unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].kind, sentinel_store::AuditKind::GuidedReclaim);
        assert_eq!(got[0].bytes, 60);
        assert_eq!(got[0].details["beforeBytes"], 100);
        assert_eq!(got[0].details["afterBytes"], 40);
        assert_eq!(got[0].details["stepsRan"][0], "wsl --shutdown");
    }
}
