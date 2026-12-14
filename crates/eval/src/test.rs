extern crate std;

use super::*;
use quorum_sep40::{Asset, PriceData};
use quorum_types::{AssetConfig, Policy, RouterError, Source, SourceReading, Status};
use serde::Deserialize;
use soroban_sdk::{testutils::Address as _, vec, Address, Env, Symbol, Vec};
use std::{string::String, vec::Vec as StdVec};

fn reading(env: &Env, status: Status, price: i128, timestamp: u64) -> SourceReading {
    SourceReading {
        oracle: Address::generate(env),
        status,
        price,
        timestamp,
    }
}

fn source(env: &Env, oracle: &Address, key: &str) -> Source {
    Source {
        oracle: oracle.clone(),
        asset: Asset::Other(Symbol::new(env, key)),
        decimals: 14,
    }
}

fn config(sources: Vec<Source>) -> AssetConfig {
    AssetConfig {
        sources,
        min_sources: 1,
        max_age: 300,
        max_deviation_bps: 100,
        policy: Policy::Median,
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
fn classify_applies_checks_in_order() {
    assert_eq!(
        classify(0, 990, 14, 14, 1000, 300),
        (Status::NonPositive, 0)
    );
    assert_eq!(
        classify(-1, 5000, 14, 14, 1000, 300),
        (Status::NonPositive, 0)
    );
    assert_eq!(classify(10, 1061, 14, 14, 1000, 300), (Status::Future, 0));
    assert_eq!(classify(10, 1060, 14, 14, 1000, 300), (Status::Ok, 10));
    assert_eq!(classify(10, 700, 14, 14, 1000, 300), (Status::Ok, 10));
    assert_eq!(classify(10, 699, 14, 14, 1000, 300), (Status::Stale, 0));
    assert_eq!(classify(10, 1000, 14, 14, 1000, 300), (Status::Ok, 10));
    assert_eq!(
        classify(5, 990, 18, 14, 1000, 300),
        (Status::NonPositive, 0)
    );
    assert_eq!(
        classify(i128::MAX, 990, 0, 14, 1000, 300),
        (Status::Failed, 0)
    );
    assert_eq!(
        classify(25_140_000, 990, 8, 14, 1000, 300),
        (Status::Ok, 25_140_000_000_000)
    );
    assert_eq!(
        classify(10, u64::MAX, 14, 14, 1000, 300),
        (Status::Future, 0)
    );
    assert_eq!(
        classify(10, u64::MAX, 14, 14, u64::MAX, 300),
        (Status::Ok, 10)
    );
}

#[test]
fn evaluate_with_no_healthy_readings_is_insufficient_even_for_min_zero() {
    let env = Env::default();
    let readings = vec![&env, reading(&env, Status::Stale, 0, 1)];
    assert_eq!(
        evaluate(Policy::Median, 0, 100, &readings),
        (None, Outcome::Insufficient)
    );
    let empty: Vec<SourceReading> = Vec::new(&env);
    assert_eq!(
        evaluate(Policy::FirstHealthy, 1, 100, &empty),
        (None, Outcome::Insufficient)
    );
}

#[test]
fn evaluate_reports_the_outcome_that_caused_none() {
    let env = Env::default();
    let diverged = vec![
        &env,
        reading(&env, Status::Ok, 100, 1),
        reading(&env, Status::Ok, 1000, 1),
    ];
    assert_eq!(
        evaluate(Policy::Median, 2, 100, &diverged),
        (None, Outcome::Diverged)
    );
    assert_eq!(
        evaluate(Policy::Median, 3, 100, &diverged),
        (None, Outcome::Insufficient)
    );
    let first = evaluate(Policy::FirstHealthy, 1, 100, &diverged).0.unwrap();
    assert_eq!(
        first,
        PriceData {
            price: 100,
            timestamp: 1
        }
    );
}

#[test]
fn validate_config_accepts_a_good_config_and_names_each_rejection() {
    let env = Env::default();
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let good = config(vec![&env, source(&env, &a, "XLM"), source(&env, &b, "XLM")]);
    assert_eq!(validate_config(&good), Ok(()));

    let mut c = good.clone();
    c.sources = Vec::new(&env);
    assert_eq!(validate_config(&c), Err(RouterError::InvalidConfig));

    let mut c = good.clone();
    c.sources = Vec::new(&env);
    for _ in 0..6 {
        c.sources
            .push_back(source(&env, &Address::generate(&env), "XLM"));
    }
    assert_eq!(validate_config(&c), Err(RouterError::TooManySources));

    for min in [0, 3] {
        let mut c = good.clone();
        c.min_sources = min;
        assert_eq!(validate_config(&c), Err(RouterError::InvalidConfig));
    }
    let mut c = good.clone();
    c.max_age = 0;
    assert_eq!(validate_config(&c), Err(RouterError::InvalidConfig));
    for bps in [0, 10_001] {
        let mut c = good.clone();
        c.max_deviation_bps = bps;
        assert_eq!(validate_config(&c), Err(RouterError::InvalidConfig));
    }
    let mut c = good.clone();
    c.max_deviation_bps = 10_000;
    assert_eq!(validate_config(&c), Ok(()));

    let dup = config(vec![&env, source(&env, &a, "XLM"), source(&env, &a, "XLM")]);
    assert_eq!(validate_config(&dup), Err(RouterError::DuplicateSource));
    let other_key = config(vec![
        &env,
        source(&env, &a, "XLM"),
        source(&env, &a, "USDC"),
    ]);
    assert_eq!(validate_config(&other_key), Ok(()));
}

#[derive(Deserialize)]
struct VectorSource {
    decimals: u32,
    price: Option<String>,
    timestamp: u64,
    state: Option<String>,
}

#[derive(Deserialize)]
struct Expect {
    price: String,
    timestamp: u64,
}

#[derive(Deserialize)]
struct Vector {
    name: String,
    out_decimals: u32,
    now: u64,
    max_age: u64,
    min_sources: u32,
    max_deviation_bps: u32,
    policy: String,
    sources: StdVec<VectorSource>,
    expect: Option<Expect>,
    statuses: StdVec<String>,
}

fn status_name(s: Status) -> &'static str {
    match s {
        Status::Ok => "ok",
        Status::Stale => "stale",
        Status::Missing => "missing",
        Status::NonPositive => "non_positive",
        Status::Future => "future",
        Status::Failed => "failed",
    }
}

#[test]
fn every_shared_vector_passes() {
    let vectors: StdVec<Vector> =
        serde_json::from_str(include_str!("../../../fixtures/vectors.json")).unwrap();
    assert!(vectors.len() >= 12);
    for v in vectors {
        let env = Env::default();
        let mut readings = Vec::new(&env);
        for s in &v.sources {
            let r = match s.state.as_deref() {
                Some("missing") => reading(&env, Status::Missing, 0, 0),
                Some("broken") => reading(&env, Status::Failed, 0, 0),
                _ => {
                    let price: i128 = s.price.as_deref().unwrap().parse().unwrap();
                    let (status, normalised) = classify(
                        price,
                        s.timestamp,
                        s.decimals,
                        v.out_decimals,
                        v.now,
                        v.max_age,
                    );
                    reading(&env, status, normalised, s.timestamp)
                }
            };
            readings.push_back(r);
        }
        let policy = if v.policy == "median" {
            Policy::Median
        } else {
            Policy::FirstHealthy
        };
        let (got, _) = evaluate(policy, v.min_sources, v.max_deviation_bps, &readings);
        let want = v.expect.as_ref().map(|e| PriceData {
            price: e.price.parse().unwrap(),
            timestamp: e.timestamp,
        });
        assert_eq!(got, want, "vector {:?}", v.name);
        let statuses: StdVec<&str> = readings.iter().map(|r| status_name(r.status)).collect();
        assert_eq!(statuses, v.statuses, "statuses for vector {:?}", v.name);
    }
}
