//! Idle incremental compiler caches inside Rust projects (`target/<profile>/incremental/*`).
//!
//! Unlike [`ProjectArtifacts`](super::ProjectArtifacts), this applies to *active* projects:
//! Cargo keeps one folder per crate here and never prunes old ones, so they grow without
//! bound. A folder is a candidate when nothing inside it changed for the idle period the
//! person chose (the framework checks the newest file inside each item).
//!
//! Refused, with the reason shown:
//! - a profile folder Cargo is using right now (its `.cargo-lock` cannot be locked);
//! - a `target` folder that Git tracks anything under.
//!
//! The next `cargo build` rebuilds what was removed, so it is `rebuildable`.

use std::fs::{File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};

use sentinel_classify::Category;
use sentinel_devenv::tracks_anything_under;
use sentinel_safety::{CanonicalPath, RiskLevel};

use crate::{CleanupProvider, Exclusion, ProviderInfo};

pub struct CargoIncremental {
    idle_days: u32,
    roots: Vec<PathBuf>,
    exclusions: Vec<Exclusion>,
}

/// Whether Cargo is building in `profile_dir` right now. Cargo holds an exclusive lock on
/// `<profile>/.cargo-lock` for the duration of a build; if the lock cannot be taken, a build
/// is running. A missing lock file means nothing is building there.
pub fn cargo_busy(profile_dir: &Path) -> bool {
    let lock = profile_dir.join(".cargo-lock");
    let Ok(file) = OpenOptions::new().read(true).write(true).open(&lock) else {
        return false;
    };
    busy_by_lock(&file)
}

fn busy_by_lock(file: &File) -> bool {
    match file.try_lock() {
        Ok(()) => {
            let _ = file.unlock();
            false
        }
        Err(TryLockError::WouldBlock) => true,
        // Unknown: treat as busy rather than risk removing a live build's files.
        Err(TryLockError::Error(_)) => true,
    }
}

fn is_dir(p: &Path) -> bool {
    std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink())
}

fn child_dirs(p: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(p)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| is_dir(p))
        .collect()
}

impl CargoIncremental {
    /// Find the incremental folders of the Rust projects among `projects`.
    pub fn for_projects(projects: &[PathBuf], idle_days: u32) -> Self {
        let mut s = Self {
            idle_days: idle_days.max(1),
            roots: Vec::new(),
            exclusions: Vec::new(),
        };
        for requested in projects {
            let Ok(canon) = CanonicalPath::resolve(requested) else {
                continue;
            };
            let project = canon.as_path();
            if !project.join("Cargo.toml").is_file() {
                continue;
            }
            let target = project.join("target");
            if !is_dir(&target) {
                continue;
            }
            match tracks_anything_under(&target) {
                Ok(false) => {}
                Ok(true) => {
                    s.exclusions.push(Exclusion {
                        path: target.display().to_string(),
                        reason: "Git tracks files in this target folder".into(),
                        protected: true,
                    });
                    continue;
                }
                Err(e) => {
                    s.exclusions.push(Exclusion {
                        path: target.display().to_string(),
                        reason: format!("could not confirm that Git does not track it: {e}"),
                        protected: false,
                    });
                    continue;
                }
            }
            // target/<profile> and target/<triple>/<profile>
            let mut profiles = child_dirs(&target);
            for d in child_dirs(&target) {
                profiles.extend(child_dirs(&d));
            }
            for profile in profiles {
                let inc = profile.join("incremental");
                if !is_dir(&inc) {
                    continue;
                }
                if cargo_busy(&profile) {
                    s.exclusions.push(Exclusion {
                        path: inc.display().to_string(),
                        reason: "Cargo is building here right now".into(),
                        protected: false,
                    });
                    continue;
                }
                s.roots.push(inc);
            }
        }
        s.roots.sort();
        s.roots.dedup();
        s
    }
}

impl CleanupProvider for CargoIncremental {
    fn info(&self) -> ProviderInfo {
        ProviderInfo {
            id: "cargo-incremental".into(),
            name: "Idle Rust incremental caches".into(),
            category: Category::DeveloperDependencies,
            risk: RiskLevel::LowRisk.into(),
            description: format!(
                "Cargo's incremental compilation folders (target/<profile>/incremental) \
                 in your Rust projects that nothing has written to for {} days.",
                self.idle_days
            ),
            on_removal: "The next cargo build recompiles what these held, so that build is \
                         slower once. Your source code and finished build output are not \
                         touched."
                .into(),
            min_age_days: self.idle_days,
            can_clean: true,
            rebuildable: true,
            per_item_approval: false,
            note: Some(
                "Never offered while Cargo is building in that profile, or when Git tracks \
                 anything under target."
                    .into(),
            ),
            plugin: None,
        }
    }

    fn roots(&self) -> Vec<PathBuf> {
        self.roots.clone()
    }

    fn exclusions(&self) -> Vec<Exclusion> {
        self.exclusions.clone()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use std::fs;

    fn project(dir: &Path) -> PathBuf {
        let p = dir.join("proj");
        fs::create_dir_all(
            p.join("target")
                .join("debug")
                .join("incremental")
                .join("crate-1"),
        )
        .unwrap();
        fs::write(p.join("Cargo.toml"), "[package]\nname=\"x\"\n").unwrap();
        fs::write(p.join("target/debug/incremental/crate-1/data"), b"x").unwrap();
        p
    }

    #[test]
    fn finds_incremental_folders_of_rust_projects_only() {
        let d = tempfile::tempdir().unwrap();
        let p = project(d.path());
        let other = d.path().join("node-app");
        fs::create_dir_all(other.join("target/debug/incremental")).unwrap();
        let c = CargoIncremental::for_projects(&[p.clone(), other], 30);
        assert_eq!(c.roots().len(), 1, "{:?}", c.roots());
        assert!(c.roots()[0].ends_with("incremental"));
        assert_eq!(c.info().min_age_days, 30);
        assert!(c.info().rebuildable);
    }

    #[test]
    fn target_triple_profiles_are_found() {
        let d = tempfile::tempdir().unwrap();
        let p = project(d.path());
        fs::create_dir_all(p.join("target/x86_64-pc-windows-msvc/release/incremental")).unwrap();
        let c = CargoIncremental::for_projects(&[p], 30);
        assert_eq!(c.roots().len(), 2, "{:?}", c.roots());
    }

    #[test]
    fn incremental_refused_while_lock_held() {
        let d = tempfile::tempdir().unwrap();
        let p = project(d.path());
        let lock = p.join("target/debug/.cargo-lock");
        let held = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(&lock)
            .unwrap();
        held.lock().unwrap();
        let c = CargoIncremental::for_projects(std::slice::from_ref(&p), 30);
        assert!(
            c.roots().is_empty(),
            "a live build's cache must not be offered"
        );
        assert!(c.exclusions().iter().any(|e| e.reason.contains("building")));
        held.unlock().unwrap();
        drop(held);
        let c = CargoIncremental::for_projects(&[p], 30);
        assert_eq!(c.roots().len(), 1);
    }

    #[test]
    fn idle_days_floor_is_one() {
        let c = CargoIncremental::for_projects(&[], 0);
        assert_eq!(c.info().min_age_days, 1);
    }
}
