//! Shared engine: the settings, activity log, cleanup types and cleanup execution that both the
//! Sentinel window and the `sentinel` command use, so there is one safety path.

pub mod audit;
pub mod cache_roots;
pub mod db;
pub mod error;
pub mod guard;
pub mod lowspace;
pub mod ops;
pub mod plugins;
pub mod prefs;
pub mod recovery;
pub mod schedule;
