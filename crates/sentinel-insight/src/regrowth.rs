use serde::Serialize;
use ts_rs::TS;

use crate::{MIN_REGROWTH_POINTS, MIN_REGROWTH_SPAN_MS, REGROWTH_POINTS};

/// A folder's size in one complete analysis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Point {
    pub at_ms: i64,
    pub bytes: u64,
}

/// When something was cleaned from a folder, so the drop it caused is not read as a trend.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CleanupMark {
    pub at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Regrowth {
    #[ts(type = "number")]
    pub bytes_per_week: u64,
    /// How many analyses the rate is based on.
    pub basis: u32,
}

const WEEK_MS: f64 = 7.0 * 24.0 * 60.0 * 60.0 * 1000.0;

/// The rate at which a folder grows back, as a least-squares line over the last
/// [`REGROWTH_POINTS`] analyses *since the most recent cleanup*.
///
/// `None` when there are fewer than [`MIN_REGROWTH_POINTS`] analyses in that stretch, when they
/// span less than three days, or when the line does not rise. A rate from two points, or from
/// analyses minutes apart, would be noise stated as fact.
pub fn regrowth(series: &[Point], cleanups: &[CleanupMark]) -> Option<Regrowth> {
    let mut pts: Vec<Point> = series.to_vec();
    pts.sort_by_key(|p| p.at_ms);
    let start = pts.len().saturating_sub(REGROWTH_POINTS);
    let mut pts = pts.split_off(start);
    // A cleanup between two analyses explains the drop between them: start fresh after it.
    let fresh = pts
        .windows(2)
        .enumerate()
        .filter(|(_, w)| {
            cleanups
                .iter()
                .any(|c| c.at_ms > w[0].at_ms && c.at_ms <= w[1].at_ms)
        })
        .map(|(i, _)| i + 1)
        .next_back();
    if let Some(i) = fresh {
        pts.drain(..i);
    }
    if pts.len() < MIN_REGROWTH_POINTS {
        return None;
    }
    let span = pts.last()?.at_ms - pts.first()?.at_ms;
    if span < MIN_REGROWTH_SPAN_MS {
        return None;
    }
    let n = pts.len() as f64;
    let t0 = pts[0].at_ms as f64;
    let xs: Vec<f64> = pts.iter().map(|p| p.at_ms as f64 - t0).collect();
    let ys: Vec<f64> = pts.iter().map(|p| p.bytes as f64).collect();
    let (mx, my) = (xs.iter().sum::<f64>() / n, ys.iter().sum::<f64>() / n);
    let sxx: f64 = xs.iter().map(|x| (x - mx).powi(2)).sum();
    if sxx == 0.0 {
        return None;
    }
    let sxy: f64 = xs.iter().zip(&ys).map(|(x, y)| (x - mx) * (y - my)).sum();
    let slope_per_ms = sxy / sxx;
    if slope_per_ms <= 0.0 {
        return None;
    }
    Some(Regrowth {
        bytes_per_week: (slope_per_ms * WEEK_MS).round() as u64,
        basis: u32::try_from(pts.len()).unwrap_or(u32::MAX),
    })
}
