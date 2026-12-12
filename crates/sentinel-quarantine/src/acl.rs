//! Owner-only folders for a quarantine at the root of a drive.
//!
//! A drive root is shared by every account, so another account could create the quarantine
//! folder first and read or alter what is moved there. A folder is therefore created with an
//! access list that names only the person, the system and administrators, and a folder that
//! already exists is used only if its owner and access list are checked and found to be the
//! same. Nothing here widens access.

use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use windows::Win32::Foundation::{CloseHandle, HANDLE, HLOCAL, LocalFree};
use windows::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
    ConvertStringSecurityDescriptorToSecurityDescriptorW, ConvertStringSidToSidW,
    GetNamedSecurityInfoW, SDDL_REVISION_1, SE_FILE_OBJECT,
};
use windows::Win32::Security::{
    ACL, DACL_SECURITY_INFORMATION, GetTokenInformation, OWNER_SECURITY_INFORMATION,
    PSECURITY_DESCRIPTOR, PSID, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER, TokenUser,
};
use windows::Win32::Storage::FileSystem::CreateDirectoryW;
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::core::{PCWSTR, PWSTR};

const SYSTEM: &str = "S-1-5-18";
const ADMINISTRATORS: &str = "S-1-5-32-544";

fn os_err(e: windows::core::Error) -> io::Error {
    io::Error::other(e.message())
}

fn wide(s: &std::ffi::OsStr) -> Vec<u16> {
    s.encode_wide().chain(std::iter::once(0)).collect()
}

fn sid_text(sid: PSID) -> io::Result<String> {
    let mut out = PWSTR::null();
    // SAFETY: `sid` points at a valid SID owned by the caller; `out` receives a LocalAlloc'd string.
    unsafe { ConvertSidToStringSidW(sid, &mut out) }.map_err(os_err)?;
    // SAFETY: on success `out` is a NUL-terminated wide string.
    let text =
        unsafe { out.to_string() }.map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e));
    // SAFETY: the string was allocated by the call above and is no longer used.
    unsafe { LocalFree(Some(HLOCAL(out.0.cast()))) };
    text
}

/// Windows writes some well-known accounts as two-letter aliases in SDDL, for example `LA` for this
/// computer's built-in Administrator. Ask Windows which SID an alias stands for, so a person who
/// runs as that account is recognised as themselves instead of as someone else.
pub fn resolve_alias(alias: &str) -> Option<String> {
    let w = wide(std::ffi::OsStr::new(alias));
    let mut sid = PSID::default();
    // SAFETY: `w` is NUL-terminated; on success `sid` is LocalAlloc'd and freed below.
    unsafe { ConvertStringSidToSidW(PCWSTR(w.as_ptr()), &mut sid) }.ok()?;
    let text = sid_text(sid).ok();
    // SAFETY: allocated by the call above and no longer used.
    unsafe { LocalFree(Some(HLOCAL(sid.0))) };
    text
}

/// The SID of the account this program runs as, as text (`S-1-5-21-...`).
pub fn current_user_sid() -> io::Result<String> {
    let mut token = HANDLE::default();
    // SAFETY: the pseudo-handle is always valid; `token` receives a real handle we close below.
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.map_err(os_err)?;
    let result = (|| {
        let mut len = 0u32;
        // SAFETY: first call only asks for the required size.
        let _ = unsafe { GetTokenInformation(token, TokenUser, None, 0, &mut len) };
        if len == 0 {
            return Err(io::Error::other("token has no user"));
        }
        let mut buf = vec![0u64; (len as usize).div_ceil(8)];
        // SAFETY: the buffer is 8-byte aligned and at least `len` bytes.
        unsafe {
            GetTokenInformation(
                token,
                TokenUser,
                Some(buf.as_mut_ptr().cast()),
                len,
                &mut len,
            )
        }
        .map_err(os_err)?;
        // SAFETY: the call filled a TOKEN_USER at the start of the buffer.
        let user = unsafe { &*(buf.as_ptr().cast::<TOKEN_USER>()) };
        sid_text(user.User.Sid)
    })();
    // SAFETY: `token` came from OpenProcessToken above.
    let _ = unsafe { CloseHandle(token) };
    result
}

