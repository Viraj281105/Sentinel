//! The quarantines of one person across every drive.
//!
//! Moving an item into quarantine is a rename, which cannot cross drives, so an item on `D:`
//! needs a quarantine on `D:`. The folder on the profile drive is the person's private profile
//! folder; every other drive gets an owner-only folder at its root (see [`crate::acl`]).

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use windows::Win32::Storage::FileSystem::GetDriveTypeW;
use windows::core::PCWSTR;

use crate::{DIR_NAME, Quarantine, drive_of};

const DRIVE_FIXED: u32 = 3;

#[derive(Debug, Clone)]
pub struct QuarantineSet {
    profile: Option<Quarantine>,
    /// Name tag and seal key for drive-root quarantines; `None` in tests that use one folder.
    volumes: Option<(String, Vec<u8>)>,
    /// When set, every drive uses this one quarantine (tests and fixtures).
    only: Option<Quarantine>,
}

/// A short, stable name for an account, so two accounts' folders at a drive root do not collide.
pub fn user_tag() -> Option<String> {
    let sid = crate::acl::current_user_sid().ok()?;
    let digest = Sha256::digest(sid.as_bytes());
    Some(digest[..4].iter().map(|b| format!("{b:02x}")).collect())
}

impl QuarantineSet {
    /// The current person's quarantines. `seal_key` seals the manifests of drive-root folders.
    pub fn for_current_user(seal_key: Vec<u8>) -> Self {
        Self {
            profile: Quarantine::for_current_user(),
            volumes: user_tag().map(|t| (t, seal_key)),
            only: None,
        }
    }

    /// Every drive uses `q`. For tests and fixtures.
    pub fn single(q: Quarantine) -> Self {
        Self {
            profile: Some(q.clone()),
            volumes: None,
            only: Some(q),
        }
    }

    /// The quarantine on the profile drive, if the profile folder could be located.
    pub fn profile(&self) -> Option<&Quarantine> {
        self.profile.as_ref()
    }

    fn volume_quarantine(&self, root: &Path) -> Option<Quarantine> {
        let (tag, key) = self.volumes.as_ref()?;
        Some(Quarantine::for_volume(root, tag, key.clone()))
    }

    /// The quarantine an item at `path` belongs in: the one on its drive.
    pub fn for_path(&self, path: &Path) -> Option<Quarantine> {
        if let Some(q) = &self.only {
            return Some(q.clone());
        }
        let drive = drive_of(path)?;
        if let Some(p) = &self.profile {
            if p.volume().as_deref() == Some(drive.as_str()) {
                return Some(p.clone());
            }
        }
        self.volume_quarantine(Path::new(&format!("{}\\", drive.to_uppercase())))
    }

    /// Every quarantine that exists now: the profile one and any drive-root folder.
    pub fn existing(&self) -> Vec<Quarantine> {
        if let Some(q) = &self.only {
            return vec![q.clone()];
        }
        let mut out: Vec<Quarantine> = self.profile.iter().cloned().collect();
        let profile_drive = self.profile.as_ref().and_then(Quarantine::volume);
        if let Some((tag, _)) = &self.volumes {
            for letter in 'A'..='Z' {
                let root = PathBuf::from(format!("{letter}:\\"));
                if profile_drive.as_deref() == drive_of(&root).as_deref() {
                    continue;
                }
                let wide: Vec<u16> = root.to_string_lossy().encode_utf16().chain([0]).collect();
                // SAFETY: `wide` is NUL-terminated and outlives the call.
                if unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) } != DRIVE_FIXED {
                    continue;
                }
                if std::fs::symlink_metadata(root.join(format!("{DIR_NAME}-{tag}"))).is_ok() {
                    out.extend(self.volume_quarantine(&root));
                }
            }
        }
        out
    }

    /// The quarantine holding operation `operation_id`, if any.
    pub fn holding(&self, operation_id: &str) -> Option<Quarantine> {
        if !crate::valid_operation_id(operation_id) {
            return None;
        }
        self.existing()
            .into_iter()
            .find(|q| q.root().join(operation_id).is_dir())
    }
}
