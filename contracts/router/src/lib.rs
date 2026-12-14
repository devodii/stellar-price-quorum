#![no_std]

mod adapt;

use adapt::{read_all, summarise};
use quorum_eval::{normalize, validate_config};
use quorum_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};
use soroban_sdk::{contract, contractevent, contractimpl, contracttype, Address, Env, Vec};

pub use quorum_types::*;

const TTL_THRESHOLD: u32 = 17_280 * 7;
const TTL_EXTEND_TO: u32 = 17_280 * 30;

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Base,
    Decimals,
    Resolution,
    Assets,
    Config(Asset),
}

#[contractevent(topics = ["quorum", "diverged"], data_format = "single-value")]
pub struct Diverged {
    #[topic]
    pub asset: Asset,
    pub readings: Vec<SourceReading>,
}

#[contractevent(topics = ["quorum", "insuff"], data_format = "single-value")]
pub struct Insufficient {
    #[topic]
    pub asset: Asset,
    pub readings: Vec<SourceReading>,
}

#[contract]
pub struct Router;

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&Key::Admin).unwrap()
}

fn router_decimals(env: &Env) -> u32 {
    env.storage().instance().get(&Key::Decimals).unwrap()
}

fn assets_list(env: &Env) -> Vec<Asset> {
    env.storage()
        .instance()
        .get(&Key::Assets)
        .unwrap_or_else(|| Vec::new(env))
}

fn load_config(env: &Env, asset: &Asset) -> Option<AssetConfig> {
    env.storage().persistent().get(&Key::Config(asset.clone()))
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump_config(env: &Env, asset: &Asset) {
    env.storage().persistent().extend_ttl(
        &Key::Config(asset.clone()),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
}

fn emit_outcome(env: &Env, asset: &Asset, outcome: Outcome, readings: Vec<SourceReading>) {
    let asset = asset.clone();
    match outcome {
        Outcome::Ok => {}
        Outcome::Insufficient => Insufficient { asset, readings }.publish(env),
        Outcome::Diverged => Diverged { asset, readings }.publish(env),
    }
}

fn probe_source(env: &Env, src: &Source, base: &Asset) -> Result<u32, RouterError> {
    let client = PriceFeedClient::new(env, &src.oracle);
    let decimals = match client.try_decimals() {
        Ok(Ok(d)) => d,
        _ => return Err(RouterError::SourceUnreachable),
    };
    match client.try_base() {
        Ok(Ok(b)) if b == *base => Ok(decimals),
        Ok(Ok(_)) => Err(RouterError::BaseMismatch),
        _ => Err(RouterError::SourceUnreachable),
    }
}

fn first_source<'a>(env: &'a Env, asset: &Asset) -> Option<(PriceFeedClient<'a>, Source)> {
    let source = load_config(env, asset)?.sources.get(0)?;
    Some((PriceFeedClient::new(env, &source.oracle), source))
}

#[contractimpl]
impl Router {
    pub fn __constructor(env: Env, admin: Address, base: Asset, decimals: u32, resolution: u32) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Base, &base);
        s.set(&Key::Decimals, &decimals);
        s.set(&Key::Resolution, &resolution);
        s.set(&Key::Assets, &Vec::<Asset>::new(&env));
        bump_instance(&env);
    }

    pub fn set_asset(env: Env, asset: Asset, config: AssetConfig) -> Result<(), RouterError> {
        admin(&env).require_auth();
        let same_source = |i: usize, j: usize| {
            let (a, b) = (
                config.sources.get(i as u32).unwrap(),
                config.sources.get(j as u32).unwrap(),
            );
            a.oracle == b.oracle && a.asset == b.asset
        };
        validate_config(
            config.sources.len() as usize,
            config.min_sources,
            config.max_age,
            config.max_deviation_bps,
            same_source,
        )?;
        let base: Asset = env.storage().instance().get(&Key::Base).unwrap();
        let mut sources = Vec::new(&env);
        for src in config.sources.iter() {
            let decimals = probe_source(&env, &src, &base)?;
            sources.push_back(Source { decimals, ..src });
        }
        let stored = AssetConfig { sources, ..config };
        env.storage()
            .persistent()
            .set(&Key::Config(asset.clone()), &stored);
        let mut list = assets_list(&env);
        if !list.contains(&asset) {
            list.push_back(asset.clone());
            env.storage().instance().set(&Key::Assets, &list);
        }
        bump_config(&env, &asset);
        bump_instance(&env);
        Ok(())
    }

    pub fn remove_asset(env: Env, asset: Asset) {
        admin(&env).require_auth();
        env.storage()
            .persistent()
            .remove(&Key::Config(asset.clone()));
        let mut kept = Vec::new(&env);
        for a in assets_list(&env).iter().filter(|a| *a != asset) {
            kept.push_back(a);
        }
        env.storage().instance().set(&Key::Assets, &kept);
        bump_instance(&env);
    }

    pub fn set_admin(env: Env, new_admin: Address) {
        admin(&env).require_auth();
        env.storage().instance().set(&Key::Admin, &new_admin);
        bump_instance(&env);
    }

    pub fn config(env: Env, asset: Asset) -> Option<AssetConfig> {
        load_config(&env, &asset)
    }

    pub fn sources_status(env: Env, asset: Asset) -> Result<Vec<SourceReading>, RouterError> {
        let config = load_config(&env, &asset).ok_or(RouterError::AssetNotConfigured)?;
        Ok(read_all(&env, &config, router_decimals(&env)))
    }

    pub fn report(env: Env, asset: Asset) -> Result<Vec<SourceReading>, RouterError> {
        let config = load_config(&env, &asset).ok_or(RouterError::AssetNotConfigured)?;
        let readings = read_all(&env, &config, router_decimals(&env));
        let summary = summarise(&env, &config, &readings);
        emit_outcome(&env, &asset, summary.outcome, readings.clone());
        Ok(readings)
    }

    pub fn extend_ttl(env: Env) {
        bump_instance(&env);
        for asset in assets_list(&env).iter() {
            bump_config(&env, &asset);
        }
    }
}

