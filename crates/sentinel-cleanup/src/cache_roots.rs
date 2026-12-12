//! Package caches that live somewhere other than their default folder.
//!
//! An environment variable can move a cache (`npm_config_cache`, `PIP_CACHE_DIR`,
//! `YARN_CACHE_FOLDER`). Any process can set those, so a variable only ever *suggests* a
//! location (as `%TEMP%` is ignored by the temp provider). A suggestion does nothing until the
//! person approves that exact path, and an approved path is validated again every time it is
//! used. `.npmrc` is never read: it can hold credentials.

use std::path::{Path, PathBuf};

use sentinel_safety::{CanonicalPath, Policy};

use crate::providers::{CacheKind, PackageCache};
use crate::{CleanupProvider, ProviderInfo};

/// A location a variable proposes for a cache. Nothing is cleaned until it is approved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Suggestion {
    pub kind: CacheKind,
    pub path: PathBuf,
    /// Where it came from, for example `environment variable npm_config_cache`.
    pub source: String,
}

/// The variables that can relocate each cache, in the order they are checked.
const VARIABLES: &[(&str, CacheKind)] = &[
    ("npm_config_cache", CacheKind::Npm),
    ("NPM_CONFIG_CACHE", CacheKind::Npm),
    ("YARN_CACHE_FOLDER", CacheKind::Yarn),
    ("PIP_CACHE_DIR", CacheKind::Pip),
];

/// Suggestions from variables, as read by `lookup`. Relative or empty values are ignored,
/// and the same path is suggested once.
pub fn suggestions_from(lookup: &dyn Fn(&str) -> Option<String>) -> Vec<Suggestion> {
    let mut out: Vec<Suggestion> = Vec::new();
    for (var, kind) in VARIABLES {
        let Some(value) = lookup(var) else { continue };
        let value = value.trim().trim_matches('"').to_owned();
        let path = PathBuf::from(&value);
        if value.is_empty() || !path.is_absolute() {
            continue;
        }
        let dup = out
            .iter()
            .any(|s| s.kind == *kind && s.path.to_string_lossy().eq_ignore_ascii_case(&value));
        if !dup {
            out.push(Suggestion {
                kind: *kind,
                path,
                source: format!("environment variable {var}"),
            });
        }
    }
    out
}

/// Why a location cannot be used.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum RootRefusal {
    #[error("the folder does not exist or cannot be read: {0}")]
    Unreadable(String),
    #[error("it is a drive or a top-level folder, not a cache folder")]
    TooBroad,
    #[error("it is, contains or sits inside a protected location: {0}")]
    Protected(String),
    #[error("it is a link, so what it points to cannot be checked")]
    IsLink,
    #[error("it holds none of the folders {0} creates, so it does not look like that cache")]
    WrongLayout(&'static str),
}

fn expected(kind: CacheKind) -> &'static str {
    match kind {
        CacheKind::Npm => "_cacache, _npx, _logs or _prebuilds",
        CacheKind::Pip => "http, http-v2 or wheels",
        CacheKind::Yarn | CacheKind::Pnpm => "v1, v2 and so on",
    }
}

/// Check a proposed or approved cache folder and return its canonical path.
///
/// It must exist, be a real folder (not a link), be at least two levels deep, not be or
/// contain a protected location, and already hold at least one of the folders that tool
/// creates. The last check means a variable pointed at an ordinary folder is refused.
pub fn validate_root(
    kind: CacheKind,
    path: &Path,
    policy: &Policy,
) -> Result<PathBuf, RootRefusal> {
    let md = std::fs::symlink_metadata(path).map_err(|e| RootRefusal::Unreadable(e.to_string()))?;
    if md.file_type().is_symlink() || reparse(&md) {
        return Err(RootRefusal::IsLink);
    }
    let canon = CanonicalPath::resolve(path).map_err(|e| RootRefusal::Unreadable(e.to_string()))?;
    let canon = canon.as_path().to_path_buf();
    // `D:\` has a prefix and a root; `D:\cache` is the shallowest acceptable folder.
    if canon.components().count() < 3 {
        return Err(RootRefusal::TooBroad);
    }
    policy
        .check_protected(&canon)
        .map_err(|e| RootRefusal::Protected(e.to_string()))?;
    policy
        .allowed_root(&canon)
        .map_err(|e| RootRefusal::Protected(e.to_string()))?;
    let probe = PackageCache::with_root(kind, canon.clone());
    let has_known_child = std::fs::read_dir(&canon)
        .map_err(|e| RootRefusal::Unreadable(e.to_string()))?
        .flatten()
        .any(|e| probe.is_candidate(&canon, &e.file_name().to_string_lossy()));
    if !has_known_child {
        return Err(RootRefusal::WrongLayout(expected(kind)));
    }
    Ok(canon)
}

fn reparse(md: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    md.file_attributes() & 0x400 != 0
}

/// The result of building cleanup types from approved folders: those that still validate, and
/// those that no longer do, with the reason.
pub type Approved = (Vec<Box<dyn CleanupProvider>>, Vec<(PathBuf, RootRefusal)>);

/// Cleanup types for approved cache folders, each validated again now. A folder that no
/// longer validates is returned in the second list so the caller can drop its approval.
pub fn approved_providers(approved: &[(CacheKind, PathBuf)], policy: &Policy) -> Approved {
    let mut providers: Vec<Box<dyn CleanupProvider>> = Vec::new();
    let mut dropped = Vec::new();
    for (kind, path) in approved {
        match validate_root(*kind, path, policy) {
            Ok(root) => providers.push(Box::new(PackageCache::relocated(*kind, root))),
            Err(why) => dropped.push((path.clone(), why)),
        }
    }
    (providers, dropped)
}

/// Provider info of a relocated cache, for listing without building it.
pub fn describe(p: &dyn CleanupProvider) -> ProviderInfo {
    p.info()
}
