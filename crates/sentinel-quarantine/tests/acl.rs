//! Owner-only folders, on real folders in a scratch location.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;

use sentinel_quarantine::acl::{
    AclProblem, create_owner_only, current_user_sid, verify_owner_only,
};

#[test]
fn created_folder_passes_verification_and_is_usable() {
    let d = tempfile::tempdir().unwrap();
    let q = d.path().join(".sentinel-quarantine-test");
    create_owner_only(&q).unwrap();
    verify_owner_only(&q).unwrap();
    // Our own account can still create and read inside it (the access list is inherited by children).
    fs::write(q.join("x"), b"hi").unwrap();
    assert_eq!(fs::read(q.join("x")).unwrap(), b"hi");
    verify_owner_only(&q).unwrap();
}

#[test]
fn creating_over_an_existing_folder_fails_so_a_precreated_one_is_never_adopted() {
    let d = tempfile::tempdir().unwrap();
    let q = d.path().join("q");
    fs::create_dir(&q).unwrap();
    let e = create_owner_only(&q).unwrap_err();
    assert_eq!(e.kind(), std::io::ErrorKind::AlreadyExists);
}

#[test]
fn an_ordinary_folder_with_an_inherited_list_is_refused() {
    let d = tempfile::tempdir().unwrap();
    let q = d.path().join("plain");
    fs::create_dir(&q).unwrap();
    let e = verify_owner_only(&q).unwrap_err();
    assert!(
        matches!(e, AclProblem::Inherited | AclProblem::ExtraAccess(_)),
        "{e:?}"
    );
}

#[test]
fn a_missing_folder_cannot_be_verified() {
    let d = tempfile::tempdir().unwrap();
    assert!(matches!(
        verify_owner_only(&d.path().join("nope")),
        Err(AclProblem::Unreadable(_))
    ));
}

#[test]
fn current_user_sid_looks_like_a_sid() {
    let s = current_user_sid().unwrap();
    assert!(s.starts_with("S-1-5-"), "{s}");
}
