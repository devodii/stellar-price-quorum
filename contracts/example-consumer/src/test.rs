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
fn values_an_amount_against_a_mock_oracle_directly() {
    let env = env();
    let oracle = MockOracle::custom(&env, 8, 60);
    oracle.set_price(&sym(&env, "XLM"), "0.25");
    let c = consumer(&env, &oracle.address());
    assert_eq!(c.value(&sym(&env, "XLM"), &1_000_000_000), 250_000_000);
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

#[test]
fn reports_overflow_instead_of_wrapping() {
    let env = env();
    let oracle = MockOracle::custom(&env, 8, 60);
    oracle.set_price(&sym(&env, "XLM"), "2");
    let c = consumer(&env, &oracle.address());
    assert_eq!(
        c.try_value(&sym(&env, "XLM"), &i128::MAX),
        Err(Ok(Error::Overflow))
    );
}

#[test]
fn switching_the_oracle_is_an_address_change() {
    let env = env();
    let a = MockOracle::custom(&env, 8, 60);
    let b = MockOracle::custom(&env, 6, 60);
    a.set_price(&sym(&env, "XLM"), "1");
    b.set_price(&sym(&env, "XLM"), "2");
    let c = consumer(&env, &a.address());
    assert_eq!(c.value(&sym(&env, "XLM"), &10), 10);
    c.set_oracle(&b.address());
    assert_eq!(c.oracle(), b.address());
    assert_eq!(c.value(&sym(&env, "XLM"), &10), 20);
}

#[test]
fn only_the_admin_can_change_the_oracle() {
    let env = Env::default();
    env.ledger().set_timestamp(NOW);
    let oracle = MockOracle::custom(&env, 8, 60);
    let c = consumer(&env, &oracle.address());
    assert!(c.try_set_oracle(&Address::generate(&env)).is_err());
}
