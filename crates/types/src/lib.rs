#![no_std]

use soroban_sdk::{contractclient, Address, Env, Symbol, Vec};

pub const MAX_SOURCES: u32 = 5;
pub const FUTURE_TOLERANCE: u64 = 60;
pub const DEFAULT_MAX_AGE: u64 = 600;
pub const DEFAULT_MAX_DEVIATION_BPS: u32 = 100;
pub const BPS_SCALE: u32 = 10000;
pub const DEFAULT_POLICY: Policy = Policy::Median;
pub const DEFAULT_MIN_SOURCES: u32 = 2;
pub const DEFAULT_DECIMALS: u32 = 14;
pub const DEFAULT_RESOLUTION: u32 = 300;
pub const DEFAULT_BASE_SYMBOL: &str = "USD";
pub const TTL_THRESHOLD: u32 = 120960;
pub const TTL_EXTEND_TO: u32 = 518400;
pub const MOCK_MAX_RECORDS: u32 = 32;
pub const EVENT_NAMESPACE: &str = "quorum";
pub const EVENT_DIVERGED: &str = "diverged";
pub const EVENT_INSUFFICIENT: &str = "insuff";

#[soroban_sdk::contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Policy {
    Median,
    FirstHealthy,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Ok,
    Stale,
    Missing,
    NonPositive,
    Future,
    Failed,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Ok,
    Insufficient,
    Diverged,
}

#[soroban_sdk::contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RouterError {
    InvalidConfig = 1,
    TooManySources = 2,
    DuplicateSource = 3,
    BaseMismatch = 4,
    SourceUnreachable = 5,
    AssetNotConfigured = 6,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Source {
    pub oracle: Address,
    pub asset: Asset,
    pub decimals: u32,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetConfig {
    pub sources: Vec<Source>,
    pub min_sources: u32,
    pub max_age: u64,
    pub max_deviation_bps: u32,
    pub policy: Policy,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SourceReading {
    pub oracle: Address,
    pub status: Status,
    pub price: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[soroban_sdk::contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contractclient(name = "PriceFeedClient")]
pub trait PriceFeedTrait {
    fn base(env: Env) -> Asset;
    fn assets(env: Env) -> Vec<Asset>;
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>>;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}