/// The access list for a new quarantine folder: full control for `user_sid`, the system and
/// administrators, inherited by what is inside, with nothing inherited from the parent.
pub fn owner_only_sddl(user_sid: &str) -> String {
    format!("D:P(A;OICI;FA;;;{user_sid})(A;OICI;FA;;;{SYSTEM})(A;OICI;FA;;;BA)")
}

/// Create `dir` (its parent must exist) with an owner-only access list. Fails if it exists.
pub fn create_owner_only(dir: &Path) -> io::Result<()> {
    let sddl: Vec<u16> = owner_only_sddl(&current_user_sid()?)
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // SAFETY: `sddl` is NUL-terminated; `sd` receives a LocalAlloc'd descriptor freed below.
    unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            PCWSTR(sddl.as_ptr()),
            SDDL_REVISION_1,
            &mut sd,
            None,
        )
    }
    .map_err(os_err)?;
    let attrs = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: sd.0,
        bInheritHandle: false.into(),
    };
    let path = wide(dir.as_os_str());
    // SAFETY: `path` is NUL-terminated and `attrs` points at a valid descriptor for the call.
    let made = unsafe { CreateDirectoryW(PCWSTR(path.as_ptr()), Some(&attrs)) };
    // SAFETY: allocated by the conversion above and not used after this.
    unsafe { LocalFree(Some(HLOCAL(sd.0))) };
    made.map_err(|e| {
        if e.code() == windows::Win32::Foundation::ERROR_ALREADY_EXISTS.to_hresult() {
            io::Error::new(io::ErrorKind::AlreadyExists, "the folder already exists")
        } else {
            os_err(e)
        }
    })
}

/// Why an existing folder cannot be trusted as a quarantine.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AclProblem {
    #[error("it is owned by {0}, not by you or administrators")]
    ForeignOwner(String),
    #[error("its access list is inherited, so it can change when its parent changes")]
    Inherited,
    #[error("its access list lets {0} in")]
    ExtraAccess(String),
    #[error("its access list could not be read: {0}")]
    Unreadable(String),
}

/// Check that `dir` is owned by the person (or administrators) and that its access list is
/// protected and allows only the person, the system and administrators.
pub fn verify_owner_only(dir: &Path) -> Result<(), AclProblem> {
    let me = current_user_sid().map_err(|e| AclProblem::Unreadable(e.to_string()))?;
    let path = wide(dir.as_os_str());
    let mut owner = PSID::default();
    let mut dacl: *mut ACL = std::ptr::null_mut();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // SAFETY: out pointers are valid; the descriptor is freed below.
    let rc = unsafe {
        GetNamedSecurityInfoW(
            PCWSTR(path.as_ptr()),
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            Some(&mut owner),
            None,
            Some(&mut dacl),
            None,
            &mut sd,
        )
    };
    if rc.0 != 0 {
        return Err(AclProblem::Unreadable(format!("error {}", rc.0)));
    }
    let result = (|| {
        let owner_text = sid_text(owner).map_err(|e| AclProblem::Unreadable(e.to_string()))?;
        if owner_text != me && owner_text != ADMINISTRATORS && owner_text != SYSTEM {
            return Err(AclProblem::ForeignOwner(owner_text));
        }
        // The SDDL text of the descriptor shows the access list and whether it is protected.
        let mut text = PWSTR::null();
        // SAFETY: `sd` is a valid descriptor returned above; `text` receives a LocalAlloc'd string.
        unsafe {
            ConvertSecurityDescriptorToStringSecurityDescriptorW(
                sd,
                SDDL_REVISION_1,
                DACL_SECURITY_INFORMATION,
                &mut text,
                None,
            )
        }
        .map_err(|e| AclProblem::Unreadable(e.message()))?;
        // SAFETY: NUL-terminated wide string from the call above.
        let sddl = unsafe { text.to_string() }.unwrap_or_default();
        // SAFETY: allocated by the call above.
        unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
        check_sddl(&sddl, &me)
    })();
    // SAFETY: allocated by GetNamedSecurityInfoW.
    unsafe { LocalFree(Some(HLOCAL(sd.0))) };
    result
}

