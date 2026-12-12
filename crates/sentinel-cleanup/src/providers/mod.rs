//! Built-in cleanup providers.

mod cargo_incremental;
mod package_cache;
mod project_artifacts;
mod tool_cache;
mod user_temp;

pub use cargo_incremental::{CargoIncremental, cargo_busy};
pub use package_cache::{CacheKind, PackageCache};
pub use project_artifacts::{INACTIVE_DAYS, ProjectArtifacts};
pub use tool_cache::{ChildRule, RootSpec, SPECS as TOOL_SPECS, ToolCache, ToolSpec};
pub use user_temp::UserTemp;

use crate::CleanupProvider;

/// All built-in providers for this machine.
pub fn builtin() -> Vec<Box<dyn CleanupProvider>> {
    let mut all: Vec<Box<dyn CleanupProvider>> = vec![
        Box::new(UserTemp::for_system()),
        Box::new(PackageCache::for_system(CacheKind::Npm)),
        Box::new(PackageCache::for_system(CacheKind::Yarn)),
        Box::new(PackageCache::for_system(CacheKind::Pip)),
        Box::new(PackageCache::for_system(CacheKind::Pnpm)),
    ];
    // Shown for their size only until each row is measured on a real machine.
    all.extend(
        ToolCache::all_for_system()
            .into_iter()
            .map(|t| Box::new(t) as Box<dyn CleanupProvider>),
    );
    all
}
