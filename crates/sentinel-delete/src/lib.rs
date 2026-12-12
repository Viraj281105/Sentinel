//! Immediate removal of rebuildable output (ADR 0002).
//!
//! This is the only code that removes items outright, so it is deliberately small and kept
//! apart from `sentinel-cleanup` (which cannot modify the filesystem) and
//! `sentinel-quarantine` (which only moves).
//!
//! Guarantees, in order, for every item:
//! - the cleanup type must say its output is `rebuildable`; anything else is refused before
//!   the audit record is written and before anything is touched;
//! - a `Started` audit record is written first; if it cannot be written nothing happens;
//! - each approved path must be a direct child of one of the provider's roots and a name the
//!   provider accepts;
//! - the item is re-assessed exactly as a preview would (protected locations, Git, age,
//!   links, limits) and its identity is verified by opening it; anything that fails is skipped;
//! - removal never follows a link: `std::fs::remove_dir_all` removes a junction or symlink
//!   itself, not what it points to;
//! - the outcome record carries the bytes assessed for what was removed.

use std::fs;
use std::path::{Path, PathBuf};

use sentinel_cleanup::{CleanupProvider, Decision, ItemKind, PreviewLimits, assess};
use sentinel_quarantine::{AuditSink, Context};
use sentinel_safety::{CanonicalPath, Policy, is_within};
use sentinel_store::{Approval, AuditKind, NewAuditRecord, Outcome};
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, thiserror::Error)]
pub enum DeleteError {
    #[error("'{0}' is not something that can be deleted at once; use quarantine instead")]
    NotRebuildable(String),
    #[error("the audit log could not be written, so nothing was changed: {0}")]
    AuditUnavailable(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeletedItem {
    pub path: String,
    #[ts(type = "number")]
    pub bytes: u64,
    #[ts(type = "number")]
    pub files: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SkippedItem {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeleteReport {
    pub deleted: Vec<DeletedItem>,
    pub skipped: Vec<SkippedItem>,
    #[ts(type = "number")]
    pub bytes_deleted: u64,
}

/// Delete the approved items of a rebuildable cleanup type now.
pub fn delete_now(
    policy: &Policy,
    provider: &dyn CleanupProvider,
    approved: &[PathBuf],
    ctx: &Context<'_>,
    audit: &mut AuditSink<'_>,
) -> Result<DeleteReport, DeleteError> {
    let info = provider.info();
    if !info.rebuildable || !info.can_clean || info.plugin.is_some() {
        return Err(DeleteError::NotRebuildable(info.name));
    }
    audit(NewAuditRecord {
        at_ms: ctx.now_ms,
        operation_id: ctx.operation_id.to_owned(),
        kind: AuditKind::Delete,
        provider: Some(info.id.clone()),
        user: ctx.user.to_owned(),
        items: approved.len() as u64,
        bytes: 0,
        policy: format!(
            "Delete at once items approved from a preview of '{}', after a second \
             confirmation; each is re-checked (protected locations, {}-day age) immediately \
             before it is removed",
            info.name, info.min_age_days
        ),
        approval: Approval::UserApproved,
        outcome: Outcome::Started,
        errors: vec![],
        details: serde_json::json!({ "approved": approved }),
    })
    .map_err(DeleteError::AuditUnavailable)?;

    let roots: Vec<PathBuf> = provider
        .roots()
        .iter()
        .filter_map(|r| CanonicalPath::resolve(r).ok())
        .map(|c| c.as_path().to_path_buf())
        .collect();

    let mut report = DeleteReport::default();
    for path in approved {
        match delete_one(policy, provider, &info, &roots, path, ctx.now_ms) {
            Ok(item) => {
                report.bytes_deleted += item.bytes;
                report.deleted.push(item);
            }
            Err(reason) => report.skipped.push(SkippedItem {
                path: path.display().to_string(),
                reason,
            }),
        }
    }

    let outcome = match (report.deleted.len(), approved.len()) {
        (0, _) => Outcome::NoChanges,
        (d, a) if d == a => Outcome::Succeeded,
        _ => Outcome::PartiallySucceeded,
    };
    let record = NewAuditRecord {
        at_ms: ctx.now_ms,
        operation_id: ctx.operation_id.to_owned(),
        kind: AuditKind::Delete,
        provider: Some(info.id),
        user: ctx.user.to_owned(),
        items: report.deleted.len() as u64,
        bytes: report.bytes_deleted,
        policy: "Result of the delete operation started above".into(),
        approval: Approval::UserApproved,
        outcome,
        errors: report
            .skipped
            .iter()
            .map(|s| format!("{}: {}", s.path, s.reason))
            .collect(),
        details: serde_json::json!({ "deleted": report.deleted, "skipped": report.skipped }),
    };
    if let Err(err) = audit(record) {
        // The removals already happened; report loudly rather than hide them.
        tracing::error!(operation = ctx.operation_id, error = %err, "could not record delete outcome");
    }
    Ok(report)
}

fn delete_one(
    policy: &Policy,
    provider: &dyn CleanupProvider,
    info: &sentinel_cleanup::ProviderInfo,
    roots: &[PathBuf],
    path: &Path,
    now_ms: i64,
) -> Result<DeletedItem, String> {
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return Err("not a valid item path".into());
    };
    let root = roots
        .iter()
        .find(|r| is_within(parent, r) && is_within(r, parent))
        .ok_or("not inside this cleanup's folder")?;
    if !provider.is_candidate(root, &name.to_string_lossy()) {
        return Err("not something this cleanup type handles".into());
    }
    let allowed = policy.allowed_root(root).map_err(|e| e.to_string())?;
    let (item, target) = assess(
        policy,
        &allowed,
        &name.to_string_lossy(),
        info.min_age_days,
        now_ms,
        PreviewLimits::default(),
    );
    let Some(target) = target else {
        return Err(match item.decision {
            Decision::TooRecent { .. } => "it changed recently".to_owned(),
            Decision::Protected { reason } => format!("protected: {reason}"),
            Decision::Skipped { reason } => reason,
            Decision::Eligible => "no longer eligible".to_owned(),
        });
    };
    // Opening verifies the item is still the one that was assessed and is not held by
    // another program; the handle is released before removal.
    match target.open_verified(policy) {
        Ok(handle) => drop(handle),
        Err(e) => {
            let by = sentinel_quarantine::holders::holders(target.path());
            return Err(if by.is_empty() {
                format!("it is in use or changed: {e}")
            } else {
                format!("it is in use by {}", by.join(", "))
            });
        }
    }
    let removed = match item.kind {
        ItemKind::Folder => fs::remove_dir_all(target.path()),
        // A junction or link: only the link itself goes, never what it points to.
        ItemKind::Link => fs::remove_dir(target.path()).or_else(|_| fs::remove_file(target.path())),
        ItemKind::File => fs::remove_file(target.path()),
    };
    removed.map_err(|e| format!("removal stopped: {e}"))?;
    Ok(DeletedItem {
        path: target.path().display().to_string(),
        bytes: item.bytes,
        files: item.files,
    })
}
