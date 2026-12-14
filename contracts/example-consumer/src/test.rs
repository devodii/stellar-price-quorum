use super::*;
use quorum_router::{
    AssetConfig, Policy, Router, RouterClient, Source, DEFAULT_DECIMALS, DEFAULT_RESOLUTION,
};
use quorum_testkit::{sym, usd, MockOracle};
use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, Env};

const NOW: u64 = 1000;

fn env() -> Env {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    env
}

fn consumer(env: &Env, oracle: &Address) -> ConsumerClient<'static> {
    let admin = Address::generate(env);
    let id = env.register(Consumer, (admin, oracle.clone()));
    ConsumerClient::new(env, &id)
}

fn router(env: &Env, oracles: &[&MockOracle], min_sources: u32) -> Address {
    let admin = Address::generate(env);
    let id = env.register(Router, (admin, usd(), DEFAULT_DECIMALS, DEFAULT_RESOLUTION));
    let mut sources = soroban_sdk::Vec::new(env);
    for o in oracles {
        sources.push_back(Source {
            oracle: o.address(),
            asset: sym(env, "XLM"),
            decimals: 0,
        });
    }
    RouterClient::new(env, &id).set_asset(
        &sym(env, "XLM"),
        &AssetConfig {
            sources,
            min_sources,
            max_age: 300,
            max_deviation_bps: 100,
            policy: Policy::Median,
        },
    );
    id
}

#[test]
fn works_unchanged_against_a_router() {
    let env = env();
    let a = MockOracle::custom(&env, 14, 300);
    let b = MockOracle::custom(&env, 8, 300);
    a.set_price(&sym(&env, "XLM"), "0.25");
    b.set_price(&sym(&env, "XLM"), "0.25");
    let c = consumer(&env, &router(&env, &[&a, &b], 2));
    assert_eq!(
        c.value(&sym(&env, "XLM"), &4_000_000_000_000),
        1_000_000_000_000
    );
}

#[test]
fn returns_price_unavailable_when_the_router_returns_none() {
    let env = env();
    let a = MockOracle::custom(&env, 14, 300);
    let b = MockOracle::custom(&env, 14, 300);
    a.set_price(&sym(&env, "XLM"), "0.25");
    b.set_price(&sym(&env, "XLM"), "0.30");
    let c = consumer(&env, &router(&env, &[&a, &b], 2));
    assert_eq!(
        c.try_value(&sym(&env, "XLM"), &100),
        Err(Ok(Error::PriceUnavailable))
    );
    assert_eq!(
        c.try_value(&sym(&env, "BTC"), &100),
        Err(Ok(Error::PriceUnavailable))
    );
}
