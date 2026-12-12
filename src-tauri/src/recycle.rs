//! Emptying the Windows Recycle Bin of one drive, only when the person types the word.
//!
//! The bin is never part of a plan and never emptied by a schedule. What is in it was deleted by
//! the person, so emptying it cannot be undone; Sentinel asks for a typed word, checks the drive is
//! a local fixed drive, and writes the audit record before it asks Windows to empty it.

use serde::Serialize;
use ts_rs::TS;

use crate::audit;
use crate::commands::error::{CommandError, ErrorKind};
use crate::db::{Db, now_ms};

/// What the person must type to empty a bin.
pub(crate) const CONFIRMATION_WORD: &str = "EMPTY";

/// What Windows reports for one drive's bin.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BinContents {
    #[ts(type = "number")]
    pub items: u64,
    #[ts(type = "number")]
    pub bytes: u64,
}

/// The part that talks to Windows, so the rules around it can be tested.
pub(crate) trait BinEmptier {
    fn query(&self, drive: &str) -> std::io::Result<BinContents>;
    fn empty(&self, drive: &str) -> std::io::Result<()>;
    /// True only for a local fixed drive (never network, removable or optical).
    fn is_fixed(&self, drive: &str) -> bool;
}

/// `D:` with nothing else. Anything that is not one letter and a colon is refused, so a path or a
/// network name can never reach Windows.
pub(crate) fn drive_name(drive: &str) -> Option<String> {
    let b = drive.as_bytes();
    (b.len() == 2 && b[0].is_ascii_alphabetic() && b[1] == b':')
        .then(|| format!("{}:", drive[..1].to_ascii_uppercase()))
}

fn checked(emptier: &dyn BinEmptier, drive: &str) -> Result<String, CommandError> {
    let name = drive_name(drive)
        .ok_or_else(|| CommandError::new(ErrorKind::InvalidInput, "Choose a drive such as D:."))?;
    if !emptier.is_fixed(&name) {
        return Err(CommandError::new(
            ErrorKind::Refused,
            format!("{name} is not a local fixed drive, so its bin is not touched."),
        ));
    }
    Ok(name)
}

pub(crate) fn status(emptier: &dyn BinEmptier, drive: &str) -> Result<BinContents, CommandError> {
    let name = checked(emptier, drive)?;
    emptier
        .query(&name)
        .map_err(|e| CommandError::internal("reading the Recycle Bin", e))
}

pub(crate) fn empty_bin(
    emptier: &dyn BinEmptier,
    db: &Db,
    user: &str,
    drive: &str,
    confirmation: &str,
) -> Result<BinContents, CommandError> {
    if confirmation != CONFIRMATION_WORD {
        return Err(CommandError::new(
            ErrorKind::Refused,
            format!("Type {CONFIRMATION_WORD} to confirm. Nothing was emptied."),
        ));
    }
    let name = checked(emptier, drive)?;
    let before = emptier
        .query(&name)
        .map_err(|e| CommandError::internal("reading the Recycle Bin", e))?;
    // Record first: if the log cannot be written, nothing is emptied.
    let rec = sentinel_store::NewAuditRecord {
        at_ms: now_ms(),
        operation_id: audit::new_operation_id(),
        kind: sentinel_store::AuditKind::EmptyBin,
        provider: None,
        user: user.to_owned(),
        items: before.items,
        bytes: before.bytes,
        policy: "Typed confirmation; local fixed drive only; never part of a plan.".to_owned(),
        approval: sentinel_store::Approval::UserApproved,
        outcome: sentinel_store::Outcome::Succeeded,
        errors: vec![],
        details: serde_json::json!({ "drive": name }),
    };
    audit::record(db, &rec).map_err(|e| {
        CommandError::new(
            ErrorKind::System,
            format!("The activity log could not be written, so nothing was emptied: {e}"),
        )
    })?;
    emptier
        .empty(&name)
        .map_err(|e| CommandError::internal("emptying the Recycle Bin", e))?;
    Ok(before)
}

#[cfg(windows)]
pub(crate) struct SystemBinEmptier;

