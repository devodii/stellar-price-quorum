use crate::normalize::normalize;
use quorum_types::{Status, FUTURE_TOLERANCE};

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
    const fn rejected(status: Status, timestamp: u64) -> Reading {
        Reading {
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
