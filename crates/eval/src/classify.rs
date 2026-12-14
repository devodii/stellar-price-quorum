use crate::normalize::normalize;
use quorum_types::{Status, FUTURE_TOLERANCE};

pub fn classify(
    price: i128,
    timestamp: u64,
    source_decimals: u32,
    out_decimals: u32,
    now: u64,
    max_age: u64,
) -> (Status, i128) {
    if price <= 0 {
        return (Status::NonPositive, 0);
    }
    if timestamp > now.saturating_add(FUTURE_TOLERANCE) {
        return (Status::Future, 0);
    }
    if now > timestamp && now - timestamp > max_age {
        return (Status::Stale, 0);
    }
    match normalize(price, source_decimals, out_decimals) {
        None => (Status::Failed, 0),
        Some(p) if p <= 0 => (Status::NonPositive, 0),
        Some(p) => (Status::Ok, p),
    }
}
