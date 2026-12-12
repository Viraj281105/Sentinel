//! Docker and WSL inspection. Read-only; Docker is asked through its CLI with fixed
//! arguments and is never started.

use sentinel_containers::{DockerOverview, WslInventory, inspect_docker, inspect_wsl};

use super::error::CommandError;

#[tauri::command]
pub(crate) async fn docker_overview() -> Result<DockerOverview, CommandError> {
    tauri::async_runtime::spawn_blocking(inspect_docker)
        .await
        .map_err(|e| CommandError::internal("inspecting Docker", e))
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
