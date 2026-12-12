//! Every plugin in `plugins/community` is a valid manifest, and none asks for more than it needs.

#![allow(clippy::unwrap_used)]

use std::path::PathBuf;

use sentinel_plugins::parse;

fn folder() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../plugins/community")
}

fn manifests() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(folder())
        .unwrap()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.to_string_lossy().ends_with(".plugin.json"))
        .collect();
    v.sort();
    v
}

#[test]
fn every_community_plugin_validates() {
    let files = manifests();
    assert!(
        !files.is_empty(),
        "the folder must hold at least one plugin"
    );
    for f in files {
        let bytes = std::fs::read(&f).unwrap();
        let plugin = parse(&bytes).unwrap_or_else(|e| panic!("{}: {e}", f.display()));
        let stem = f
            .file_name()
            .unwrap()
            .to_string_lossy()
            .replace(".plugin.json", "");
        assert_eq!(
            plugin.manifest.id,
            format!("community.{stem}"),
            "{}",
            f.display()
        );
    }
}

#[test]
fn community_plugins_never_claim_rebuildable_delete() {
    // A plugin has no way to say "delete at once": its items always go to quarantine. The
    // manifest has no such field, and the text must not ask for one either.
    for f in manifests() {
        let text = std::fs::read_to_string(&f).unwrap().to_lowercase();
        assert!(!text.contains("rebuildable"), "{}", f.display());
        assert!(
            !text.contains("deletenow") && !text.contains("delete now"),
            "{}",
            f.display()
        );
    }
}

#[test]
fn community_plugins_name_their_children_and_say_what_is_not_stored() {
    for f in manifests() {
        let text = std::fs::read_to_string(&f).unwrap();
        assert!(
            !text.contains(r#""names": ["*"]"#),
            "{} lists everything",
            f.display()
        );
        assert!(
            text.contains("not stored") || text.contains("are not"),
            "{} onRemoval is silent about what is safe",
            f.display()
        );
    }
}
