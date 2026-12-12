//! The tool-cache rows offer only the folders they name, and nothing beside them.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};

use sentinel_cleanup::CleanupProvider;
use sentinel_cleanup::providers::{ChildRule, TOOL_SPECS, ToolCache, ToolSpec};

fn spec(id: &str) -> &'static ToolSpec {
    TOOL_SPECS.iter().find(|s| s.id == id).unwrap()
}

fn offers(id: &str, names: &[&str]) -> Vec<bool> {
    let c = ToolCache::with_root(spec(id), PathBuf::from("X:\\fixture"));
    names
        .iter()
        .map(|n| c.is_candidate(Path::new(""), n))
        .collect()
}

#[test]
fn cargo_registry_offers_cache_and_src_only() {
    assert_eq!(
        offers(
            "cargo-registry",
            &["cache", "src", "SRC", "index", "bin", "config.toml"]
        ),
        [true, true, true, false, false, false]
    );
}

#[test]
fn cargo_bin_is_never_a_candidate_under_any_cargo_row() {
    for id in ["cargo-registry", "cargo-git"] {
        assert_eq!(
            offers(
                id,
                &["bin", ".crates.toml", ".crates2.json", "credentials.toml"]
            ),
            [false; 4],
            "{id}"
        );
    }
}

#[test]
fn cargo_git_offers_checkouts_and_db_only() {
    assert_eq!(
        offers("cargo-git", &["checkouts", "db", "config"]),
        [true, true, false]
    );
}

#[test]
fn go_build_offers_two_hex_folders_only() {
    assert_eq!(
        offers(
            "go-build",
            &["00", "ff", "A9", "0g", "abc", "a", "README", "trim.txt"]
        ),
        [true, true, true, false, false, false, false, false]
    );
}

#[test]
fn go_mod_offers_the_download_cache_only() {
    assert_eq!(
        offers("go-mod", &["download", "vcs", "sumdb"]),
        [true, false, false]
    );
}

#[test]
fn go_src_is_never_a_candidate() {
    // The default GOPATH is `go`: its src and bin hold the person's own code and tools.
    // (`cargo-registry's own `src` is unpacked crates, and `uv-cache` is wholly a cache.)
    for s in TOOL_SPECS.iter().filter(|s| {
        !matches!(
            s.id,
            "cargo-registry" | "uv-cache" | "android-system-images"
        )
    }) {
        let c = ToolCache::with_root(s, PathBuf::new());
        assert!(!c.is_candidate(Path::new(""), "src"), "{}", s.id);
        assert!(!c.is_candidate(Path::new(""), "bin"), "{}", s.id);
    }
}

#[test]
fn uv_cache_offers_every_child() {
    assert_eq!(
        offers("uv-cache", &["wheels-v5", "archive-v0", ".gitignore"]),
        [true; 3]
    );
}

#[test]
fn nuget_offers_http_caches_not_packages() {
    assert_eq!(
        offers(
            "nuget-http",
            &["v3-cache", "plugins-cache", "packages", "NuGet.Config"]
        ),
        [true, true, false, false]
    );
}

#[test]
fn playwright_offers_browser_folders_only() {
    assert_eq!(
        offers(
            "playwright-browsers",
            &[
                "chromium-1105",
                "firefox-1424",
                "webkit-1983",
                "ffmpeg-1009",
                ".links",
                "chromium",
                "chromium-"
            ]
        ),
        [true, true, true, true, false, false, false]
    );
}

#[test]
fn crash_dumps_offers_dump_files_only() {
    assert_eq!(
        offers(
            "crash-dumps",
            &["a.exe.1234.dmp", "B.DMP", ".dmp", "notes.txt"]
        ),
        [true, true, false, false]
    );
}

#[test]
fn vscode_offers_logs_not_settings_or_extensions() {
    assert_eq!(
        offers("vscode-logs", &["logs", "User", "CachedData", "Backups"]),
        [true, false, false, false]
    );
}

#[test]
fn every_row_ships_analysis_only_until_measured_and_says_how_to_clear_it() {
    for s in TOOL_SPECS {
        let info = ToolCache::with_root(s, PathBuf::new()).info();
        assert!(
            !info.can_clean || info.per_item_approval,
            "{} must stay analysis-only until measured (docs/ANALYSIS.md)",
            s.id
        );
        assert!(info.note.is_some_and(|n| !n.is_empty()), "{}", s.id);
    }
}

