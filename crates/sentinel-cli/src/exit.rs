//! Exit codes, fixed so scripts can rely on them.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    /// Done.
    Ok = 0,
    /// Ran fine and found nothing to do.
    NothingToDo = 1,
    /// The command line was wrong.
    Usage = 2,
    /// A check failed or a safety rule refused (for example a broken audit log).
    Refused = 3,
    /// Only part of it was done.
    Partial = 4,
    /// The database could not be opened, or something else holds it.
    Busy = 5,
    /// A bug in Sentinel.
    Internal = 10,
}

impl Exit {
    pub fn code(self) -> i32 {
        self as i32
    }
}