/// Judge a DACL given as SDDL text (`D:P(A;;FA;;;S-1-...)`). Separate so it can be tested
/// without creating real folders.
pub fn check_sddl(sddl: &str, me: &str) -> Result<(), AclProblem> {
    let dacl = sddl.strip_prefix("D:").unwrap_or(sddl);
    let flags_end = dacl.find('(').unwrap_or(dacl.len());
    let (flags, aces) = dacl.split_at(flags_end);
    if !flags.contains('P') {
        return Err(AclProblem::Inherited);
    }
    for ace in aces.split('(').filter(|a| !a.is_empty()) {
        let ace = ace.trim_end_matches(')');
        let parts: Vec<&str> = ace.split(';').collect();
        if parts.len() < 6 {
            return Err(AclProblem::Unreadable(format!("unexpected entry {ace}")));
        }
        // Only a plain deny entry is known to narrow access. Any other kind of entry (allow,
        // object, audit, conditional) is read as a grant, so an unfamiliar one is refused rather
        // than passed.
        if parts[0] == "D" {
            continue;
        }
        let who = match parts[5] {
            "SY" => SYSTEM.to_owned(),
            "BA" => ADMINISTRATORS.to_owned(),
            "OW" => me.to_owned(),
            other if other.starts_with("S-") => other.to_owned(),
            other => resolve_alias(other).unwrap_or_else(|| other.to_owned()),
        };
        let who = who.as_str();
        if who != me && who != SYSTEM && who != ADMINISTRATORS {
            return Err(AclProblem::ExtraAccess(parts[5].to_owned()));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ME: &str = "S-1-5-21-1-2-3-1001";

    #[test]
    fn what_we_create_passes_what_we_check() {
        assert!(check_sddl(&owner_only_sddl(ME), ME).is_ok());
        assert!(check_sddl("D:PAI(A;OICI;FA;;;S-1-5-21-1-2-3-1001)(A;OICI;FA;;;SY)", ME).is_ok());
    }

    #[test]
    fn inherited_lists_are_refused() {
        assert_eq!(
            check_sddl("D:AI(A;OICI;FA;;;SY)", ME),
            Err(AclProblem::Inherited)
        );
    }

    #[test]
    fn everyone_and_other_users_are_refused() {
        for who in ["WD", "BU", "AU", "S-1-5-21-9-9-9-1002", "IU"] {
            let s = format!("D:P(A;OICI;FA;;;{ME})(A;OICI;FA;;;{who})");
            assert!(
                matches!(check_sddl(&s, ME), Err(AclProblem::ExtraAccess(_))),
                "{who}"
            );
        }
    }

    #[test]
    fn unfamiliar_entry_kinds_are_refused_not_passed() {
        for kind in ["OA", "XA", "AU", "ZA"] {
            let s = format!("D:P(A;OICI;FA;;;{ME})({kind};OICI;FA;;;BU)");
            assert!(check_sddl(&s, ME).is_err(), "{kind}");
        }
    }

    #[test]
    fn the_built_in_administrator_alias_is_recognised_as_that_account() {
        // CI runs as this account, and Windows writes its SID as `LA`.
        let Some(la) = resolve_alias("LA") else {
            return;
        };
        assert!(la.ends_with("-500"), "{la}");
        let s = "D:P(A;OICI;FA;;;LA)(A;OICI;FA;;;SY)";
        assert!(check_sddl(s, &la).is_ok());
        assert!(
            check_sddl(&s, ME).is_err(),
            "someone else's account is not the built-in one"
        );
    }

    #[test]
    fn deny_entries_do_not_count_as_access() {
        let s = format!("D:P(D;OICI;FA;;;BU)(A;OICI;FA;;;{ME})");
        assert!(check_sddl(&s, ME).is_ok());
    }
}
