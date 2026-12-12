//! Stale worktrees, against real repositories built with Git in a temporary folder.

#![allow(clippy::unwrap_used)]

use std::path::Path;
use std::process::Command;

use sentinel_devenv::stale_worktrees;

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn repo() -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    git(d.path(), &["init", "-q", "-b", "main"]);
    std::fs::write(d.path().join("a.txt"), "a").unwrap();
    git(d.path(), &["add", "."]);
    git(d.path(), &["commit", "-q", "-m", "one"]);
    d
}

/// A linked worktree on a new branch, with one commit when `commit` is set.
fn add(repo: &Path, name: &str, commit: bool) -> std::path::PathBuf {
    let wt = repo.parent().unwrap().join(format!(
        "{}-{name}",
        repo.file_name().unwrap().to_string_lossy()
    ));
    git(
        repo,
        &["worktree", "add", "-q", "-b", name, wt.to_str().unwrap()],
    );
    if commit {
        std::fs::write(wt.join("b.txt"), "b").unwrap();
        git(&wt, &["add", "."]);
        git(&wt, &["commit", "-q", "-m", "work"]);
    }
    wt
}

const FAR_FUTURE: i64 = 4_000_000_000_000;

#[test]
fn merged_clean_idle_worktree_is_offered_with_its_command() {
    let r = repo();
    let wt = add(r.path(), "done", false);
    let found = stale_worktrees(r.path(), 30, FAR_FUTURE).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].branch.as_deref(), Some("done"));
    assert!(found[0].reason.contains("merged into main"));
    assert!(found[0].removal_command.starts_with("git -C '"));
    assert!(found[0].removal_command.contains("worktree remove"));
    // Nothing was removed.
    assert!(wt.is_dir());
}

#[test]
fn a_recent_worktree_is_not_offered() {
    let r = repo();
    add(r.path(), "fresh", false);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    assert!(stale_worktrees(r.path(), 30, now).unwrap().is_empty());
}

#[test]
fn dirty_or_untracked_worktree_not_offered() {
    let r = repo();
    let a = add(r.path(), "dirty", false);
    std::fs::write(a.join("a.txt"), "changed").unwrap();
    let b = add(r.path(), "untracked", false);
    std::fs::write(b.join("new.txt"), "x").unwrap();
    assert!(
        stale_worktrees(r.path(), 30, FAR_FUTURE)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn unmerged_branch_with_no_remote_is_not_offered() {
    let r = repo();
    add(r.path(), "unmerged", true);
    assert!(
        stale_worktrees(r.path(), 30, FAR_FUTURE)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn the_main_checkout_is_never_listed() {
    let r = repo();
    assert!(stale_worktrees(r.path(), 0, FAR_FUTURE).unwrap().is_empty());
}

#[test]
fn a_folder_that_is_not_a_repository_is_an_error_not_an_empty_answer() {
    let d = tempfile::tempdir().unwrap();
    assert!(stale_worktrees(d.path(), 30, FAR_FUTURE).is_err());
}
