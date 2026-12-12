//! Small user preferences. Everything here is off until a person turns it on.
//!
//! Two are kept in the local database. `start_with_windows` is not: the registry's Run entry is
//! the source of truth for it (a person can also remove it in Windows' Startup apps list), so it
//! is read from there by the command layer.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::commands::error::CommandError;
use crate::db::Db;

const KEY_LOW_SPACE_ALERTS: &str = "notify.lowSpace";
const KEY_RUN_IN_BACKGROUND: &str = "background.run";
const KEY_IDLE_DAYS: &str = "cleanup.idleDays";
const KEY_ALERT_FREE: &str = "notify.freePercent";
const KEY_ALERT_GROWTH: &str = "notify.growthGbPerDay";

/// Default idle period before a project's build output may be cleaned, in days.
pub const DEFAULT_IDLE_DAYS: u32 = 90;
pub const MAX_IDLE_DAYS: u32 = 365;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Preferences {
    /// Show a Windows notification when a drive becomes low on space (while Sentinel runs).
    pub low_space_alerts: bool,
    /// Keep running in the notification area: closing the window hides it instead of quitting.
    pub run_in_background: bool,
    /// Start Sentinel, hidden in the notification area, when this person signs in. Needs
    /// `run_in_background`, so Sentinel can never start with no way to open it.
    pub start_with_windows: bool,
    /// How many days a project must be idle before its build output may be cleaned (1 to 365).
    pub idle_days: u32,
    /// Warn when this percentage of a drive or less is free (1 to 50).
    pub alert_free_percent: u8,
    /// Also warn when a drive is using at least this many GB a day and would be full within
    /// three days. `None` leaves that alert off.
    pub alert_growth_gb_per_day: Option<u32>,
    /// Update the saved analysis on its own, while Sentinel is running. Off by default.
    pub scan_schedule: crate::schedule::ScanSchedule,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            low_space_alerts: false,
            run_in_background: false,
            start_with_windows: false,
            idle_days: DEFAULT_IDLE_DAYS,
            alert_free_percent: crate::lowspace::DEFAULT_FREE_PERCENT,
            alert_growth_gb_per_day: None,
            scan_schedule: crate::schedule::ScanSchedule::Off,
        }
    }
}

impl Preferences {
    /// The combination that is actually allowed: starting at sign-in needs background mode.
    pub fn normalized(mut self) -> Self {
        if !self.run_in_background {
            self.start_with_windows = false;
        }
        self.idle_days = self.idle_days.clamp(1, MAX_IDLE_DAYS);
        self.alert_free_percent = self.alert_free_percent.clamp(1, 50);
        self.alert_growth_gb_per_day = self.alert_growth_gb_per_day.map(|g| g.clamp(1, 10_000));
        self
    }
}

/// The stored preferences. `start_with_windows` is always false here; see the module note.
pub(crate) fn load(db: &Db) -> Result<Preferences, CommandError> {
    // Read before taking the lock: `Db` is not re-entrant.
    let scan_schedule = crate::schedule::load(db);
    let store = db.lock();
    let on =
        |key| -> Result<bool, CommandError> { Ok(store.setting(key)?.as_deref() == Some("true")) };
    Ok(Preferences {
        low_space_alerts: on(KEY_LOW_SPACE_ALERTS)?,
        run_in_background: on(KEY_RUN_IN_BACKGROUND)?,
        start_with_windows: false,
        idle_days: parse_idle(store.setting(KEY_IDLE_DAYS)?),
        alert_free_percent: store
            .setting(KEY_ALERT_FREE)?
            .and_then(|v| v.parse::<u8>().ok())
            .map_or(crate::lowspace::DEFAULT_FREE_PERCENT, |p| p.clamp(1, 50)),
        alert_growth_gb_per_day: store
            .setting(KEY_ALERT_GROWTH)?
            .and_then(|v| v.parse::<u32>().ok())
            .map(|g| g.clamp(1, 10_000)),
        scan_schedule,
    })
}

fn parse_idle(v: Option<String>) -> u32 {
    v.and_then(|v| v.parse::<u32>().ok())
        .map_or(DEFAULT_IDLE_DAYS, |d| d.clamp(1, MAX_IDLE_DAYS))
}

/// The idle period the person chose, or the default if none is saved or it is unreadable.
pub(crate) fn idle_days(db: &Db) -> u32 {
    parse_idle(db.lock().setting(KEY_IDLE_DAYS).ok().flatten())
}

pub(crate) fn save(db: &Db, prefs: Preferences) -> Result<(), CommandError> {
    let text = |b: bool| if b { "true" } else { "false" };
    // The schedule has its own lock, so it goes first; a failure then changes nothing else.
    crate::schedule::save(db, prefs.scan_schedule)?;
    let store = db.lock();
    store.set_setting(KEY_LOW_SPACE_ALERTS, text(prefs.low_space_alerts))?;
    store.set_setting(KEY_RUN_IN_BACKGROUND, text(prefs.run_in_background))?;
    store.set_setting(
        KEY_IDLE_DAYS,
        &prefs.idle_days.clamp(1, MAX_IDLE_DAYS).to_string(),
    )?;
    store.set_setting(
        KEY_ALERT_FREE,
        &prefs.alert_free_percent.clamp(1, 50).to_string(),
    )?;
    // An empty value means the growth alert is off.
    store.set_setting(
        KEY_ALERT_GROWTH,
        &prefs
            .alert_growth_gb_per_day
            .map_or_else(String::new, |g| g.clamp(1, 10_000).to_string()),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn everything_is_off_by_default_and_changes_are_kept() {
        let db = Db::in_memory();
        assert_eq!(load(&db).unwrap(), Preferences::default());
        save(
            &db,
            Preferences {
                low_space_alerts: true,
                run_in_background: true,
                start_with_windows: true,
                idle_days: 30,
                ..Preferences::default()
            },
        )
        .unwrap();
        let p = load(&db).unwrap();
        assert_eq!(p.idle_days, 30);
        assert!(p.low_space_alerts && p.run_in_background);
        assert!(
            !p.start_with_windows,
            "that one lives in the registry, not here"
        );
        save(&db, Preferences::default()).unwrap();
        assert_eq!(load(&db).unwrap(), Preferences::default());
    }

    #[test]
    fn idle_days_is_clamped_to_1_and_365_and_defaults_to_90() {
        let db = Db::in_memory();
        assert_eq!(idle_days(&db), 90);
        let mut p = Preferences {
            idle_days: 0,
            ..Preferences::default()
        };
        assert_eq!(p.normalized().idle_days, 1);
        p.idle_days = 9_999;
        assert_eq!(p.normalized().idle_days, 365);
        save(
            &db,
            Preferences {
                idle_days: 9_999,
                ..Preferences::default()
            },
        )
        .unwrap();
        assert_eq!(idle_days(&db), 365);
    }

    #[test]
    fn starting_at_sign_in_is_only_allowed_with_background_mode() {
        let wants = Preferences {
            low_space_alerts: false,
            run_in_background: false,
            start_with_windows: true,
            idle_days: 90,
            ..Preferences::default()
        };
        assert!(!wants.normalized().start_with_windows);
        let ok = Preferences {
            run_in_background: true,
            ..wants
        };
        assert!(ok.normalized().start_with_windows);
    }
}