#[test]
fn only_the_whole_folder_caches_may_use_the_all_rule() {
    let all: Vec<&str> = TOOL_SPECS
        .iter()
        .filter(|s| s.children == ChildRule::All)
        .map(|s| s.id)
        .collect();
    assert_eq!(all, ["android-system-images", "uv-cache"]);
}

#[test]
fn ids_are_unique_and_roots_are_never_a_drive_or_profile_itself() {
    let mut ids: Vec<_> = TOOL_SPECS.iter().map(|s| s.id).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), TOOL_SPECS.len());
    for s in TOOL_SPECS {
        if let Some(root) = ToolCache::for_spec(s).roots().first() {
            assert!(
                root.components().count() >= 4,
                "{} root is too shallow: {root:?}",
                s.id
            );
        }
    }
}

/// A seeded oracle test: for random names, a named-children row offers exactly the names it lists.
#[test]
fn random_names_are_offered_only_when_the_rule_says_so() {
    let mut x: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut next = || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    let alphabet = b"abcdef0123-_.xyzcachesrcdb";
    for _ in 0..5_000 {
        let len = (next() % 9) as usize;
        let name: String = (0..len)
            .map(|_| alphabet[(next() % alphabet.len() as u64) as usize] as char)
            .collect();
        for s in TOOL_SPECS {
            let got = ToolCache::with_root(s, PathBuf::new()).is_candidate(Path::new(""), &name);
            let want = match s.children {
                ChildRule::Names(list) => list.contains(&name.to_ascii_lowercase().as_str()),
                ChildRule::HexPair => {
                    name.len() == 2 && name.bytes().all(|b| b.is_ascii_hexdigit())
                }
                ChildRule::All => !name.is_empty(),
                ChildRule::DashPrefixes(list) => list.iter().any(|p| {
                    name.to_ascii_lowercase()
                        .strip_prefix(p)
                        .and_then(|r| r.strip_prefix('-'))
                        .is_some_and(|r| !r.is_empty())
                }),
                ChildRule::Extensions(list) => list
                    .iter()
                    .any(|e| name.len() > e.len() && name.to_ascii_lowercase().ends_with(e)),
            };
            assert_eq!(got, want, "{} / {name:?}", s.id);
        }
    }
}

#[test]
fn per_item_providers_never_in_a_plan() {
    use sentinel_cleanup::candidates_from_preview;
    use sentinel_cleanup::{PreviewLimits, preview};
    let d = tempfile::tempdir().unwrap();
    let hub = d.path().join("hub");
    std::fs::create_dir_all(hub.join("models--org--name")).unwrap();
    std::fs::write(hub.join("models--org--name").join("blob"), vec![1u8; 100]).unwrap();
    let spec = TOOL_SPECS
        .iter()
        .find(|s| s.id == "huggingface-models")
        .unwrap();
    let provider = ToolCache::with_root(spec, hub);
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
        + 60 * 86_400_000;
    let p = preview(
        &provider,
        &sentinel_safety::Policy::new(sentinel_safety::ProtectedSet::new()),
        now_ms,
        PreviewLimits::default(),
        &std::sync::atomic::AtomicBool::new(false),
    );
    assert!(
        p.eligible_items >= 1,
        "the model folder is offered in a preview"
    );
    assert!(
        candidates_from_preview(&p).is_empty(),
        "but never chosen for a plan"
    );
}

#[test]
fn avd_user_data_is_never_candidate_only_system_images() {
    let android = TOOL_SPECS
        .iter()
        .find(|s| s.id == "android-system-images")
        .unwrap();
    let root = ToolCache::for_spec(android).roots().first().cloned();
    if let Some(r) = root {
        assert!(
            r.ends_with("system-images"),
            "never the SDK or the .android\\avd folders"
        );
    }
    assert!(android.per_item_approval);
}

#[test]
fn huggingface_offers_model_folders_not_token_file() {
    assert_eq!(
        offers(
            "huggingface-models",
            &[
                "models--org--name",
                "datasets--a--b",
                "token",
                "version.txt"
            ]
        ),
        [true, true, false, false]
    );
}

#[test]
fn ollama_is_shown_for_size_only() {
    let s = TOOL_SPECS.iter().find(|s| s.id == "ollama-models").unwrap();
    let info = ToolCache::with_root(s, PathBuf::new()).info();
    assert!(!info.can_clean && !info.per_item_approval);
    assert!(info.note.unwrap().contains("ollama rm"));
}
