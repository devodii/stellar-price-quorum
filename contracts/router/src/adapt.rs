use crate::rules::{aggregate, classify, Aggregate, Read, Reading};
use quorum_sep40::PriceFeedClient;
use quorum_types::{AssetConfig, RouterError, SourceReading, Status, MAX_SOURCES};
use soroban_sdk::{panic_with_error, Env, Vec};

fn fetch(env: &Env, source: &quorum_types::Source) -> Read {
    let client = PriceFeedClient::new(env, &source.oracle);
    match client.try_lastprice(&source.asset) {
        Ok(Ok(Some(data))) => Read::Price {
            price: data.price,
            timestamp: data.timestamp,
            decimals: source.decimals,
        },
        Ok(Ok(None)) => Read::Missing,
        _ => Read::Broken,
    }
}

pub fn read_all(env: &Env, config: &AssetConfig, out_decimals: u32) -> Vec<SourceReading> {
    let now = env.ledger().timestamp();
    let mut readings = Vec::new(env);
    for source in config.sources.iter() {
        let judged = classify(fetch(env, &source), out_decimals, now, config.max_age);
        readings.push_back(SourceReading {
            oracle: source.oracle,
            status: judged.status,
            price: judged.price,
            timestamp: judged.timestamp,
        });
    }
    readings
}

pub fn summarise(env: &Env, config: &AssetConfig, readings: &Vec<SourceReading>) -> Aggregate {
    let blank = Reading {
        status: Status::Missing,
        price: 0,
        timestamp: 0,
    };
    let mut plain = [blank; MAX_SOURCES as usize];
    let mut count = 0;
    for reading in readings.iter() {
        plain[count] = Reading {
            status: reading.status,
            price: reading.price,
            timestamp: reading.timestamp,
        };
        count += 1;
    }
    aggregate(
        config.policy,
        config.min_sources,
        config.max_deviation_bps,
        &plain[..count],
    )
    .unwrap_or_else(|_| panic_with_error!(env, RouterError::TooManySources))
}
