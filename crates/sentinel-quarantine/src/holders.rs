//! Which programs are holding an item open, by name, so "it is in use" can say by what.
//!
//! This uses the Windows Restart Manager, which only reports application names. Nothing is
//! stopped, closed or signalled. Any failure gives an empty list, and the caller falls back to
//! the plain wording.

use std::path::Path;

/// Files registered for a folder: enough to find a program holding something inside it.
const MAX_FILES: usize = 200;
const MAX_DEPTH: usize = 6;

fn files_under(path: &Path, out: &mut Vec<std::path::PathBuf>, depth: usize) {
    if out.len() >= MAX_FILES {
        return;
    }
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    if meta.file_type().is_symlink() {
        return;
    }
    if meta.is_file() {
        out.push(path.to_path_buf());
    } else if meta.is_dir() && depth < MAX_DEPTH {
        let Ok(rd) = std::fs::read_dir(path) else {
            return;
        };
        for e in rd.flatten() {
            files_under(&e.path(), out, depth + 1);
        }
    }
}

/// Names of the applications that have `path` (or, for a folder, a file inside it) open.
/// Empty when none is found or the lookup fails.
#[cfg(windows)]
pub fn holders(path: &Path) -> Vec<String> {
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
    use windows::Win32::System::RestartManager::{
        CCH_RM_SESSION_KEY, RM_PROCESS_INFO, RmEndSession, RmGetList, RmRegisterResources,
        RmStartSession,
    };
    use windows::core::{PCWSTR, PWSTR};

    let mut files = Vec::new();
    files_under(path, &mut files, 0);
    if files.is_empty() {
        return vec![];
    }
    let wide: Vec<Vec<u16>> = files
        .iter()
        .map(|f| {
            f.as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect()
        })
        .collect();
    let ptrs: Vec<PCWSTR> = wide.iter().map(|w| PCWSTR(w.as_ptr())).collect();

    let mut session = 0_u32;
    let mut key = [0_u16; CCH_RM_SESSION_KEY as usize + 1];
    // SAFETY: `key` has room for the session key the API writes; `session` is a valid out pointer.
    let started = unsafe { RmStartSession(&mut session, Some(0), PWSTR(key.as_mut_ptr())) };
    if started != ERROR_SUCCESS {
        return vec![];
    }
    let mut names: Vec<String> = Vec::new();
    // SAFETY: `ptrs` points at NUL-terminated UTF-16 strings that outlive the call; the session is
    // open; `RmEndSession` below runs on every path after a successful start.
    unsafe {
        if RmRegisterResources(session, Some(&ptrs), None, None) == ERROR_SUCCESS {
            let mut needed = 0_u32;
            let mut have = 0_u32;
            let mut reasons = 0_u32;
            let first = RmGetList(session, &mut needed, &mut have, None, &mut reasons);
            if (first == ERROR_MORE_DATA || first == ERROR_SUCCESS) && needed > 0 {
                let mut info = vec![RM_PROCESS_INFO::default(); needed as usize];
                have = needed;
                let second = RmGetList(
                    session,
                    &mut needed,
                    &mut have,
                    Some(info.as_mut_ptr()),
                    &mut reasons,
                );
                if second == ERROR_SUCCESS {
                    for p in info.iter().take(have as usize) {
                        let end = p
                            .strAppName
                            .iter()
                            .position(|c| *c == 0)
                            .unwrap_or(p.strAppName.len());
                        let name = String::from_utf16_lossy(&p.strAppName[..end]);
                        if !name.is_empty() && !names.contains(&name) {
                            names.push(name);
                        }
                    }
                }
            }
        }
        let _ = RmEndSession(session);
    }
    names.truncate(5);
    names
}

#[cfg(not(windows))]
pub fn holders(_path: &Path) -> Vec<String> {
    vec![]
}

/// "it is in use by another program", or naming the programs when they are known.
pub fn in_use_reason(path: &Path) -> String {
    let names = holders(path);
    if names.is_empty() {
        "it is in use by another program".to_owned()
    } else {
        format!("it is in use by {}", names.join(", "))
    }
}
