use quorum_example_consumer::{Consumer, ConsumerClient, Error};
use quorum_router::{
    AssetConfig, Policy, Router, RouterClient, Source, DEFAULT_DECIMALS, DEFAULT_RESOLUTION,
};
use quorum_testkit::{advance_time, sym, usd, MockOracle, Snapshot};
use soroban_sdk::{testutils::Address as _, Address, Env, Vec};

const AMOUNT: i128 = 1_000_000_000;

struct World {
    env: Env,
    reflector: MockOracle,
    redstone: MockOracle,
    custom: MockOracle,
    consumer: ConsumerClient<'static>,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    let snapshot = Snapshot::parse(include_str!("../fixtures/snapshot.json"));
    snapshot.apply_time(&env);

    let reflector = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
    let redstone = MockOracle::redstone(&env).with_snapshot(&snapshot, "redstone");
    let custom = MockOracle::custom(&env, 18, 60);
    custom.set_price(&sym(&env, "XLM"), "0.1198");

    let router = env.register(
        Router,
        (
            Address::generate(&env),
            usd(),
            DEFAULT_DECIMALS,
            DEFAULT_RESOLUTION,
        ),
    );
    let mut sources = Vec::new(&env);
    for oracle in [&reflector, &redstone, &custom] {
        sources.push_back(Source {
            oracle: oracle.address(),
            asset: sym(&env, "XLM"),
            decimals: 0,
        });
    }
    RouterClient::new(&env, &router).set_asset(
        &sym(&env, "XLM"),
        &AssetConfig {
            sources,
            min_sources: 2,
            max_age: 600,
            max_deviation_bps: 100,
            policy: Policy::Median,
        },
    );

    let consumer = ConsumerClient::new(
        &env,
        &env.register(Consumer, (Address::generate(&env), router)),
    );
    World {
        env,
        reflector,
        redstone,
        custom,
        consumer,
    }
}

#[test]
fn values_an_amount_while_every_oracle_is_fresh() {
    let w = world();
    let value = w.consumer.value(&sym(&w.env, "XLM"), &AMOUNT);
    assert!((119_000_000..=120_500_000).contains(&value), "{value}");
}

#[test]
fn keeps_working_when_one_oracle_goes_stale() {
    let w = world();
    advance_time(&w.env, 7200);
    w.redstone.set_price(&sym(&w.env, "XLM"), "0.1197");
    w.custom.set_price(&sym(&w.env, "XLM"), "0.1198");
    assert!(w.consumer.try_value(&sym(&w.env, "XLM"), &AMOUNT).is_ok());
}

#[test]
fn refuses_to_price_when_too_few_oracles_are_fresh() {
    let w = world();
    advance_time(&w.env, 7200);
    w.custom.set_price(&sym(&w.env, "XLM"), "0.1198");
    assert_eq!(
        w.consumer.try_value(&sym(&w.env, "XLM"), &AMOUNT),
        Err(Ok(Error::PriceUnavailable))
    );
}

#[test]
fn refuses_to_price_when_oracles_disagree() {
    let w = world();
    w.custom.skew_bps(&sym(&w.env, "XLM"), 500);
    assert_eq!(
        w.consumer.try_value(&sym(&w.env, "XLM"), &AMOUNT),
        Err(Ok(Error::PriceUnavailable))
    );
}

#[test]
fn survives_an_oracle_that_traps() {
    let w = world();
    w.reflector.set_broken(true);
    assert!(w.consumer.try_value(&sym(&w.env, "XLM"), &AMOUNT).is_ok());
}
