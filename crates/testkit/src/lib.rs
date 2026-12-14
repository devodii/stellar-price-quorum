mod decimal;
mod snapshot;

use quorum_mock_oracle::{MockOracle as MockContract, MockOracleClient};
use serde::Deserialize;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    Address, Env, IntoVal, Symbol,
};

pub use decimal::{rescale, scale, try_scale, ScaleError};
pub use quorum_sep40::{Asset, PriceData};
use quorum_types::{BPS_SCALE, DEFAULT_BASE_SYMBOL};
pub use snapshot::{Snapshot, SnapshotOracle, SnapshotRecord};

const PRESETS: &str = include_str!("../presets.json");
const LEDGER_TIME_ZERO: &str = "ledger time is 0, call snapshot.apply_time(&env) before loading";

#[derive(Clone)]
pub struct OracleConfig {
    pub decimals: u32,
    pub resolution: u32,
    pub base: Asset,
}

#[derive(Deserialize)]
struct Preset {
    decimals: u32,
    resolution: u32,
    base: String,
}

#[derive(Clone)]
pub struct MockOracle {
    env: Env,
    address: Address,
    admin: Address,
    config: OracleConfig,
}

pub fn usd() -> Asset {
    Asset::Other(Symbol::new(&Env::default(), DEFAULT_BASE_SYMBOL))
}

pub fn sym(env: &Env, s: &str) -> Asset {
    Asset::Other(Symbol::new(env, s))
}

pub fn advance_time(env: &Env, seconds: u64) {
    let now = env.ledger().timestamp();
    env.ledger().set_timestamp(
        now.checked_add(seconds)
            .expect("advance_time overflows the ledger timestamp"),
    );
}

fn preset(env: &Env, name: &str) -> OracleConfig {
    let all: std::collections::BTreeMap<String, Preset> =
        serde_json::from_str(PRESETS).expect("presets.json is malformed");
    let p = all
        .get(name)
        .unwrap_or_else(|| panic!("no verified preset named {name:?}"));
    OracleConfig {
        decimals: p.decimals,
        resolution: p.resolution,
        base: sym(env, &p.base),
    }
}

impl MockOracle {
    pub fn new(env: &Env, config: OracleConfig) -> Self {
        let admin = Address::generate(env);
        let address = env.register(
            MockContract,
            (
                admin.clone(),
                config.base.clone(),
                config.decimals,
                config.resolution,
            ),
        );
        MockOracle {
            env: env.clone(),
            address,
            admin,
            config,
        }
    }

    pub fn reflector(env: &Env) -> Self {
        Self::new(env, preset(env, "reflector"))
    }

    pub fn redstone(env: &Env) -> Self {
        Self::new(env, preset(env, "redstone"))
    }

    pub fn custom(env: &Env, decimals: u32, resolution: u32) -> Self {
        Self::new(
            env,
            OracleConfig {
                decimals,
                resolution,
                base: sym(env, DEFAULT_BASE_SYMBOL),
            },
        )
    }

    pub fn address(&self) -> Address {
        self.address.clone()
    }

    pub fn decimals(&self) -> u32 {
        self.config.decimals
    }

