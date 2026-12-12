use serde::Serialize;
use ts_rs::TS;

use crate::CauseKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RebuildKind {
    /// Compiled or generated again from the project's own files.
    Rebuild,
    /// Fetched again from a package or image source.
    Redownload,
    /// Built again by a tool that scans files.
    Reindex,
    /// There is nothing to get back; the data is not regenerated.
    Nothing,
    /// Sentinel does not know whether it can be recreated.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RebuildCost {
    pub kind: RebuildKind,
    /// One plain sentence. Describes the work, never a duration.
    pub text: String,
}

fn cost(kind: RebuildKind, text: &str) -> RebuildCost {
    RebuildCost {
        kind,
        text: text.to_owned(),
    }
}

/// What it takes to get a cause's data back, in words. No time estimates: they would be guesses.
pub fn rebuild_cost(kind: &CauseKind) -> RebuildCost {
    match kind {
        CauseKind::ProjectArtifact { ecosystem, .. } => match ecosystem.as_str() {
            "rust" => cost(
                RebuildKind::Rebuild,
                "The next cargo build compiles it again.",
            ),
            "node" => cost(
                RebuildKind::Redownload,
                "npm, Yarn or pnpm install fetches the packages again.",
            ),
            "python" => cost(
                RebuildKind::Redownload,
                "Recreating the environment installs the packages again.",
            ),
            "dotNet" | "java" | "go" => {
                cost(RebuildKind::Rebuild, "The next build produces it again.")
            }
            _ => cost(
                RebuildKind::Rebuild,
                "The project's own tool produces it again.",
            ),
        },
        CauseKind::PackageCache { .. } => cost(
            RebuildKind::Redownload,
            "Packages are downloaded again the next time they are needed.",
        ),
        CauseKind::Runtime { .. } => cost(
            RebuildKind::Redownload,
            "The runtime has to be installed again if a project needs it.",
        ),
        CauseKind::ContainerDisk { .. } => cost(
            RebuildKind::Redownload,
            "Images are pulled again; volumes hold data that may not come back.",
        ),
        CauseKind::Other { .. } => cost(
            RebuildKind::Unknown,
            "Sentinel does not know whether this can be recreated.",
        ),
    }
}
