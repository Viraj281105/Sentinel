//! Relocated cache folders: a variable only suggests, validation decides. Fixtures only.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::cache_roots::{
    RootRefusal, approved_providers, suggestions_from, validate_root,
};
use sentinel_cleanup::providers::{CacheKind, PackageCache};
use sentinel_safety::{CanonicalPath, Policy, ProtectedSet};

fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let m: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    move |k| m.get(k).cloned()
}

fn base() -> (tempfile::TempDir, PathBuf) {
    let d = tempfile::tempdir().unwrap();
    let p = CanonicalPath::resolve(d.path())
        .unwrap()
        .as_path()
        .to_path_buf();
    (d, p)
}

#[test]
fn env_var_is_only_a_suggestion() {
    let s = suggestions_from(&env(&[("npm_config_cache", r"D:\npm-cache")]));
    assert_eq!(s.len(), 1);
    assert_eq!(s[0].kind, CacheKind::Npm);
    assert!(s[0].source.contains("npm_config_cache"));
    // Nothing is a provider until it is approved and validated.
    let (providers, dropped) = approved_providers(&[], &Policy::new(ProtectedSet::new()));
    assert!(providers.is_empty() && dropped.is_empty());
}

#[test]
fn relative_empty_and_duplicate_values_are_ignored() {
    let s = suggestions_from(&env(&[
        ("npm_config_cache", "relative\\cache"),
        ("NPM_CONFIG_CACHE", ""),
        ("PIP_CACHE_DIR", r"D:\pip"),
        ("YARN_CACHE_FOLDER", r"D:\yarn"),
    ]));
    assert_eq!(s.len(), 2, "{s:?}");
}

#[test]
fn drive_root_is_refused() {
    let policy = Policy::new(ProtectedSet::new());
    let e = validate_root(CacheKind::Npm, std::path::Path::new(r"C:\"), &policy).unwrap_err();
    assert!(
        matches!(e, RootRefusal::TooBroad | RootRefusal::Protected(_)),
        "{e:?}"
    );
}

#[test]
fn folder_without_the_tools_layout_is_refused() {
    let (_d, b) = base();
    let ordinary = b.join("my-documents-copy");
    fs::create_dir_all(ordinary.join("stuff")).unwrap();
    let policy = Policy::new(ProtectedSet::new());
    let e = validate_root(CacheKind::Npm, &ordinary, &policy).unwrap_err();
    assert!(matches!(e, RootRefusal::WrongLayout(_)), "{e:?}");
}

#[test]
fn real_cache_layout_is_accepted_and_becomes_its_own_cleanup_type() {
    let (_d, b) = base();
    let cache = b.join("npm-cache");
    fs::create_dir_all(cache.join("_cacache")).unwrap();
    let policy = Policy::new(ProtectedSet::new());
    let root = validate_root(CacheKind::Npm, &cache, &policy).unwrap();
    assert_eq!(root, cache);
    let (providers, dropped) = approved_providers(&[(CacheKind::Npm, cache.clone())], &policy);
    assert!(dropped.is_empty());
    let info = providers[0].info();
    assert!(info.rebuildable && info.can_clean);
    assert!(info.id.starts_with("npm-cache-"), "{}", info.id);
    assert_ne!(info.id, PackageCache::for_system(CacheKind::Npm).info().id);
    assert!(info.name.contains("npm-cache"));
}

#[test]
fn junction_root_is_refused() {
    let (_d, b) = base();
    let real = b.join("real");
    fs::create_dir_all(real.join("_cacache")).unwrap();
    let link = b.join("link");
    let out = Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&link)
        .arg(&real)
        .output()
        .unwrap();
    assert!(out.status.success(), "{out:?}");
    let policy = Policy::new(ProtectedSet::new());
    let e = validate_root(CacheKind::Npm, &link, &policy).unwrap_err();
    assert_eq!(e, RootRefusal::IsLink);
}

#[test]
fn approved_root_is_revalidated_each_use_and_dropped_when_invalid() {
    let (_d, b) = base();
    let cache = b.join("pip");
    fs::create_dir_all(cache.join("http")).unwrap();
    let policy = Policy::new(ProtectedSet::new());
    let approved = [(CacheKind::Pip, cache.clone())];
    assert_eq!(approved_providers(&approved, &policy).0.len(), 1);
    fs::remove_dir_all(&cache).unwrap();
    let (providers, dropped) = approved_providers(&approved, &policy);
    assert!(providers.is_empty());
    assert_eq!(dropped.len(), 1);
}

#[test]
fn protected_locations_are_refused_before_anything_else() {
    use sentinel_safety::{Known, known_folder};
    let policy = Policy::for_system();
    for k in [
        Known::Documents,
        Known::Desktop,
        Known::Downloads,
        Known::Profile,
    ] {
        let Some(p) = known_folder(k) else { continue };
        if !p.exists() {
            continue;
        }
        let e = validate_root(CacheKind::Npm, &p, &policy).unwrap_err();
        assert!(matches!(e, RootRefusal::Protected(_)), "{k:?}: {e:?}");
    }
}
