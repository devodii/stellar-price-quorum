#![no_std]

mod eval;
mod types;

use eval::{evaluate, normalize, Outcome};
use quorum_sep40::{Asset, PriceData, PriceFeedClient, PriceFeedTrait};
use soroban_sdk::{contract, contractevent, contractimpl, contracttype, Address, Env, Vec};
pub use types::{AssetConfig, Policy, RouterError, Source, SourceReading, Status};

pub const MAX_SOURCES: u32 = 5;
pub const FUTURE_TOLERANCE: u64 = 60;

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

fn read_source(
    env: &Env,
    now: u64,
    cfg: &AssetConfig,
    src: &Source,
    out_decimals: u32,
) -> SourceReading {
    let reading = |status: Status, price: i128, timestamp: u64| SourceReading {
        oracle: src.oracle.clone(),
        status,
        price,
        timestamp,
    };
    let fetched = PriceFeedClient::new(env, &src.oracle).try_lastprice(&src.asset);
    let data = match fetched {
        Ok(Ok(Some(data))) => data,
        Ok(Ok(None)) => return reading(Status::Missing, 0, 0),
        _ => return reading(Status::Failed, 0, 0),
    };
    if data.price <= 0 {
        return reading(Status::NonPositive, 0, data.timestamp);
    }
    if data.timestamp > now.saturating_add(FUTURE_TOLERANCE) {
        return reading(Status::Future, 0, data.timestamp);
    }
    if now > data.timestamp && now - data.timestamp > cfg.max_age {
        return reading(Status::Stale, 0, data.timestamp);
    }
    match normalize(data.price, src.decimals, out_decimals) {
        None => reading(Status::Failed, 0, data.timestamp),
        Some(p) if p <= 0 => reading(Status::NonPositive, 0, data.timestamp),
        Some(p) => reading(Status::Ok, p, data.timestamp),
    }
}

fn read_all(env: &Env, cfg: &AssetConfig) -> Vec<SourceReading> {
    let now = env.ledger().timestamp();
    let decimals = router_decimals(env);
    let mut out = Vec::new(env);
    for src in cfg.sources.iter() {
        out.push_back(read_source(env, now, cfg, &src, decimals));
    }
    out
}

fn resolve(env: &Env, asset: &Asset, emit: bool) -> Option<PriceData> {
    let cfg = load_config(env, asset)?;
    let readings = read_all(env, &cfg);
    let (result, outcome) = evaluate(&cfg, &readings);
    if emit {
        match outcome {
            Outcome::Insufficient => Insufficient {
                asset: asset.clone(),
                readings,
            }
            .publish(env),
            Outcome::Diverged => Diverged {
                asset: asset.clone(),
                readings,
            }
            .publish(env),
            Outcome::Ok => {}
        }
    }
    result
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

fn first_source_client<'a>(env: &'a Env, asset: &Asset) -> Option<(PriceFeedClient<'a>, Source)> {
    let cfg = load_config(env, asset)?;
    let src = cfg.sources.get(0)?;
    Some((PriceFeedClient::new(env, &src.oracle), src))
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
        let count = config.sources.len();
        if count == 0 {
            return Err(RouterError::InvalidConfig);
        }
        if count > MAX_SOURCES {
            return Err(RouterError::TooManySources);
        }
        if config.min_sources < 1
            || config.min_sources > count
            || config.max_age == 0
            || config.max_deviation_bps < 1
            || config.max_deviation_bps > 10_000
        {
            return Err(RouterError::InvalidConfig);
        }
        for i in 0..count {
            let a = config.sources.get(i).unwrap();
            for j in (i + 1)..count {
                let b = config.sources.get(j).unwrap();
                if a.oracle == b.oracle && a.asset == b.asset {
                    return Err(RouterError::DuplicateSource);
                }
            }
        }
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
        for a in assets_list(&env).iter() {
            if a != asset {
                kept.push_back(a);
            }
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
        let cfg = load_config(&env, &asset).ok_or(RouterError::AssetNotConfigured)?;
        Ok(read_all(&env, &cfg))
    }

    pub fn report(env: Env, asset: Asset) -> Result<Vec<SourceReading>, RouterError> {
        let cfg = load_config(&env, &asset).ok_or(RouterError::AssetNotConfigured)?;
        let readings = read_all(&env, &cfg);
        let (_, outcome) = evaluate(&cfg, &readings);
        match outcome {
            Outcome::Insufficient => Insufficient {
                asset: asset.clone(),
                readings: readings.clone(),
            }
            .publish(&env),
            Outcome::Diverged => Diverged {
                asset: asset.clone(),
                readings: readings.clone(),
            }
            .publish(&env),
            Outcome::Ok => {}
        }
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
        let (client, src) = first_source_client(&env, &asset)?;
        let data = match client.try_price(&src.asset, &timestamp) {
            Ok(Ok(Some(d))) => d,
            _ => return None,
        };
        let price = normalize(data.price, src.decimals, router_decimals(&env))?;
        Some(PriceData {
            price,
            timestamp: data.timestamp,
        })
    }

    /// Passes through to the first configured source without any cross-check.
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let (client, src) = first_source_client(&env, &asset)?;
        let list = match client.try_prices(&src.asset, &records) {
            Ok(Ok(Some(l))) => l,
            _ => return None,
        };
        let decimals = router_decimals(&env);
        let mut out = Vec::new(&env);
        for d in list.iter() {
            out.push_back(PriceData {
                price: normalize(d.price, src.decimals, decimals)?,
                timestamp: d.timestamp,
            });
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        resolve(&env, &asset, true)
    }
}

#[cfg(test)]
mod test;
