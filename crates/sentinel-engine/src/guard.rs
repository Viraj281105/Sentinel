//! One change at a time, across the Sentinel window and the `sentinel` command.
//!
//! Moving, deleting and restoring run while holding this guard, so two programs of the same
//! person cannot change the same folders at once. It is a named mutex in the person's own
//! session, so nobody else can take it or see it.

use std::time::Duration;

/// Held while something is being changed. Released when dropped, on the thread that took it.
pub struct MutationGuard {
    #[cfg(windows)]
    handle: windows::Win32::Foundation::HANDLE,
}

/// Another change was running and did not finish in time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("another cleanup is running in Sentinel; try again when it has finished")]
pub struct Busy;

/// How long a change waits for another one before it reports busy.
pub const DEFAULT_WAIT: Duration = Duration::from_secs(30);

#[cfg(windows)]
impl MutationGuard {
    pub fn acquire(timeout: Duration) -> Result<Self, Busy> {
        use windows::Win32::Foundation::{CloseHandle, WAIT_ABANDONED, WAIT_OBJECT_0};
        use windows::Win32::System::Threading::{CreateMutexW, WaitForSingleObject};
        use windows::core::w;
        // SAFETY: the name is a NUL-terminated literal; the handle is closed below on failure
        // and in `Drop` on success.
        unsafe {
            let handle =
                CreateMutexW(None, false, w!("Local\\SentinelMutation")).map_err(|_| Busy)?;
            let ms = u32::try_from(timeout.as_millis()).unwrap_or(u32::MAX);
            let r = WaitForSingleObject(handle, ms);
            if r == WAIT_OBJECT_0 || r == WAIT_ABANDONED {
                Ok(Self { handle })
            } else {
                let _ = CloseHandle(handle);
                Err(Busy)
            }
        }
    }
}

#[cfg(windows)]
impl Drop for MutationGuard {
    fn drop(&mut self) {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::ReleaseMutex;
        // SAFETY: the handle is a mutex this thread owns.
        unsafe {
            let _ = ReleaseMutex(self.handle);
            let _ = CloseHandle(self.handle);
        }
    }
}

#[cfg(not(windows))]
impl MutationGuard {
    pub fn acquire(_timeout: Duration) -> Result<Self, Busy> {
        Ok(Self {})
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn second_mutation_waits_then_reports_busy() {
        let first = MutationGuard::acquire(Duration::from_secs(5)).unwrap();
        // Another thread cannot take it while the first is held.
        let t = std::thread::spawn(|| MutationGuard::acquire(Duration::from_millis(150)).err());
        assert_eq!(t.join().unwrap(), Some(Busy));
        drop(first);
        // Free again once released.
        assert!(MutationGuard::acquire(Duration::from_secs(5)).is_ok());
    }
}
