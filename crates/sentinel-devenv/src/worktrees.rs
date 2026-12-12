//! Stale Git worktrees: linked checkouts nobody has touched for a while whose work is safe in
//! Git. Read-only. Sentinel runs Git with fixed arguments (no shell, no text from the
//! worktree reaches a command line except as a path argument) and never removes anything: it
//! shows the command for the person to run.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

use serde::Serialize;
use thiserror::Error;
use ts_rs::TS;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("Git could not be started: {0}")]
    NotAvailable(String),
    #[error("Git could not read this repository: {0}")]
    Failed(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
    #[ts(type = "number")]
    pub last_activity_ms: i64,
    /// Why it is offered: its work is on a remote or merged into the default branch.
    pub reason: String,
    /// The command to run to remove it, for PowerShell.
    pub removal_command: String,
}

fn git(repo: &Path, args: &[&str]) -> Result<String, GitError> {
    let out = Command::new("git")
        .arg("-C")
        .arg(repo)
        // A repository's own configuration must not be able to start a program: no file-system
        // monitor, no hooks.
        .args(["-c", "core.fsmonitor=false", "-c", "core.hooksPath=NUL"])
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| GitError::NotAvailable(e.to_string()))?;
    if !out.status.success() {
        return Err(GitError::Failed(
            String::from_utf8_lossy(&out.stderr).trim().to_owned(),
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[derive(Default)]
struct Entry {
    path: Option<PathBuf>,
    head: Option<String>,
    branch: Option<String>,
    bare: bool,
    locked: bool,
    prunable: bool,
}

fn parse_list(text: &str) -> Vec<Entry> {
    let mut out = Vec::new();
    let mut cur = Entry::default();
    for line in text.lines().chain(std::iter::once("")) {
        if line.is_empty() {
            if cur.path.is_some() {
                out.push(std::mem::take(&mut cur));
            }
            continue;
        }
        let (key, val) = line.split_once(' ').unwrap_or((line, ""));
        match key {
            "worktree" => cur.path = Some(PathBuf::from(val)),
            "HEAD" => cur.head = Some(val.to_owned()),
            "branch" => {
                cur.branch = Some(val.strip_prefix("refs/heads/").unwrap_or(val).to_owned())
            }
            "bare" => cur.bare = true,
            "locked" => cur.locked = true,
            "prunable" => cur.prunable = true,
            _ => {}
        }
    }
    out
}

/// PowerShell-safe single-quoted text: a single quote is doubled.
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// The command that removes a worktree. Git refuses it if the worktree has changes or files in use.
pub fn removal_command(repo: &Path, worktree: &Path) -> String {
    format!(
        "git -C {} worktree remove {}",
        ps_quote(&repo.display().to_string()),
        ps_quote(&worktree.display().to_string())
    )
}

fn default_branch(repo: &Path) -> Option<String> {
    if let Ok(s) = git(
        repo,
        &["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
    ) {
        let s = s.trim();
        if !s.is_empty() {
            return Some(s.to_owned());
        }
    }
    ["main", "master"].iter().find_map(|b| {
        git(
            repo,
            &[
                "rev-parse",
                "--verify",
                "--quiet",
                &format!("refs/heads/{b}"),
            ],
        )
        .ok()
        .map(|_| (*b).to_owned())
    })
}

fn mtime_ms(p: &Path) -> Option<i64> {
    let m = std::fs::metadata(p).ok()?.modified().ok()?;
    i64::try_from(m.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
}

/// Linked worktrees of `repo` that have been idle for `idle_days`, are clean, and whose commits
/// are safe elsewhere. The main checkout is never listed. Locked, prunable and bare entries,
/// detached heads and anything unreadable are left out: when in doubt it is not offered.
pub fn stale_worktrees(
    repo: &Path,
    idle_days: u32,
    now_ms: i64,
) -> Result<Vec<Worktree>, GitError> {
    let list = git(repo, &["worktree", "list", "--porcelain"])?;
    let default = default_branch(repo);
    let idle_ms = i64::from(idle_days) * 86_400_000;
    let mut out = Vec::new();
    for e in parse_list(&list).into_iter().skip(1) {
        let (Some(path), Some(head)) = (e.path, e.head) else {
            continue;
        };
        if e.bare || e.locked || e.prunable || !path.is_dir() {
            continue;
        }
        // Uncommitted or untracked work: never offered.
        match git(&path, &["status", "--porcelain", "--untracked-files=all"]) {
            Ok(s) if s.trim().is_empty() => {}
            _ => continue,
        }
        let Some(branch) = e.branch else { continue };
        // Where is the work safe?
        let on_remote = git(repo, &["branch", "--remotes", "--contains", &head])
            .is_ok_and(|s| !s.trim().is_empty());
        let merged = default
            .as_deref()
            .is_some_and(|d| git(repo, &["merge-base", "--is-ancestor", &head, d]).is_ok());
        let reason = if merged {
            format!(
                "its branch {branch} is merged into {}",
                default.as_deref().unwrap_or("the default branch")
            )
        } else if on_remote {
            format!("its branch {branch} is on a remote")
        } else {
            continue;
        };
        // Last activity: the latest commit or the last time Git touched its index.
        let commit_ms = git(&path, &["log", "-1", "--format=%ct", "HEAD"])
            .ok()
            .and_then(|s| s.trim().parse::<i64>().ok())
            .map_or(0, |s| s * 1000);
        let index_ms = git(
            &path,
            &["rev-parse", "--path-format=absolute", "--git-path", "index"],
        )
        .ok()
        .and_then(|s| mtime_ms(Path::new(s.trim())))
        .unwrap_or(0);
        let last = commit_ms.max(index_ms);
        if last == 0 || now_ms.saturating_sub(last) < idle_ms {
            continue;
        }
        out.push(Worktree {
            removal_command: removal_command(repo, &path),
            path: path.display().to_string(),
            branch: Some(branch),
            last_activity_ms: last,
            reason,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn porcelain_output_is_parsed_into_entries() {
        let text = "worktree C:/r\nHEAD aaa\nbranch refs/heads/main\n\nworktree C:/w\nHEAD bbb\nbranch refs/heads/feat/x\nlocked reason\n\nworktree C:/d\nHEAD ccc\ndetached\n";
        let e = parse_list(text);
        assert_eq!(e.len(), 3);
        assert_eq!(e[1].branch.as_deref(), Some("feat/x"));
        assert!(e[1].locked && e[2].branch.is_none());
    }

    #[test]
    fn single_quotes_in_paths_are_doubled_in_the_command() {
        let c = removal_command(Path::new(r"C:\a b\repo"), Path::new(r"C:\it's\wt"));
        assert_eq!(c, r"git -C 'C:\a b\repo' worktree remove 'C:\it''s\wt'");
    }
}
