//! When to warn that a drive is low on space.
//!
//! Pure decision logic, kept apart from the notification and the timer so it can be tested.
//! One warning per low spell: a drive that stays low is not announced again every check, and
//! it is only announced again after it has clearly recovered (the margin stops a drive
//! hovering around the threshold from warning over and over).

use std::collections::{HashMap, HashSet, VecDeque};

use sentinel_scanner::drives::{Drive, DriveKind, DriveStatus, LOW_SPACE_PERCENT};

/// The default warning threshold, as a percentage of the drive that is still free.
pub(crate) const DEFAULT_FREE_PERCENT: u8 = LOW_SPACE_PERCENT as u8;
/// How far above the threshold a drive must climb to count as recovered.
const RECOVERY_MARGIN: u64 = 3;
/// A growth alert needs at least this much time between its first and last sample.
const MIN_SPAN_MS: i64 = 6 * 3_600_000;
/// Samples older than this are forgotten.
const WINDOW_MS: i64 = 24 * 3_600_000;
/// A drive is filling "fast" when it would be full within this long at the current rate.
const HORIZON_HOURS: f64 = 72.0;
/// Once warned, a drive must be this far from full (in hours) before it may warn again.
const RESET_HOURS: f64 = 96.0;

/// What the person chose for alerts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Rules {
    /// Warn when this percentage of the drive or less is free (1 to 50).
    pub free_percent: u8,
    /// Also warn when a drive is using at least this many GB a day and would be full within
    /// 72 hours. `None` leaves the growth alert off.
    pub growth_gb_per_day: Option<u32>,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            free_percent: DEFAULT_FREE_PERCENT,
            growth_gb_per_day: None,
        }
    }
}

