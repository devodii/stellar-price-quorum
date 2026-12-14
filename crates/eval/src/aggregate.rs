use crate::classify::Reading;
use quorum_types::{Outcome, Policy, Status, BPS_SCALE, MAX_SOURCES};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Consensus {
    pub price: i128,
    pub timestamp: u64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Aggregate {
    pub consensus: Option<Consensus>,
    pub outcome: Outcome,
    pub healthy: u32,
    pub spread_bps: Option<i128>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct TooManyReadings;

impl Aggregate {
    const fn withheld(outcome: Outcome, healthy: u32, spread_bps: Option<i128>) -> Aggregate {
        Aggregate {
            consensus: None,
            outcome,
            healthy,
            spread_bps,
        }
    }
}

fn spread_bps(min: i128, max: i128) -> Option<i128> {
    let scaled = max.checked_sub(min)?.checked_mul(i128::from(BPS_SCALE))?;
    Some(scaled / min)
}

fn middle(sorted: &[i128]) -> i128 {
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        sorted[mid - 1] + (sorted[mid] - sorted[mid - 1]) / 2
    }
}

pub fn aggregate(
    policy: Policy,
    min_sources: u32,
    max_deviation_bps: u32,
    readings: &[Reading],
) -> Result<Aggregate, TooManyReadings> {
    if readings.len() > MAX_SOURCES as usize {
        return Err(TooManyReadings);
    }
    let mut prices = [0i128; MAX_SOURCES as usize];
    let mut count = 0;
    let mut first = None;
    let mut oldest = u64::MAX;
    for reading in readings.iter().filter(|r| r.status == Status::Ok) {
        first.get_or_insert(Consensus {
            price: reading.price,
            timestamp: reading.timestamp,
        });
        prices[count] = reading.price;
        count += 1;
        oldest = oldest.min(reading.timestamp);
    }
    let healthy = count as u32;
    if count == 0 || healthy < min_sources {
        return Ok(Aggregate::withheld(Outcome::Insufficient, healthy, None));
    }
    if policy == Policy::FirstHealthy {
        return Ok(Aggregate {
            consensus: first,
            outcome: Outcome::Ok,
            healthy,
            spread_bps: None,
        });
    }
    let sorted = &mut prices[..count];
    sorted.sort_unstable();
    let spread = spread_bps(sorted[0], sorted[count - 1]);
    if spread.is_none_or(|s| s > i128::from(max_deviation_bps)) {
        return Ok(Aggregate::withheld(Outcome::Diverged, healthy, spread));
    }
    Ok(Aggregate {
        consensus: Some(Consensus {
            price: middle(sorted),
            timestamp: oldest,
        }),
        outcome: Outcome::Ok,
        healthy,
        spread_bps: spread,
    })
}
