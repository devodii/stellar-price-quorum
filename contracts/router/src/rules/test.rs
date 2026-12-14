extern crate std;

use super::*;

fn price(price: i128, timestamp: u64, decimals: u32) -> Read {
    Read::Price {
        price,
        timestamp,
        decimals,
    }
}

fn ok(price: i128, timestamp: u64) -> Reading {
    Reading {
        status: Status::Ok,
        price,
        timestamp,
    }
}
#[test]
fn classify_applies_checks_in_order() {
    let at = |p, t, d| classify(price(p, t, d), 14, 1000, 300);
    assert_eq!(at(0, 990, 14).status, Status::NonPositive);
    assert_eq!(at(-1, 5000, 14).status, Status::NonPositive);
    assert_eq!(at(10, 1061, 14).status, Status::Future);
    assert_eq!(at(10, 1060, 14).status, Status::Ok);
    assert_eq!(at(10, 700, 14).status, Status::Ok);
    assert_eq!(at(10, 699, 14).status, Status::Stale);
    assert_eq!(at(10, 1000, 14).status, Status::Ok);
    assert_eq!(at(5, 990, 18).status, Status::NonPositive);
    assert_eq!(at(i128::MAX, 990, 0).status, Status::Failed);
    assert_eq!(at(25_140_000, 990, 8), ok(25_140_000_000_000, 990));
}

#[test]
fn aggregate_treats_the_threshold_as_inclusive() {
    let readings = [ok(100, 1), ok(101, 1)];
    assert_eq!(
        aggregate(Policy::Median, 2, 100, &readings)
            .unwrap()
            .outcome,
        Outcome::Ok
    );
    assert_eq!(
        aggregate(Policy::Median, 2, 99, &readings).unwrap().outcome,
        Outcome::Diverged
    );
}

#[test]
fn aggregate_fails_closed_when_the_spread_overflows() {
    let readings = [ok(10i128.pow(36), 1), ok(2 * 10i128.pow(36), 1)];
    let result = aggregate(Policy::Median, 2, 10_000, &readings).unwrap();
    assert_eq!(
        (result.outcome, result.spread_bps),
        (Outcome::Diverged, None)
    );
}

fn config(sources: usize, min: u32, age: u64, bps: u32) -> Result<(), RouterError> {
    validate_config(sources, min, age, bps, |_, _| false)
}

#[test]
fn validate_config_names_each_rejection() {
    assert_eq!(config(2, 1, 300, 100), Ok(()));
    assert_eq!(config(0, 1, 300, 100), Err(RouterError::InvalidConfig));
    assert_eq!(config(6, 1, 300, 100), Err(RouterError::TooManySources));
    assert_eq!(config(2, 0, 300, 100), Err(RouterError::InvalidConfig));
    assert_eq!(config(2, 3, 300, 100), Err(RouterError::InvalidConfig));
    assert_eq!(config(2, 1, 0, 100), Err(RouterError::InvalidConfig));
    assert_eq!(config(2, 1, 300, 0), Err(RouterError::InvalidConfig));
    assert_eq!(config(2, 1, 300, 10_001), Err(RouterError::InvalidConfig));
    assert_eq!(config(2, 1, 300, 10_000), Ok(()));
}