#[contractimpl]
impl PriceFeedTrait for Router {
    fn base(env: Env) -> Asset {
        env.storage().instance().get(&Key::Base).unwrap()
    }

    fn assets(env: Env) -> Vec<Asset> {
        assets_list(&env)
    }

    fn decimals(env: Env) -> u32 {
        router_decimals(&env)
    }

    fn resolution(env: Env) -> u32 {
        env.storage().instance().get(&Key::Resolution).unwrap()
    }

    /// Passes through to the first configured source without any cross-check.
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let (client, source) = first_source(&env, &asset)?;
        let Ok(Ok(Some(data))) = client.try_price(&source.asset, &timestamp) else {
            return None;
        };
        let price = normalize(data.price, source.decimals, router_decimals(&env))?;
        Some(PriceData {
            price,
            timestamp: data.timestamp,
        })
    }

    /// Passes through to the first configured source without any cross-check.
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let (client, source) = first_source(&env, &asset)?;
        let Ok(Ok(Some(list))) = client.try_prices(&source.asset, &records) else {
            return None;
        };
        let decimals = router_decimals(&env);
        let mut out = Vec::new(&env);
        for data in list.iter() {
            out.push_back(PriceData {
                price: normalize(data.price, source.decimals, decimals)?,
                timestamp: data.timestamp,
            });
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let config = load_config(&env, &asset)?;
        let readings = read_all(&env, &config, router_decimals(&env));
        let summary = summarise(&env, &config, &readings);
        emit_outcome(&env, &asset, summary.outcome, readings);
        summary.consensus.map(|c| PriceData {
            price: c.price,
            timestamp: c.timestamp,
        })
    }
}

#[cfg(test)]
mod test;