#[cfg(windows)]
impl BinEmptier for SystemBinEmptier {
    fn query(&self, drive: &str) -> std::io::Result<BinContents> {
        use windows::Win32::UI::Shell::{SHQUERYRBINFO, SHQueryRecycleBinW};
        use windows::core::PCWSTR;
        let root: Vec<u16> = format!("{drive}\\").encode_utf16().chain(Some(0)).collect();
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: `root` is NUL-terminated and outlives the call; `info` is a valid out value.
        unsafe { SHQueryRecycleBinW(PCWSTR(root.as_ptr()), &mut info) }
            .map_err(|e| std::io::Error::other(e.to_string()))?;
        Ok(BinContents {
            items: u64::try_from(info.i64NumItems).unwrap_or(0),
            bytes: u64::try_from(info.i64Size).unwrap_or(0),
        })
    }

    fn empty(&self, drive: &str) -> std::io::Result<()> {
        use windows::Win32::UI::Shell::{
            SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND, SHEmptyRecycleBinW,
        };
        use windows::core::PCWSTR;
        let root: Vec<u16> = format!("{drive}\\").encode_utf16().chain(Some(0)).collect();
        // SAFETY: `root` is NUL-terminated and outlives the call; no window handle is passed.
        unsafe {
            SHEmptyRecycleBinW(
                None,
                PCWSTR(root.as_ptr()),
                SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
            )
        }
        .map_err(|e| std::io::Error::other(e.to_string()))
    }

    fn is_fixed(&self, drive: &str) -> bool {
        use windows::Win32::Storage::FileSystem::GetDriveTypeW;
        use windows::core::PCWSTR;
        const DRIVE_FIXED: u32 = 3;
        let root: Vec<u16> = format!("{drive}\\").encode_utf16().chain(Some(0)).collect();
        // SAFETY: `root` is NUL-terminated and outlives the call.
        unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) == DRIVE_FIXED }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::cell::RefCell;

    use super::*;

    struct Fake {
        fixed: bool,
        emptied: RefCell<Vec<String>>,
    }

    impl BinEmptier for Fake {
        fn query(&self, _: &str) -> std::io::Result<BinContents> {
            Ok(BinContents {
                items: 3,
                bytes: 900,
            })
        }
        fn empty(&self, drive: &str) -> std::io::Result<()> {
            self.emptied.borrow_mut().push(drive.to_owned());
            Ok(())
        }
        fn is_fixed(&self, _: &str) -> bool {
            self.fixed
        }
    }

    fn fake(fixed: bool) -> Fake {
        Fake {
            fixed,
            emptied: RefCell::new(vec![]),
        }
    }

    #[test]
    fn empty_requires_typed_confirmation() {
        let f = fake(true);
        let db = Db::in_memory();
        assert!(empty_bin(&f, &db, "u", "D:", "empty").is_err());
        assert!(empty_bin(&f, &db, "u", "D:", "").is_err());
        assert!(f.emptied.borrow().is_empty());
        assert!(db.lock().audit_records(10, None).unwrap().is_empty());
    }

    #[test]
    fn network_drive_refused() {
        let f = fake(false);
        let db = Db::in_memory();
        let err = empty_bin(&f, &db, "u", "Z:", CONFIRMATION_WORD).unwrap_err();
        assert!(err.message.contains("not a local fixed drive"), "{err:?}");
        assert!(f.emptied.borrow().is_empty());
    }

    #[test]
    fn only_a_drive_letter_reaches_windows() {
        for bad in [
            "",
            "D",
            "D:\\",
            "\\\\server\\share",
            "C:\\Users",
            "1:",
            "DD:",
        ] {
            assert_eq!(drive_name(bad), None, "{bad}");
        }
        assert_eq!(drive_name("d:").as_deref(), Some("D:"));
    }

    #[test]
    fn audit_written_before_empty() {
        let f = fake(true);
        let db = Db::in_memory();
        let got = empty_bin(&f, &db, "u", "d:", CONFIRMATION_WORD).unwrap();
        assert_eq!(got.bytes, 900);
        assert_eq!(f.emptied.borrow().as_slice(), ["D:"]);
        let recs = db.lock().audit_records(10, None).unwrap();
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].kind, sentinel_store::AuditKind::EmptyBin);
        assert_eq!(recs[0].details["drive"], "D:");
    }

    #[test]
    fn bin_never_in_plan() {
        // The bin is not a cleanup provider, so no plan can contain it.
        let ids: Vec<String> = sentinel_cleanup::providers::builtin()
            .iter()
            .map(|p| p.info().id)
            .collect();
        assert!(!ids.iter().any(|i| i.contains("recycle")));
    }
}
