use crate::types::{AssetConfig, Policy, SourceReading, Status};
use crate::MAX_SOURCES;
use quorum_sep40::PriceData;
use soroban_sdk::Vec;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Ok,
    Insufficient,
    Diverged,
}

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

pub fn evaluate(cfg: &AssetConfig, readings: &Vec<SourceReading>) -> (Option<PriceData>, Outcome) {
    let mut prices = [0i128; MAX_SOURCES as usize];
    let mut count = 0usize;
    let mut oldest = u64::MAX;
    let mut first: Option<PriceData> = None;
    for r in readings.iter() {
        if r.status != Status::Ok {
            continue;
        }
        if first.is_none() {
            first = Some(PriceData {
                price: r.price,
                timestamp: r.timestamp,
            });
        }
        prices[count] = r.price;
        count += 1;
        oldest = oldest.min(r.timestamp);
    }
    if (count as u32) < cfg.min_sources {
        return (None, Outcome::Insufficient);
    }
    if cfg.policy == Policy::FirstHealthy {
        return (first, Outcome::Ok);
    }
    let healthy = &mut prices[..count];
    healthy.sort_unstable();
    let (min, max) = (healthy[0], healthy[count - 1]);
    let deviation = max
        .checked_sub(min)
        .and_then(|spread| spread.checked_mul(10_000))
        .map(|scaled| scaled / min);
    match deviation {
        Some(d) if d <= cfg.max_deviation_bps as i128 => {}
        _ => return (None, Outcome::Diverged),
    }
    let mid = count / 2;
    let price = if count % 2 == 1 {
        healthy[mid]
    } else {
        healthy[mid - 1] + (healthy[mid] - healthy[mid - 1]) / 2
    };
    (
        Some(PriceData {
            price,
            timestamp: oldest,
        }),
        Outcome::Ok,
    )
}
