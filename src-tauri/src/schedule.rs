//! Keeping the saved analysis fresh without being asked: an optional daily or weekly update.
//!
//! Off by default. It only runs while Sentinel is running, never starts a second analysis while
//! one is going, backs off for a day after a person cancels one, and runs its workers at
//! Windows' background priority so it does not slow down what they are doing.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db::{Db, now_ms};

const KEY_SCHEDULE: &str = "scan.schedule";
const KEY_LAST_ATTEMPT: &str = "scan.lastScheduledMs";
const KEY_LAST_CANCEL: &str = "scan.lastCancelMs";

const HOUR_MS: i64 = 3_600_000;
const DAY_MS: i64 = 24 * HOUR_MS;
/// After a person cancels an analysis, a scheduled one waits this long.
const CANCEL_BACKOFF_MS: i64 = DAY_MS;
pub(crate) const CHECK_EVERY: std::time::Duration = std::time::Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ScanSchedule {
    #[default]
    Off,
    Daily,
    Weekly,
}

impl ScanSchedule {
    fn period_ms(self) -> Option<i64> {
        match self {
            Self::Off => None,
            Self::Daily => Some(DAY_MS),
            Self::Weekly => Some(7 * DAY_MS),
        }
    }

    fn key(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Daily => "daily",
            Self::Weekly => "weekly",
        }
    }

    fn parse(v: Option<&str>) -> Self {
        match v {
            Some("daily") => Self::Daily,
            Some("weekly") => Self::Weekly,
            _ => Self::Off,
        }
    }
}

/// Whether a scheduled analysis should start now. `last_run_ms` is the later of the last saved
/// analysis and the last scheduled attempt, so a failing run is not retried every 15 minutes.
pub(crate) fn due(
    schedule: ScanSchedule,
    last_run_ms: Option<i64>,
    now_ms: i64,
    last_cancel_ms: Option<i64>,
    scan_running: bool,
) -> bool {
    let Some(period) = schedule.period_ms() else {
        return false;
    };
    if scan_running {
        return false;
    }
    // A clock that went backwards must not stall the schedule for ever, nor fire it in a loop.
    if last_cancel_ms.is_some_and(|c| c <= now_ms && now_ms - c < CANCEL_BACKOFF_MS) {
        return false;
    }
    match last_run_ms {
        None => true,
        Some(last) => last > now_ms || now_ms - last >= period,
    }
}

pub(crate) fn load(db: &Db) -> ScanSchedule {
    ScanSchedule::parse(db.lock().setting(KEY_SCHEDULE).ok().flatten().as_deref())
}

pub(crate) fn save(
    db: &Db,
    schedule: ScanSchedule,
) -> Result<(), crate::commands::error::CommandError> {
    db.lock().set_setting(KEY_SCHEDULE, schedule.key())?;
    Ok(())
}

fn read_ms(db: &Db, key: &str) -> Option<i64> {
    db.lock().setting(key).ok().flatten()?.parse().ok()
}

/// Remember that a person cancelled an analysis, so a scheduled one does not start right after.
pub(crate) fn note_cancel(db: &Db) {
    let _ = db
        .lock()
        .set_setting(KEY_LAST_CANCEL, &now_ms().to_string());
}

