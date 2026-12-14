use quorum_sep40::Asset;
use soroban_sdk::{contracterror, contracttype, Address, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Source {
    pub oracle: Address,
    pub asset: Asset,
    pub decimals: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Policy {
    Median,
    FirstHealthy,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetConfig {
    pub sources: Vec<Source>,
    pub min_sources: u32,
    pub max_age: u64,
    pub max_deviation_bps: u32,
    pub policy: Policy,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Ok,
    Stale,
    Missing,
    NonPositive,
    Future,
    Failed,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SourceReading {
    pub oracle: Address,
    pub status: Status,
    pub price: i128,
    pub timestamp: u64,
}

#[contracterror]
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
