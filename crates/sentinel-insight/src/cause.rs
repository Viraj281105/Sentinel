use serde::Serialize;
use ts_rs::TS;

use crate::rebuild::{RebuildCost, rebuild_cost};
use crate::regrowth::{CleanupMark, Point, Regrowth, regrowth};

/// A folder whose size changed between two analyses.
#[derive(Debug, Clone)]
pub struct ContributorInput {
    pub path: String,
    /// Positive for growth, negative for shrinkage.
    pub change_bytes: i64,
    pub now_bytes: u64,
    /// Its size in each complete analysis, oldest first (may be empty).
    pub series: Vec<Point>,
    /// Cleanups recorded for this path, to keep their drops out of the rate.
    pub cleanups: Vec<CleanupMark>,
}

#[derive(Debug, Clone)]
pub struct ArtifactInput {
    pub path: String,
}

/// A project found by a saved search, with the folders it can regenerate.
#[derive(Debug, Clone)]
pub struct ProjectInput {
    pub name: String,
    pub path: String,
    /// The project's main ecosystem as its lower-case name (`rust`, `node`, ...), if any.
    pub ecosystem: String,
    pub artifacts: Vec<ArtifactInput>,
}

/// A place Sentinel recognises outside any project: a package cache, a runtime, a container disk.
#[derive(Debug, Clone)]
pub struct KnownPlace {
    pub kind: CauseKind,
    pub label: String,
    pub path: String,
    /// The cleanup type that handles it, when there is one.
    pub provider_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "type")]
#[ts(export)]
pub enum CauseKind {
    ProjectArtifact {
        project: String,
        ecosystem: String,
    },
    PackageCache {
        tool: String,
    },
    Runtime {
        name: String,
    },
    ContainerDisk {
        engine: String,
    },
    /// Anything else. `category` is the classifier's name when there is one; never a guess.
    Other {
        category: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Direction {
    Grew,
    Shrank,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CleanupHint {
    pub provider_id: Option<String>,
    pub project: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Cause {
    pub kind: CauseKind,
    pub label: String,
    pub path: String,
    pub direction: Direction,
    /// Size of the change, always positive; `direction` says which way.
    #[ts(type = "number")]
    pub bytes: u64,
    /// Share of the total growth. `None` for a shrink.
    pub share_of_growth: Option<f32>,
    pub regrowth: Option<Regrowth>,
    pub rebuild: RebuildCost,
    pub cleanup: Option<CleanupHint>,
}

/// Lower-case, forward-slash, no trailing slash, for prefix comparison. Windows paths are
/// case-insensitive, so folding is correct here.
fn norm(p: &str) -> String {
    p.trim_start_matches(r"\\?\")
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

/// `path` is `root` or inside it, compared by whole components.
fn within(path: &str, root: &str) -> bool {
    let (p, r) = (norm(path), norm(root));
    !r.is_empty() && (p == r || p.starts_with(&format!("{r}\\")))
}

fn last_name(path: &str) -> String {
    path.trim_end_matches(['\\', '/'])
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(path)
        .to_owned()
}

/// Explain each changed folder.
///
/// Matching is by whole path components against a project's own artifact folders first, then
/// against known places; a folder that is neither is `Other`. `total_growth_bytes` is the sum of
/// growth the shares are measured against; shares of the listed causes add up to at most one and
/// the rest stays unstated rather than being assigned to someone.
pub fn explain(
    contributors: &[ContributorInput],
    projects: &[ProjectInput],
    known: &[KnownPlace],
    total_growth_bytes: u64,
) -> Vec<Cause> {
    let mut out: Vec<Cause> = contributors
        .iter()
        .filter(|c| c.change_bytes != 0)
        .map(|c| one(c, projects, known, total_growth_bytes))
        .collect();
    out.sort_by(|a, b| {
        (b.direction == Direction::Grew)
            .cmp(&(a.direction == Direction::Grew))
            .then(b.bytes.cmp(&a.bytes))
    });
    out
}

fn one(c: &ContributorInput, projects: &[ProjectInput], known: &[KnownPlace], total: u64) -> Cause {
    let direction = if c.change_bytes > 0 {
        Direction::Grew
    } else {
        Direction::Shrank
    };
    let bytes = c.change_bytes.unsigned_abs();
    let share = (direction == Direction::Grew && total > 0)
        .then(|| (bytes as f64 / total as f64).min(1.0) as f32);

    let in_project = projects
        .iter()
        .find(|p| p.artifacts.iter().any(|a| within(&c.path, &a.path)));
    let (kind, label, cleanup) = if let Some(p) = in_project {
        let provider = if p.ecosystem == "rust" && norm(&c.path).contains("\\incremental") {
            "cargo-incremental"
        } else {
            "project-artifacts"
        };
        (
            CauseKind::ProjectArtifact {
                project: p.name.clone(),
                ecosystem: p.ecosystem.clone(),
            },
            format!("{} in project {}", last_name(&c.path), p.name),
            Some(CleanupHint {
                provider_id: Some(provider.to_owned()),
                project: Some(p.path.clone()),
            }),
        )
    } else if let Some(k) = known.iter().find(|k| within(&c.path, &k.path)) {
        (
            k.kind.clone(),
            k.label.clone(),
            k.provider_id.as_ref().map(|id| CleanupHint {
                provider_id: Some(id.clone()),
                project: None,
            }),
        )
    } else {
        (
            CauseKind::Other { category: None },
            last_name(&c.path),
            None,
        )
    };

    let regrowth = (direction == Direction::Grew)
        .then(|| regrowth(&c.series, &c.cleanups))
        .flatten();
    Cause {
        rebuild: rebuild_cost(&kind),
        kind,
        label,
        path: c.path.clone(),
        direction,
        bytes,
        share_of_growth: share,
        regrowth,
        cleanup,
    }
}