/// One check of the timer. Returns whether a scheduled analysis was started.
pub(crate) fn tick(db: &Db, now: i64, scan_running: bool, start: &mut dyn FnMut() -> bool) -> bool {
    let schedule = load(db);
    let last_saved = db
        .lock()
        .latest_scan()
        .ok()
        .flatten()
        .map(|s| s.finished_at_ms);
    let last_attempt = read_ms(db, KEY_LAST_ATTEMPT);
    let last = last_saved.into_iter().chain(last_attempt).max();
    if !due(
        schedule,
        last,
        now,
        read_ms(db, KEY_LAST_CANCEL),
        scan_running,
    ) {
        return false;
    }
    // Recorded first: a run that fails to start is not retried every quarter of an hour.
    let _ = db.lock().set_setting(KEY_LAST_ATTEMPT, &now.to_string());
    start()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    const NOW: i64 = 10 * DAY_MS;

    #[test]
    fn off_is_never_due() {
        assert!(!due(ScanSchedule::Off, None, NOW, None, false));
        assert!(!due(ScanSchedule::Off, Some(0), NOW, None, false));
    }

    #[test]
    fn daily_and_weekly_are_due_after_their_period() {
        assert!(!due(
            ScanSchedule::Daily,
            Some(NOW - DAY_MS + 1),
            NOW,
            None,
            false
        ));
        assert!(due(
            ScanSchedule::Daily,
            Some(NOW - DAY_MS),
            NOW,
            None,
            false
        ));
        assert!(!due(
            ScanSchedule::Weekly,
            Some(NOW - 6 * DAY_MS),
            NOW,
            None,
            false
        ));
        assert!(due(
            ScanSchedule::Weekly,
            Some(NOW - 7 * DAY_MS),
            NOW,
            None,
            false
        ));
        assert!(
            due(ScanSchedule::Daily, None, NOW, None, false),
            "never analysed yet"
        );
    }

    #[test]
    fn not_due_while_scan_running() {
        assert!(!due(ScanSchedule::Daily, None, NOW, None, true));
    }

    #[test]
    fn not_due_within_a_day_of_a_cancel_and_due_after() {
        let old = Some(NOW - 3 * DAY_MS);
        assert!(!due(
            ScanSchedule::Daily,
            old,
            NOW,
            Some(NOW - HOUR_MS),
            false
        ));
        assert!(due(
            ScanSchedule::Daily,
            old,
            NOW,
            Some(NOW - DAY_MS),
            false
        ));
    }

    #[test]
    fn a_clock_that_went_back_neither_stalls_nor_loops() {
        // The last run is "in the future": treat it as due, once. `tick` then records now.
        assert!(due(
            ScanSchedule::Daily,
            Some(NOW + 5 * DAY_MS),
            NOW,
            None,
            false
        ));
        // A cancel in the future does not block for ever.
        assert!(due(
            ScanSchedule::Daily,
            None,
            NOW,
            Some(NOW + 5 * DAY_MS),
            false
        ));
    }

    #[test]
    fn the_choice_is_kept_and_unknown_values_mean_off() {
        let db = Db::in_memory();
        assert_eq!(load(&db), ScanSchedule::Off);
        save(&db, ScanSchedule::Weekly).unwrap();
        assert_eq!(load(&db), ScanSchedule::Weekly);
        db.lock().set_setting(KEY_SCHEDULE, "hourly").unwrap();
        assert_eq!(load(&db), ScanSchedule::Off);
    }

    #[test]
    fn a_tick_starts_once_and_does_not_retry_at_once_when_it_fails() {
        let db = Db::in_memory();
        save(&db, ScanSchedule::Daily).unwrap();
        let mut starts = 0;
        assert!(tick(&db, NOW, false, &mut || {
            starts += 1;
            true
        }));
        // Even if the start failed, the next check a quarter of an hour later does nothing.
        assert!(!tick(&db, NOW + 15 * 60_000, false, &mut || {
            starts += 1;
            true
        }));
        assert_eq!(starts, 1);
        assert!(tick(&db, NOW + DAY_MS, false, &mut || {
            starts += 1;
            true
        }));
        assert_eq!(starts, 2);
    }

    #[test]
    fn a_cancel_is_remembered() {
        let db = Db::in_memory();
        save(&db, ScanSchedule::Daily).unwrap();
        db.lock()
            .set_setting(KEY_LAST_CANCEL, &(NOW - HOUR_MS).to_string())
            .unwrap();
        assert!(!tick(&db, NOW, false, &mut || true));
    }
}
