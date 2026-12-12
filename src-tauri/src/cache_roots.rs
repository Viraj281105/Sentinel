//! Package caches found outside their default folder.
//!
//! Variables only *suggest* a location. A suggestion is cleaned only after the person approves
//! that exact folder, and an approved folder is validated again every time a cleanup type is
//! built, so a folder that changed, moved or became a link stops being offered.

use std::path::PathBuf;

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::cache_roots::{self, Suggestion, validate_root};
use sentinel_cleanup::providers::{CacheKind, PackageCache};
use sentinel_safety::Policy;
use sentinel_store::CacheRootRow;
use serde::Serialize;
use ts_rs::TS;
use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

use crate::commands::error::{CommandError, ErrorKind};
use crate::db::{Db, now_ms};

fn kind_name(k: CacheKind) -> &'static str {
    match k {
        CacheKind::Npm => "npm",
        CacheKind::Yarn => "yarn",
        CacheKind::Pip => "pip",
        CacheKind::Pnpm => "pnpm",
    }
}

fn kind_from(name: &str) -> Option<CacheKind> {
    match name {
        "npm" => Some(CacheKind::Npm),
        "yarn" => Some(CacheKind::Yarn),
        "pip" => Some(CacheKind::Pip),
        _ => None,
    }
}

/// A variable as the current user would see it: this process's environment first, then the
/// user's saved environment (which new programs inherit but a running one may not have).
fn lookup(name: &str) -> Option<String> {
    if let Ok(v) = std::env::var(name) {
        if !v.is_empty() {
            return Some(v);
        }
    }
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags("Environment", KEY_READ)
        .ok()?;
    key.get_value::<String, _>(name)
        .ok()
        .filter(|v| !v.is_empty())
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CacheRootView {
    /// `npm`, `yarn` or `pip`.
    pub kind: String,
    pub path: String,
    pub source: String,
    /// Already approved.
    pub approved: bool,
    /// Why it cannot be used now; `None` when it can be (suggestions) or is in use (approved).
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CacheRoots {
    /// Locations variables propose that are not yet approved.
    pub suggestions: Vec<CacheRootView>,
    /// Folders the person approved.
    pub approved: Vec<CacheRootView>,
}

fn default_root(kind: CacheKind) -> Option<PathBuf> {
    PackageCache::for_system(kind).roots().into_iter().next()
}

fn same(a: &std::path::Path, b: &std::path::Path) -> bool {
    a.to_string_lossy()
        .eq_ignore_ascii_case(&b.to_string_lossy())
}

fn current_suggestions(lookup: &dyn Fn(&str) -> Option<String>) -> Vec<Suggestion> {
    cache_roots::suggestions_from(lookup)
        .into_iter()
        // The default location is already covered by the built-in cleanup type.
        .filter(|s| default_root(s.kind).is_none_or(|d| !same(&d, &s.path)))
        .collect()
}

pub(crate) fn view(db: &Db, policy: &Policy) -> Result<CacheRoots, CommandError> {
    view_with(db, policy, &lookup)
}

pub(crate) fn view_with(
    db: &Db,
    policy: &Policy,
    lookup: &dyn Fn(&str) -> Option<String>,
) -> Result<CacheRoots, CommandError> {
    let rows = db.lock().approved_cache_roots()?;
    let approved: Vec<CacheRootView> = rows
        .iter()
        .filter_map(|r| {
            let kind = kind_from(&r.kind)?;
            let problem = validate_root(kind, std::path::Path::new(&r.path), policy)
                .err()
                .map(|e| e.to_string());
            Some(CacheRootView {
                kind: r.kind.clone(),
                path: r.path.clone(),
                source: r.source.clone(),
                approved: true,
                problem,
            })
        })
        .collect();
    let suggestions = current_suggestions(lookup)
        .into_iter()
        .filter(|s| {
            !rows
                .iter()
                .any(|r| same(std::path::Path::new(&r.path), &s.path))
        })
        .map(|s| CacheRootView {
            kind: kind_name(s.kind).to_owned(),
            problem: validate_root(s.kind, &s.path, policy)
                .err()
                .map(|e| e.to_string()),
            path: s.path.display().to_string(),
            source: s.source,
            approved: false,
        })
        .collect();
    Ok(CacheRoots {
        suggestions,
        approved,
    })
}

/// Approve exactly one currently suggested folder. Anything that is not on the current list of
/// suggestions is refused, so a caller cannot approve a path of its own choosing.
pub(crate) fn approve(db: &Db, policy: &Policy, path: &str) -> Result<(), CommandError> {
    approve_with(db, policy, path, &lookup)
}

pub(crate) fn approve_with(
    db: &Db,
    policy: &Policy,
    path: &str,
    lookup: &dyn Fn(&str) -> Option<String>,
) -> Result<(), CommandError> {
    let wanted = std::path::Path::new(path);
    let s = current_suggestions(lookup)
        .into_iter()
        .find(|s| same(&s.path, wanted))
        .ok_or_else(|| {
            CommandError::new(
                ErrorKind::Refused,
                "That folder is not one Sentinel found, so it cannot be approved.",
            )
        })?;
    let canon = validate_root(s.kind, &s.path, policy).map_err(|e| {
        CommandError::new(
            ErrorKind::Refused,
            format!("That folder cannot be used: {e}."),
        )
    })?;
    db.lock().approve_cache_root(&CacheRootRow {
        path: canon.display().to_string(),
        kind: kind_name(s.kind).to_owned(),
        source: s.source,
        approved_at_ms: now_ms(),
    })?;
    Ok(())
}

pub(crate) fn forget(db: &Db, path: &str) -> Result<(), CommandError> {
    db.lock().forget_cache_root(path)?;
    Ok(())
}

/// Cleanup types for the approved folders that still validate.
pub(crate) fn providers(db: &Db) -> Vec<Box<dyn CleanupProvider>> {
    let rows = match db.lock().approved_cache_roots() {
        Ok(r) => r,
        Err(err) => {
            tracing::warn!(error = %err, "approved cache folders could not be read");
            return Vec::new();
        }
    };
    let approved: Vec<(CacheKind, PathBuf)> = rows
        .iter()
        .filter_map(|r| Some((kind_from(&r.kind)?, PathBuf::from(&r.path))))
        .collect();
    let (providers, dropped) = cache_roots::approved_providers(&approved, &Policy::for_system());
    for (path, why) in dropped {
        tracing::warn!(path = %path.display(), %why, "an approved cache folder is no longer usable");
    }
    providers
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use sentinel_safety::ProtectedSet;
    use std::fs;

    fn env_of(path: &str) -> impl Fn(&str) -> Option<String> + '_ {
        move |k| (k == "npm_config_cache").then(|| path.to_owned())
    }

    fn cache() -> (tempfile::TempDir, String) {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("npm-cache");
        fs::create_dir_all(p.join("_cacache")).unwrap();
        let s = sentinel_safety::CanonicalPath::resolve(&p)
            .unwrap()
            .as_path()
            .display()
            .to_string();
        (d, s)
    }

    #[test]
    fn a_suggestion_is_not_used_until_approved() {
        let db = Db::in_memory();
        let policy = Policy::new(ProtectedSet::new());
        let (_d, path) = cache();
        let v = view_with(&db, &policy, &env_of(&path)).unwrap();
        assert_eq!(v.suggestions.len(), 1);
        assert!(v.suggestions[0].problem.is_none());
        assert!(v.approved.is_empty());
        assert!(providers(&db).is_empty(), "not approved, so not offered");
    }

    #[test]
    fn approving_moves_it_to_approved_and_a_second_approval_is_harmless() {
        let db = Db::in_memory();
        let policy = Policy::new(ProtectedSet::new());
        let (_d, path) = cache();
        approve_with(&db, &policy, &path, &env_of(&path)).unwrap();
        approve_with(&db, &policy, &path, &env_of(&path)).unwrap();
        let v = view_with(&db, &policy, &env_of(&path)).unwrap();
        assert!(v.suggestions.is_empty());
        assert_eq!(v.approved.len(), 1);
        assert!(v.approved[0].problem.is_none());
    }

    #[test]
    fn a_path_that_was_never_suggested_cannot_be_approved() {
        let db = Db::in_memory();
        let policy = Policy::new(ProtectedSet::new());
        let (_d, path) = cache();
        let e = approve_with(&db, &policy, &path, &|_| None).unwrap_err();
        assert_eq!(e.kind, ErrorKind::Refused);
        assert!(db.lock().approved_cache_roots().unwrap().is_empty());
    }

    #[test]
    fn a_suggestion_in_a_protected_place_is_refused() {
        let db = Db::in_memory();
        let policy = Policy::for_system();
        let docs = sentinel_safety::known_folder(sentinel_safety::Known::Documents).unwrap();
        let p = docs.display().to_string();
        let e = approve_with(&db, &policy, &p, &env_of(&p)).unwrap_err();
        assert_eq!(e.kind, ErrorKind::Refused);
        assert!(db.lock().approved_cache_roots().unwrap().is_empty());
    }

    #[test]
    fn an_approval_that_stops_validating_is_reported_and_not_offered() {
        let db = Db::in_memory();
        let policy = Policy::new(ProtectedSet::new());
        let (d, path) = cache();
        approve_with(&db, &policy, &path, &env_of(&path)).unwrap();
        fs::remove_dir_all(d.path().join("npm-cache")).unwrap();
        let v = view_with(&db, &policy, &|_| None).unwrap();
        assert!(v.approved[0].problem.is_some());
        forget(&db, &path).unwrap();
        assert!(
            view_with(&db, &policy, &|_| None)
                .unwrap()
                .approved
                .is_empty()
        );
    }
}