    pub fn client(&self) -> MockOracleClient<'static> {
        MockOracleClient::new(&self.env, &self.address)
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn as_admin<R>(
        &self,
        fn_name: &'static str,
        args: soroban_sdk::Vec<soroban_sdk::Val>,
        call: impl FnOnce(&MockOracleClient<'_>) -> R,
    ) -> R {
        let invoke = MockAuthInvoke {
            contract: &self.address,
            fn_name,
            args,
            sub_invokes: &[],
        };
        let auths = [MockAuth {
            address: &self.admin,
            invoke: &invoke,
        }];
        let client = MockOracleClient::new(&self.env, &self.address).mock_auths(&auths);
        call(&client)
    }

    fn append(&self, asset: &Asset, price: i128, timestamp: u64) {
        let args = (asset.clone(), price, timestamp).into_val(&self.env);
        self.as_admin("set_price", args, |c| {
            c.set_price(asset, &price, &timestamp)
        });
    }

    fn newest(&self, asset: &Asset) -> Option<PriceData> {
        self.client().lastprice(asset)
    }

    pub fn set_price(&self, asset: &Asset, price: &str) {
        self.append(asset, scale(price, self.config.decimals), self.now());
    }

    pub fn set_raw(&self, asset: &Asset, price: i128, timestamp: u64) {
        self.append(asset, price, timestamp);
    }

    pub fn load_history(&self, asset: &Asset, records: &[(&str, u64)]) {
        for (price, timestamp) in records {
            self.append(asset, scale(price, self.config.decimals), *timestamp);
        }
    }

    pub fn stale_by(&self, asset: &Asset, seconds: u64) {
        let timestamp = self.now().checked_sub(seconds).unwrap_or_else(|| {
            panic!("ledger time {} is lower than {seconds} seconds", self.now())
        });
        let args = (asset.clone(), timestamp).into_val(&self.env);
        self.as_admin("set_latest_timestamp", args, |c| {
            c.set_latest_timestamp(asset, &timestamp)
        });
    }

    pub fn drop_asset(&self, asset: &Asset) {
        let args = (asset.clone(),).into_val(&self.env);
        self.as_admin("remove_asset", args, |c| c.remove_asset(asset));
    }

    pub fn skew_bps(&self, asset: &Asset, bps: i32) {
        let newest = self
            .newest(asset)
            .unwrap_or_else(|| panic!("cannot skew an asset with no price"));
        let factor = i128::from(BPS_SCALE) + i128::from(bps);
        let skewed = newest
            .price
            .checked_mul(factor)
            .expect("skewed price overflows")
            / i128::from(BPS_SCALE);
        self.append(asset, skewed, newest.timestamp);
    }

    pub fn set_zero(&self, asset: &Asset) {
        self.append(asset, 0, self.now());
    }

    pub fn set_negative(&self, asset: &Asset) {
        let price = match self.newest(asset) {
            Some(p) if p.price > 0 => -p.price,
            _ => -1,
        };
        self.append(asset, price, self.now());
    }

    pub fn set_broken(&self, broken: bool) {
        let args = (broken,).into_val(&self.env);
        self.as_admin("set_broken", args, |c| c.set_broken(&broken));
    }

    pub fn with_snapshot(self, snapshot: &Snapshot, oracle_id: &str) -> Self {
        self.guard_ledger_time();
        let entry = snapshot.oracle(oracle_id);
        for (symbol, records) in &entry.prices {
            let asset = sym(&self.env, symbol);
            self.load_records(&asset, entry, records);
        }
        self
    }

    pub fn with_snapshot_mapped(
        self,
        snapshot: &Snapshot,
        oracle_id: &str,
        map: &[(&str, Asset)],
    ) -> Self {
        self.guard_ledger_time();
        let entry = snapshot.oracle(oracle_id);
        for (symbol, asset) in map {
            let records = entry.prices.get(*symbol).unwrap_or_else(|| {
                panic!(
                    "snapshot oracle {oracle_id:?} has no prices for {symbol:?}, available: {:?}",
                    entry.prices.keys().collect::<Vec<_>>()
                )
            });
            self.load_records(asset, entry, records);
        }
        self
    }

    fn guard_ledger_time(&self) {
        if self.now() == 0 {
            panic!("{LEDGER_TIME_ZERO}");
        }
    }

    fn load_records(&self, asset: &Asset, entry: &SnapshotOracle, records: &[SnapshotRecord]) {
        let mut sorted: Vec<&SnapshotRecord> = records.iter().collect();
        sorted.sort_by_key(|r| r.timestamp);
        for record in sorted {
            let raw: i128 = record
                .price
                .parse()
                .unwrap_or_else(|_| panic!("snapshot price {:?} is not an integer", record.price));
            let price = rescale(raw, entry.decimals, self.config.decimals);
            self.append(asset, price, record.timestamp);
        }
    }
}
