//! Turns what Sentinel already knows (which folders grew, which projects exist, how big a
//! folder was in earlier analyses) into a short list of causes in developer terms.
//!
//! No file system, no clock, no Tauri: every input is passed in, so every claim here can be
//! tested. Two rules shape it. Unknown stays unknown: a folder that matches no known project
//! or place is `Other`, never guessed. And a rate is only stated with enough history behind it.

mod cause;
mod rebuild;
mod regrowth;

pub use cause::{
    ArtifactInput, Cause, CauseKind, CleanupHint, ContributorInput, Direction, KnownPlace,
    ProjectInput, explain,
};
pub use rebuild::{RebuildCost, RebuildKind, rebuild_cost};
pub use regrowth::{CleanupMark, Point, Regrowth, regrowth};

/// Most recent analyses used for a growth rate.
pub const REGROWTH_POINTS: usize = 6;
/// Fewest analyses a growth rate is shown for.
pub const MIN_REGROWTH_POINTS: usize = 3;
/// Shortest time those analyses must span.
pub const MIN_REGROWTH_SPAN_MS: i64 = 3 * 24 * 60 * 60 * 1000;
