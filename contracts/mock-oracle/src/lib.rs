#![no_std]

use quorum_sep40::{Asset, PriceData, PriceFeedTrait};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Vec,
};

pub const MAX_RECORDS: u32 = 32;

const TTL_THRESHOLD: u32 = 17_280 * 7;
const TTL_EXTEND_TO: u32 = 17_280 * 30;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MockError {
    OracleBroken = 1,
    NoRecords = 2,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Base,
    Decimals,
    Resolution,
    Broken,
    Assets,
    Records(Asset),
}

#[contract]
pub struct MockOracle;

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&Key::Admin).unwrap()
}

fn require_admin(env: &Env) {
    admin(env).require_auth();
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn assets_list(env: &Env) -> Vec<Asset> {
    env.storage()
        .instance()
        .get(&Key::Assets)
        .unwrap_or_else(|| Vec::new(env))
}

fn load_records(env: &Env, asset: &Asset) -> Vec<PriceData> {
    env.storage()
        .persistent()
        .get(&Key::Records(asset.clone()))
        .unwrap_or_else(|| Vec::new(env))
}

fn save_records(env: &Env, asset: &Asset, records: &Vec<PriceData>) {
    let key = Key::Records(asset.clone());
    env.storage().persistent().set(&key, records);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn track_asset(env: &Env, asset: &Asset) {
    let mut list = assets_list(env);
    if !list.contains(asset) {
        list.push_back(asset.clone());
        env.storage().instance().set(&Key::Assets, &list);
    }
}

fn append(env: &Env, asset: &Asset, price: i128, timestamp: u64) {
    let mut records = load_records(env, asset);
    records.push_back(PriceData { price, timestamp });
    while records.len() > MAX_RECORDS {
        records.pop_front();
    }
    save_records(env, asset, &records);
    track_asset(env, asset);
}

fn guard_broken(env: &Env) {
    let broken: bool = env.storage().instance().get(&Key::Broken).unwrap_or(false);
    if broken {
        panic_with_error!(env, MockError::OracleBroken);
    }
}

#[contractimpl]
impl MockOracle {
    pub fn __constructor(env: Env, admin: Address, base: Asset, decimals: u32, resolution: u32) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Base, &base);
        s.set(&Key::Decimals, &decimals);
        s.set(&Key::Resolution, &resolution);
        s.set(&Key::Broken, &false);
        s.set(&Key::Assets, &Vec::<Asset>::new(&env));
        bump_instance(&env);
    }

    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        require_admin(&env);
        append(&env, &asset, price, timestamp);
        bump_instance(&env);
    }

    pub fn set_prices(env: Env, updates: Vec<(Asset, i128, u64)>) {
        require_admin(&env);
        for (asset, price, timestamp) in updates.iter() {
            append(&env, &asset, price, timestamp);
        }
        bump_instance(&env);
    }

    pub fn set_latest_timestamp(env: Env, asset: Asset, timestamp: u64) {
        require_admin(&env);
        let mut records = load_records(&env, &asset);
        let last = match records.len() {
            0 => panic_with_error!(&env, MockError::NoRecords),
            n => n - 1,
        };
        let mut newest = records.get(last).unwrap();
        newest.timestamp = timestamp;
        records.set(last, newest);
        save_records(&env, &asset, &records);
        bump_instance(&env);
    }

    pub fn remove_asset(env: Env, asset: Asset) {
        require_admin(&env);
        env.storage()
            .persistent()
            .remove(&Key::Records(asset.clone()));
        let mut kept = Vec::new(&env);
        for a in assets_list(&env).iter() {
            if a != asset {
                kept.push_back(a);
            }
        }
        env.storage().instance().set(&Key::Assets, &kept);
        bump_instance(&env);
    }

    pub fn set_decimals(env: Env, decimals: u32) {
        require_admin(&env);
        env.storage().instance().set(&Key::Decimals, &decimals);
        bump_instance(&env);
    }

    pub fn set_resolution(env: Env, resolution: u32) {
        require_admin(&env);
        env.storage().instance().set(&Key::Resolution, &resolution);
        bump_instance(&env);
    }

    pub fn set_broken(env: Env, broken: bool) {
        require_admin(&env);
        env.storage().instance().set(&Key::Broken, &broken);
        bump_instance(&env);
    }
}

#[contractimpl]
impl PriceFeedTrait for MockOracle {
    fn base(env: Env) -> Asset {
        guard_broken(&env);
        env.storage().instance().get(&Key::Base).unwrap()
    }

    fn assets(env: Env) -> Vec<Asset> {
        guard_broken(&env);
        assets_list(&env)
    }

    fn decimals(env: Env) -> u32 {
        guard_broken(&env);
        env.storage().instance().get(&Key::Decimals).unwrap()
    }

    fn resolution(env: Env) -> u32 {
        guard_broken(&env);
        env.storage().instance().get(&Key::Resolution).unwrap()
    }

    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        guard_broken(&env);
        let records = load_records(&env, &asset);
        let mut i = records.len();
        while i > 0 {
            i -= 1;
            let record = records.get(i).unwrap();
            if record.timestamp <= timestamp {
                return Some(record);
            }
        }
        None
    }

    /// Newest record first, matching Reflector. Returns at most `records` entries and `None`
    /// when `records` is 0 or the asset has no records. Reflector itself returns one extra
    /// record for `records >= 1`; this mock returns exactly what the SEP-40 text asks for.
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        guard_broken(&env);
        let all = load_records(&env, &asset);
        if records == 0 || all.is_empty() {
            return None;
        }
        let mut out = Vec::new(&env);
        let mut i = all.len();
        while i > 0 && out.len() < records {
            i -= 1;
            out.push_back(all.get(i).unwrap());
        }
        Some(out)
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        guard_broken(&env);
        load_records(&env, &asset).last()
    }
}

#[cfg(test)]
mod test;
