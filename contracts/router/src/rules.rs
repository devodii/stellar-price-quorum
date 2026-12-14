use quorum_types::{
    Outcome, Policy, RouterError, Status, BPS_SCALE, FUTURE_TOLERANCE, MAX_SOURCES,
};

pub fn normalize(price: i128, from: u32, to: u32) -> Option<i128> {
    if from == to {
        return Some(price);
    }
    let factor = 10i128.checked_pow(from.abs_diff(to))?;
    if to > from {
        price.checked_mul(factor)
    } else {
        Some(price / factor)
    }
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Read {
    Price {
        price: i128,
        timestamp: u64,
        decimals: u32,
    },
    Missing,
    Broken,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Reading {
    pub status: Status,
    pub price: i128,
    pub timestamp: u64,
}

impl Reading {
    const fn rejected(status: Status, timestamp: u64) -> Self {
        Self {
            status,
            price: 0,
            timestamp,
        }
    }
}

pub fn classify(read: Read, out_decimals: u32, now: u64, max_age: u64) -> Reading {
    let Read::Price {
        price,
        timestamp,
        decimals,
    } = read
    else {
        let status = if read == Read::Missing {
            Status::Missing
        } else {
            Status::Failed
        };
        return Reading::rejected(status, 0);
    };
    if price <= 0 {
        return Reading::rejected(Status::NonPositive, timestamp);
    }
    if timestamp > now.saturating_add(FUTURE_TOLERANCE) {
        return Reading::rejected(Status::Future, timestamp);
    }
    if now > timestamp && now - timestamp > max_age {
        return Reading::rejected(Status::Stale, timestamp);
    }
    match normalize(price, decimals, out_decimals) {
        None => Reading::rejected(Status::Failed, timestamp),
        Some(scaled) if scaled <= 0 => Reading::rejected(Status::NonPositive, timestamp),
        Some(scaled) => Reading {
            status: Status::Ok,
            price: scaled,
            timestamp,
        },
    }
}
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
    const fn withheld(outcome: Outcome, healthy: u32, spread_bps: Option<i128>) -> Self {
        Self {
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
    let mut healthy = 0u32;
    let mut first = None;
    let mut oldest = u64::MAX;
    for reading in readings.iter().filter(|r| r.status == Status::Ok) {
        first.get_or_insert(Consensus {
            price: reading.price,
            timestamp: reading.timestamp,
        });
        prices[healthy as usize] = reading.price;
        healthy += 1;
        oldest = oldest.min(reading.timestamp);
    }
    if healthy == 0 || healthy < min_sources {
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
    let sorted = &mut prices[..healthy as usize];
    sorted.sort_unstable();
    let spread = spread_bps(sorted[0], sorted[sorted.len() - 1]);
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
pub fn validate_config(
    sources: usize,
    min_sources: u32,
    max_age: u64,
    max_deviation_bps: u32,
    is_duplicate: impl Fn(usize, usize) -> bool,
) -> Result<(), RouterError> {
    if sources == 0 {
        return Err(RouterError::InvalidConfig);
    }
    if sources > MAX_SOURCES as usize {
        return Err(RouterError::TooManySources);
    }
    let sensible = (1..=sources).contains(&(min_sources as usize))
        && max_age > 0
        && (1..=BPS_SCALE).contains(&max_deviation_bps);
    if !sensible {
        return Err(RouterError::InvalidConfig);
    }
    let any_duplicate = (0..sources).any(|i| (i + 1..sources).any(|j| is_duplicate(i, j)));
    if any_duplicate {
        return Err(RouterError::DuplicateSource);
    }
    Ok(())
}

#[cfg(test)]
mod test;