impl Rules {
    pub(crate) fn clamped(free_percent: u8, growth_gb_per_day: Option<u32>) -> Self {
        Self {
            free_percent: free_percent.clamp(1, 50),
            growth_gb_per_day: growth_gb_per_day.map(|g| g.clamp(1, 10_000)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AlertKind {
    LowFree,
    FastGrowth,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Warning {
    pub root: String,
    pub free_bytes: u64,
    pub total_bytes: u64,
    pub kind: AlertKind,
    /// For a growth alert: about how many days until the drive is full at the current rate.
    pub days_left: Option<u32>,
}

#[derive(Default)]
pub(crate) struct LowSpaceTracker {
    warned: HashSet<String>,
    growth_warned: HashSet<String>,
    samples: HashMap<String, VecDeque<(i64, u64)>>,
}

/// Bytes per millisecond a drive has been losing over the recent samples, if there is enough
/// to say. `None` for a span under six hours, or when free space did not fall.
fn drain_rate(samples: &VecDeque<(i64, u64)>) -> Option<f64> {
    let (t0, f0) = *samples.front()?;
    let (t1, f1) = *samples.back()?;
    if t1 - t0 < MIN_SPAN_MS || f1 >= f0 {
        return None;
    }
    Some((f0 - f1) as f64 / (t1 - t0) as f64)
}

impl LowSpaceTracker {
    /// The drives that have just become low, with the default rules.
    #[cfg(test)]
    pub(crate) fn update(&mut self, drives: &[Drive]) -> Vec<Warning> {
        self.update_with(drives, 0, &Rules::default())
    }

    /// The drives that have just become low, or are filling fast. Only ready fixed drives are
    /// considered: removable, network and optical media come and go, and a full USB stick is not
    /// a problem with the computer. Each drive warns once per spell and again only after it has
    /// clearly recovered.
    pub(crate) fn update_with(
        &mut self,
        drives: &[Drive],
        now_ms: i64,
        rules: &Rules,
    ) -> Vec<Warning> {
        let recovered_at = u64::from(rules.free_percent) + RECOVERY_MARGIN;
        let mut out = Vec::new();
        for d in drives {
            let Some(space) = d.space else { continue };
            if d.kind != DriveKind::Fixed
                || d.status != DriveStatus::Ready
                || space.total_bytes == 0
            {
                continue;
            }
            let key = d.root.to_lowercase();
            let warning = |kind, days_left| Warning {
                root: d.root.clone(),
                free_bytes: space.free_bytes,
                total_bytes: space.total_bytes,
                kind,
                days_left,
            };
            let pct = |p: u64| u128::from(space.total_bytes) * u128::from(p);
            let low = u128::from(space.free_bytes) * 100 < pct(u64::from(rules.free_percent));
            if low {
                if self.warned.insert(key.clone()) {
                    out.push(warning(AlertKind::LowFree, None));
                }
            } else if u128::from(space.free_bytes) * 100 >= pct(recovered_at) {
                self.warned.remove(&key);
            }

            // Growth: how fast has free space been falling over the last day?
            let log = self.samples.entry(key.clone()).or_default();
            log.push_back((now_ms, space.free_bytes));
            while log.front().is_some_and(|(t, _)| now_ms - t > WINDOW_MS) {
                log.pop_front();
            }
            let Some(min_gb) = rules.growth_gb_per_day else {
                self.growth_warned.remove(&key);
                continue;
            };
            let rate = drain_rate(log);
            let per_day_gb = rate.map(|r| r * 86_400_000.0 / (1024.0 * 1024.0 * 1024.0));
            let hours_left = rate.map(|r| space.free_bytes as f64 / r / 3_600_000.0);
            let fast = matches!((per_day_gb, hours_left),
                (Some(g), Some(h)) if g >= f64::from(min_gb) && h <= HORIZON_HOURS);
            if fast {
                if self.growth_warned.insert(key) {
                    let days = hours_left.map_or(1, |h| (h / 24.0).ceil().max(1.0) as u32);
                    out.push(warning(AlertKind::FastGrowth, Some(days)));
                }
            } else if hours_left.is_none_or(|h| h > RESET_HOURS)
                || per_day_gb.is_none_or(|g| g < f64::from(min_gb) / 2.0)
            {
                self.growth_warned.remove(&key);
            }
        }
        out
    }
}

/// One periodic check: when alerts are on, announce drives that have just become low or are
/// filling fast.
///
/// While alerts are off the tracker is left alone, so turning them on while a drive is
/// already low warns once, as a person would expect.
pub(crate) fn check(
    enabled: bool,
    drives: &[Drive],
    now_ms: i64,
    rules: &Rules,
    tracker: &mut LowSpaceTracker,
    notify: &mut dyn FnMut(&str, &str),
) {
    if !enabled {
        return;
    }
    for w in tracker.update_with(drives, now_ms, rules) {
        let (title, body) = message(&w);
        notify(&title, &body);
    }
}

/// The notification text for a warning. Names no folder or file: only the drive and its space.
pub(crate) fn message(w: &Warning) -> (String, String) {
    let gb = |b: u64| format!("{:.1} GB", b as f64 / (1024.0 * 1024.0 * 1024.0));
    let drive = w.root.trim_end_matches('\\');
    match w.kind {
        AlertKind::LowFree => (
            format!("{drive} is low on space"),
            format!(
                "{} free of {}. Open Sentinel to see what is using it.",
                gb(w.free_bytes),
                gb(w.total_bytes)
            ),
        ),
        AlertKind::FastGrowth => (
            format!("{drive} is filling up quickly"),
            format!(
                "{} free of {}. At the current rate it could be full in about {} {}. Open Sentinel to see what grew.",
                gb(w.free_bytes),
                gb(w.total_bytes),
                w.days_left.unwrap_or(1),
                if w.days_left == Some(1) || w.days_left.is_none() {
                    "day"
                } else {
                    "days"
                }
            ),
        ),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use sentinel_scanner::drives::Space;

    use super::*;

    fn drive(root: &str, kind: DriveKind, free_pct: u64) -> Drive {
        Drive {
            root: root.into(),
            kind,
            label: None,
            file_system: Some("NTFS".into()),
            space: Some(Space::new(1000, free_pct * 10, free_pct * 10)),
            is_system: false,
            status: DriveStatus::Ready,
        }
    }

    #[test]
    fn warns_once_per_low_spell_and_again_only_after_a_clear_recovery() {
        let mut t = LowSpaceTracker::default();
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 50)]).is_empty());
        let first = t.update(&[drive(r"C:\", DriveKind::Fixed, 8)]);
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].root, r"C:\");
        // Still low, and dipping further: no repeat.
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 8)]).is_empty());
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 3)]).is_empty());
        // Hovering around the threshold is not a recovery.
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 11)]).is_empty());
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 9)]).is_empty());
        // A clear recovery, then low again: a new warning.
        assert!(t.update(&[drive(r"C:\", DriveKind::Fixed, 30)]).is_empty());
        assert_eq!(t.update(&[drive(r"C:\", DriveKind::Fixed, 5)]).len(), 1);
    }

    #[test]
    fn each_drive_has_its_own_spell_and_case_does_not_matter() {
        let mut t = LowSpaceTracker::default();
        let both = t.update(&[
            drive(r"C:\", DriveKind::Fixed, 5),
            drive(r"D:\", DriveKind::Fixed, 4),
        ]);
        assert_eq!(both.len(), 2);
        assert!(t.update(&[drive(r"c:\", DriveKind::Fixed, 5)]).is_empty());
    }

    #[test]
    fn only_ready_fixed_drives_with_a_measurement_are_considered() {
        let mut t = LowSpaceTracker::default();
        for kind in [
            DriveKind::Removable,
            DriveKind::Network,
            DriveKind::Optical,
            DriveKind::RamDisk,
        ] {
            assert!(t.update(&[drive(r"E:\", kind, 1)]).is_empty(), "{kind:?}");
        }
        let mut broken = drive(r"F:\", DriveKind::Fixed, 1);
        broken.status = DriveStatus::Error {
            message: "x".into(),
        };
        let mut unmeasured = drive(r"G:\", DriveKind::Fixed, 1);
        unmeasured.space = None;
        let mut empty = drive(r"H:\", DriveKind::Fixed, 1);
        empty.space = Some(Space::new(0, 0, 0));
        assert!(t.update(&[broken, unmeasured, empty]).is_empty());
    }

    #[test]
    fn nothing_is_announced_while_alerts_are_off_and_turning_them_on_warns_once() {
        let mut t = LowSpaceTracker::default();
        let low = [drive(r"C:\", DriveKind::Fixed, 4)];
        let sent = std::cell::RefCell::new(Vec::<String>::new());
        let mut notify = |title: &str, _: &str| sent.borrow_mut().push(title.to_owned());
        let rules = Rules::default();
        check(false, &low, 0, &rules, &mut t, &mut notify);
        check(false, &low, 0, &rules, &mut t, &mut notify);
        assert!(sent.borrow().is_empty());
        check(true, &low, 0, &rules, &mut t, &mut notify);
        check(true, &low, 0, &rules, &mut t, &mut notify);
        assert_eq!(*sent.borrow(), ["C: is low on space"]);
    }

    const HOUR: i64 = 3_600_000;
    const GB: u64 = 1024 * 1024 * 1024;

    fn with_free(free_gb: u64) -> Drive {
        let mut d = drive(r"C:\", DriveKind::Fixed, 50);
        d.space = Some(Space::new(1000 * GB, free_gb * GB, free_gb * GB));
        d
    }

    fn growth_rules() -> Rules {
        Rules::clamped(5, Some(20))
    }

    #[test]
    fn a_drive_losing_30_gb_a_day_with_two_days_left_warns_once() {
        let mut t = LowSpaceTracker::default();
        let r = growth_rules();
        // 60 GB free, falling about 30 GB a day: full in about two days.
        assert!(t.update_with(&[with_free(75)], 0, &r).is_empty());
        let w = t.update_with(&[with_free(71)], 3 * HOUR, &r);
        assert!(w.is_empty(), "the sample span is too short to say");
        let w = t.update_with(&[with_free(60)], 12 * HOUR, &r);
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].kind, AlertKind::FastGrowth);
        assert_eq!(w[0].days_left, Some(2));
        // Still filling: no repeat.
        assert!(t.update_with(&[with_free(52)], 18 * HOUR, &r).is_empty());
    }

    #[test]
    fn slow_loss_or_plenty_of_room_does_not_warn() {
        let r = growth_rules();
        let mut slow = LowSpaceTracker::default();
        slow.update_with(&[with_free(500)], 0, &r);
        assert!(
            slow.update_with(&[with_free(495)], 12 * HOUR, &r)
                .is_empty()
        );
        // 40 GB a day, but 900 GB free is three weeks away.
        let mut roomy = LowSpaceTracker::default();
        roomy.update_with(&[with_free(920)], 0, &r);
        assert!(
            roomy
                .update_with(&[with_free(900)], 12 * HOUR, &r)
                .is_empty()
        );
    }

    #[test]
    fn growth_alerts_are_off_unless_chosen_and_a_rising_drive_never_warns() {
        let mut off = LowSpaceTracker::default();
        let none = Rules::clamped(1, None);
        off.update_with(&[with_free(100)], 0, &none);
        assert!(
            off.update_with(&[with_free(40)], 12 * HOUR, &none)
                .is_empty()
        );
        let mut up = LowSpaceTracker::default();
        up.update_with(&[with_free(60)], 0, &growth_rules());
        assert!(
            up.update_with(&[with_free(90)], 12 * HOUR, &growth_rules())
                .is_empty()
        );
    }

    #[test]
    fn the_threshold_is_the_one_the_person_chose_and_is_clamped() {
        let mut t = LowSpaceTracker::default();
        let r = Rules::clamped(20, None);
        assert_eq!(
            t.update_with(&[drive(r"C:\", DriveKind::Fixed, 15)], 0, &r)
                .len(),
            1
        );
        assert_eq!(
            Rules::clamped(0, Some(0)),
            Rules {
                free_percent: 1,
                growth_gb_per_day: Some(1)
            }
        );
        assert_eq!(Rules::clamped(99, None).free_percent, 50);
    }

    #[test]
    fn the_growth_message_names_only_the_drive_and_its_space() {
        let (title, body) = message(&Warning {
            root: r"C:\".into(),
            free_bytes: 60 * GB,
            total_bytes: 1000 * GB,
            kind: AlertKind::FastGrowth,
            days_left: Some(2),
        });
        assert_eq!(title, "C: is filling up quickly");
        assert!(body.starts_with("60.0 GB free of 1000.0 GB."));
        assert!(body.contains("about 2 days"));
        assert!(!body.contains('\\'));
    }

    #[test]
    fn the_message_names_only_the_drive_and_its_space() {
        let (title, body) = message(&Warning {
            root: r"C:\".into(),
            free_bytes: 5 * 1024 * 1024 * 1024,
            total_bytes: 100 * 1024 * 1024 * 1024,
            kind: AlertKind::LowFree,
            days_left: None,
        });
        assert_eq!(title, "C: is low on space");
        assert_eq!(
            body,
            "5.0 GB free of 100.0 GB. Open Sentinel to see what is using it."
        );
    }
}
