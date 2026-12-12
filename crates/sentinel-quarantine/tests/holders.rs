//! Naming the program that holds an item open (Windows Restart Manager).

#![allow(clippy::unwrap_used)]

use std::os::windows::fs::OpenOptionsExt;

use sentinel_quarantine::holders::{holders, in_use_reason};

#[test]
fn holder_names_the_test_process_for_an_open_file() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("held.txt");
    std::fs::write(&p, "x").unwrap();
    // Opened with no sharing at all, like a program that keeps its file locked.
    let _held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&p)
        .unwrap();
    let names = holders(&p);
    assert!(
        !names.is_empty(),
        "the Restart Manager should see this process"
    );
    assert!(in_use_reason(&p).starts_with("it is in use by "));
}

#[test]
fn a_file_inside_a_folder_is_found_through_the_folder() {
    let d = tempfile::tempdir().unwrap();
    let inner = d.path().join("a").join("b");
    std::fs::create_dir_all(&inner).unwrap();
    let f = inner.join("held.txt");
    std::fs::write(&f, "x").unwrap();
    let _held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&f)
        .unwrap();
    assert!(!holders(d.path()).is_empty());
}

#[test]
fn holders_empty_when_nothing_holds_it_or_the_path_is_missing() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("free.txt");
    std::fs::write(&p, "x").unwrap();
    assert!(holders(&p).is_empty());
    assert!(holders(&d.path().join("missing")).is_empty());
    assert_eq!(in_use_reason(&p), "it is in use by another program");
}
