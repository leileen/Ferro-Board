//! Hybrid Logical Clock (HLC) for deterministic distributed ordering.
//!
//! Format: `"{:013}-{:04x}-{}"` (`physical_ms`, `logical_counter`, `device_id`).
//! String order matches exact tuple order `(physical_ms, logical_counter, device_id)`.

use std::cmp::Ordering;
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::error::CoreError;

/// Maximum allowable clock skew ahead of the receiving node's wall clock (5 minutes).
pub const MAX_CLOCK_DRIFT_MS: u64 = 5 * 60 * 1000;

const MAX_COUNTER: u16 = u16::MAX;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HlcTimestamp {
    pub physical_ms: u64,
    pub logical_counter: u16,
    pub device_id: String,
}

impl Ord for HlcTimestamp {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.physical_ms, self.logical_counter, self.device_id.as_str()).cmp(&(
            other.physical_ms,
            other.logical_counter,
            other.device_id.as_str(),
        ))
    }
}

impl PartialOrd for HlcTimestamp {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl HlcTimestamp {
    pub fn new(physical_ms: u64, logical_counter: u16, device_id: impl Into<String>) -> Self {
        Self {
            physical_ms,
            logical_counter,
            device_id: device_id.into(),
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        let mut parts = raw.trim().splitn(3, '-');
        let wall_str = parts.next()?;
        let counter_str = parts.next()?;
        let device_id = parts.next()?;
        if wall_str.len() != 13 || counter_str.len() != 4 || device_id.is_empty() {
            return None;
        }
        if !device_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return None;
        }
        let physical_ms = wall_str.parse::<u64>().ok()?;
        let logical_counter = u16::from_str_radix(counter_str, 16).ok()?;
        Some(Self {
            physical_ms,
            logical_counter,
            device_id: device_id.to_string(),
        })
    }
}

impl fmt::Display for HlcTimestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{:013}-{:04x}-{}",
            self.physical_ms, self.logical_counter, self.device_id
        )
    }
}

/// Stateless HLC transition helpers.
pub struct HlcClock;

impl HlcClock {
    /// Generates a strictly monotonic timestamp for a local event.
    pub fn tick(last: Option<&HlcTimestamp>, now_ms: u64, device_id: &str) -> HlcTimestamp {
        match last {
            Some(prev) if prev.physical_ms >= now_ms => {
                Self::advance(prev.physical_ms, prev.logical_counter, device_id)
            }
            _ => HlcTimestamp::new(now_ms, 0, device_id),
        }
    }

    /// Merges a remote HLC with the local clock, rejecting peers ahead by more than `MAX_CLOCK_DRIFT_MS`.
    pub fn receive(
        last: Option<&HlcTimestamp>,
        remote: &HlcTimestamp,
        now_ms: u64,
        device_id: &str,
    ) -> Result<HlcTimestamp, CoreError> {
        if remote.physical_ms > now_ms.saturating_add(MAX_CLOCK_DRIFT_MS) {
            return Err(CoreError::invalid(format!(
                "Remote HLC from device '{}' exceeds max clock drift ({} ms > {} ms limit).",
                remote.device_id,
                remote.physical_ms.saturating_sub(now_ms),
                MAX_CLOCK_DRIFT_MS
            )));
        }

        let latest = match last {
            Some(prev) if (prev.physical_ms, prev.logical_counter) > (remote.physical_ms, remote.logical_counter) => {
                prev
            }
            _ => remote,
        };

        if latest.physical_ms >= now_ms {
            Ok(Self::advance(latest.physical_ms, latest.logical_counter, device_id))
        } else {
            Ok(HlcTimestamp::new(now_ms, 0, device_id))
        }
    }

    /// Deterministic comparison of two encoded HLC strings by `(physical_ms, logical_counter, device_id)`.
    pub fn compare_str(a: &str, b: &str) -> Ordering {
        match (HlcTimestamp::parse(a), HlcTimestamp::parse(b)) {
            (Some(ta), Some(tb)) => ta.cmp(&tb),
            _ => a.cmp(b),
        }
    }

    fn advance(physical_ms: u64, logical_counter: u16, device_id: &str) -> HlcTimestamp {
        if logical_counter >= MAX_COUNTER {
            HlcTimestamp::new(physical_ms.saturating_add(1), 0, device_id)
        } else {
            HlcTimestamp::new(physical_ms, logical_counter + 1, device_id)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hlc_round_trip_and_deterministic_tie_break() {
        let a = HlcTimestamp::new(1_765_551_234_567, 1, "dev-a");
        let b = HlcTimestamp::new(1_765_551_234_567, 1, "dev-b");
        let c = HlcTimestamp::new(1_765_551_234_567, 2, "dev-a");
        let d = HlcTimestamp::new(1_765_551_234_568, 0, "dev-0");

        let s_a = a.to_string();
        assert_eq!(s_a, "1765551234567-0001-dev-a");
        assert_eq!(HlcTimestamp::parse(&s_a), Some(a.clone()));
        assert!(a < b);
        assert!(b < c);
        assert!(c < d);
        assert!(a.to_string() < b.to_string());
        assert!(b.to_string() < c.to_string());
        assert!(c.to_string() < d.to_string());
        assert_eq!(HlcClock::compare_str(&a.to_string(), &b.to_string()), Ordering::Less);
    }

    #[test]
    fn hlc_monotonic_across_backward_wall_clock_and_rollover() {
        let t1 = HlcClock::tick(None, 10_000, "pc");
        assert_eq!(t1, HlcTimestamp::new(10_000, 0, "pc"));
        let t2 = HlcClock::tick(Some(&t1), 5_000, "pc");
        assert_eq!(t2, HlcTimestamp::new(10_000, 1, "pc"));
        let t3 = HlcClock::tick(Some(&HlcTimestamp::new(10_000, u16::MAX, "pc")), 10_000, "pc");
        assert_eq!(t3, HlcTimestamp::new(10_001, 0, "pc"));
    }

    #[test]
    fn hlc_rejects_excessive_clock_drift() {
        let now = 1_700_000_000_000;
        let ok_remote = HlcTimestamp::new(now + MAX_CLOCK_DRIFT_MS, 0, "phone");
        let merged = HlcClock::receive(None, &ok_remote, now, "pc").unwrap();
        assert!(merged > ok_remote);

        let bad_remote = HlcTimestamp::new(now + MAX_CLOCK_DRIFT_MS + 1, 0, "bad-phone");
        let err = HlcClock::receive(None, &bad_remote, now, "pc").unwrap_err();
        assert!(err.to_string().contains("max clock drift"), "{err}");
    }
}
