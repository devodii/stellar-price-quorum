use serde::Deserialize;
use soroban_sdk::{testutils::Ledger as _, Env};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
pub struct SnapshotRecord {
    pub price: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SnapshotOracle {
    pub address: Option<String>,
    pub decimals: u32,
    pub resolution: u32,
    pub base: String,
    pub prices: BTreeMap<String, Vec<SnapshotRecord>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Snapshot {
    pub version: u32,
    pub network: String,
    pub captured_at: u64,
    pub oracles: BTreeMap<String, SnapshotOracle>,
}

impl Snapshot {
    pub fn parse(json: &str) -> Snapshot {
        let snapshot: Snapshot = serde_json::from_str(json)
            .unwrap_or_else(|e| panic!("snapshot is not valid snapshot json: {e}"));
        if snapshot.version != 1 {
            panic!(
                "unsupported snapshot version {}, expected 1",
                snapshot.version
            );
        }
        snapshot
    }

    pub fn apply_time(&self, env: &Env) {
        env.ledger().set_timestamp(self.captured_at);
    }

    pub fn captured_at(&self) -> u64 {
        self.captured_at
    }

    pub fn network(&self) -> &str {
        &self.network
    }

    pub fn oracle_ids(&self) -> Vec<&str> {
        self.oracles.keys().map(String::as_str).collect()
    }

    pub fn oracle(&self, oracle_id: &str) -> &SnapshotOracle {
        self.oracles.get(oracle_id).unwrap_or_else(|| {
            panic!(
                "snapshot has no oracle {oracle_id:?}, available: {:?}",
                self.oracle_ids()
            )
        })
    }
}
