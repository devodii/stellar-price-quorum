extern crate std;

use super::*;
use quorum_types::{Outcome, Policy, RouterError, Status};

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

fn rejected(status: Status) -> Reading {
    Reading {
        status,
        price: 0,
        timestamp: 1,
    }
}

#[test]
fn normalize_scales_up_down_and_detects_overflow() {
    assert_eq!(normalize(7, 14, 14), Some(7));
    assert_eq!(normalize(25_140_000, 8, 14), Some(25_140_000_000_000));
    assert_eq!(
        normalize(251_234_567_890_123_456, 18, 14),
        Some(25_123_456_789_012)
    );
    assert_eq!(normalize(5, 18, 14), Some(0));
    assert_eq!(normalize(i128::MAX, 0, 1), None);
    assert_eq!(normalize(1, 0, 39), None);
    assert_eq!(normalize(1, 39, 0), None);
    assert_eq!(normalize(i128::MAX, 0, 0), Some(i128::MAX));
}

#[test]
fn classify_without_a_price_ignores_every_other_rule() {
    assert_eq!(
        classify(Read::Missing, 14, 1000, 300).status,
        Status::Missing
    );
    assert_eq!(classify(Read::Broken, 14, 1000, 300).status, Status::Failed);
    assert_eq!(classify(Read::Broken, 14, 1000, 300).timestamp, 0);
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
fn classify_keeps_the_timestamp_of_a_rejected_price() {
    let reading = classify(price(10, 699, 14), 14, 1000, 300);
    assert_eq!((reading.price, reading.timestamp), (0, 699));
}

#[test]
fn classify_does_not_overflow_near_the_end_of_time() {
    assert_eq!(
        classify(price(10, u64::MAX, 14), 14, 1000, 300).status,
        Status::Future
    );
    assert_eq!(
        classify(price(10, u64::MAX, 14), 14, u64::MAX, 300).status,
        Status::Ok
    );
}

#[test]
fn aggregate_with_nothing_healthy_is_insufficient() {
    let none = aggregate(Policy::Median, 1, 100, &[rejected(Status::Stale)]).unwrap();
    assert_eq!(none.outcome, Outcome::Insufficient);
    assert_eq!(
        (none.healthy, none.consensus, none.spread_bps),
        (0, None, None)
    );
    assert_eq!(
        aggregate(Policy::Median, 1, 100, &[]).unwrap().outcome,
        Outcome::Insufficient
    );
    assert_eq!(
        aggregate(Policy::Median, 0, 100, &[rejected(Status::Stale)])
            .unwrap()
            .outcome,
        Outcome::Insufficient
    );
}

#[test]
fn aggregate_names_the_reason_it_withheld_a_price() {
    let apart = [ok(100, 1), ok(1000, 1)];
    let diverged = aggregate(Policy::Median, 2, 100, &apart).unwrap();
    assert_eq!(diverged.outcome, Outcome::Diverged);
    assert_eq!(diverged.spread_bps, Some(90_000));
    let few = aggregate(Policy::Median, 3, 100, &apart).unwrap();
    assert_eq!(few.outcome, Outcome::Insufficient);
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

#[test]
fn aggregate_uses_the_middle_and_the_oldest_timestamp() {
    let odd = [ok(130, 9), ok(110, 8), ok(120, 7)];
    let result = aggregate(Policy::Median, 1, 5000, &odd).unwrap();
    assert_eq!(
        result.consensus,
        Some(Consensus {
            price: 120,
            timestamp: 7
        })
    );
    let even = [ok(3, 5), ok(4, 6)];
    let result = aggregate(Policy::Median, 1, 5000, &even).unwrap();
    assert_eq!(
        result.consensus,
        Some(Consensus {
            price: 3,
            timestamp: 5
        })
    );
}

#[test]
fn aggregate_first_healthy_skips_rejected_readings_and_ignores_spread() {
    let readings = [rejected(Status::Stale), ok(100, 5), ok(900, 6)];
    let result = aggregate(Policy::FirstHealthy, 1, 1, &readings).unwrap();
    assert_eq!(
        result.consensus,
        Some(Consensus {
            price: 100,
            timestamp: 5
        })
    );
    assert_eq!((result.healthy, result.spread_bps), (2, None));
}

#[test]
fn aggregate_refuses_more_readings_than_a_router_can_hold() {
    let readings = [ok(1, 1); 6];
    assert_eq!(
        aggregate(Policy::Median, 1, 100, &readings),
        Err(TooManyReadings)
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

#[test]
fn validate_config_reports_a_duplicate_only_for_a_pair_of_sources() {
    let same = |i: usize, j: usize| (i, j) == (0, 2);
    assert_eq!(
        validate_config(3, 1, 300, 100, same),
        Err(RouterError::DuplicateSource)
    );
    assert_eq!(validate_config(2, 1, 300, 100, same), Ok(()));
}
