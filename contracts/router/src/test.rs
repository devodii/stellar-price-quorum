extern crate std;

use super::*;
use quorum_testkit::{sym, usd, MockOracle};
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    vec, Env, Event,
};
use std::{string::String, vec::Vec as StdVec};

const E12: i128 = 1_000_000_000_000;

struct Rig {
    env: Env,
    router: Address,
}

impl Rig {
    fn new(now: u64) -> Rig {
        Self::build(now, true)
    }

    fn without_auth_mocking(now: u64) -> Rig {
        Self::build(now, false)
    }

    fn build(now: u64, mock_auths: bool) -> Rig {
        let env = Env::default();
        if mock_auths {
            env.mock_all_auths();
        }
        env.ledger().set_timestamp(now);
        let admin = Address::generate(&env);
        let router = env.register(Router, (admin, usd(), DEFAULT_DECIMALS, DEFAULT_RESOLUTION));
        Rig { env, router }
    }

    fn admin_client(&self) -> RouterClient<'_> {
        RouterClient::new(&self.env, &self.router)
    }

    fn feed(&self) -> PriceFeedClient<'_> {
        PriceFeedClient::new(&self.env, &self.router)
    }

    fn xlm(&self) -> Asset {
        sym(&self.env, "XLM")
    }

    fn oracle(&self, decimals: u32, price: i128, timestamp: u64) -> MockOracle {
        let o = MockOracle::custom(&self.env, decimals, 300);
        o.set_raw(&self.xlm(), price, timestamp);
        o
    }

    fn config(
        &self,
        oracles: &[&MockOracle],
        min_sources: u32,
        max_age: u64,
        max_deviation_bps: u32,
        policy: Policy,
    ) -> AssetConfig {
        let mut sources = Vec::new(&self.env);
        for o in oracles {
            sources.push_back(Source {
                oracle: o.address(),
                asset: self.xlm(),
                decimals: 0,
            });
        }
        AssetConfig {
            sources,
            min_sources,
            max_age,
            max_deviation_bps,
            policy,
        }
    }

    fn configure(
        &self,
        oracles: &[&MockOracle],
        min_sources: u32,
        max_age: u64,
        max_deviation_bps: u32,
        policy: Policy,
    ) {
        let cfg = self.config(oracles, min_sources, max_age, max_deviation_bps, policy);
        self.admin_client().set_asset(&self.xlm(), &cfg);
    }

    fn statuses(&self) -> StdVec<Status> {
        self.admin_client()
            .sources_status(&self.xlm())
            .iter()
            .map(|r| r.status)
            .collect()
    }

    fn events_contain<E: Event>(&self, event: &E) -> bool {
        let expected = event.to_xdr(&self.env, &self.router);
        self.env.events().all().events().contains(&expected)
    }

    fn router_events(&self) -> usize {
        self.env
            .events()
            .all()
            .filter_by_contract(&self.router)
            .events()
            .len()
    }
}

fn price(p: i128, t: u64) -> Option<PriceData> {
    Some(PriceData {
        price: p,
        timestamp: t,
    })
}

#[test]
fn three_sources_agree_same_decimals_returns_median() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 102 * E12, 995);
    let c = rig.oracle(14, 101 * E12, 980);
    rig.configure(&[&a, &b, &c], 2, 300, 500, Policy::Median);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(101 * E12, 980));
}

#[test]
fn mixed_decimals_14_8_18_are_normalised() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 25_130_000_000_000, 990);
    let b = rig.oracle(8, 25_140_000, 995);
    let c = rig.oracle(18, 251_200_000_000_000_000, 980);
    rig.configure(&[&a, &b, &c], 2, 300, 100, Policy::Median);
    assert_eq!(
        rig.feed().lastprice(&rig.xlm()),
        price(25_130_000_000_000, 980)
    );
    let readings = rig.admin_client().sources_status(&rig.xlm());
    let normalised: StdVec<i128> = readings.iter().map(|r| r.price).collect();
    assert_eq!(
        normalised,
        [25_130_000_000_000, 25_140_000_000_000, 25_120_000_000_000]
    );
}

#[test]
fn two_sources_even_count_returns_the_mean() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 25_000_000_000_000, 990);
    let b = rig.oracle(14, 25_100_000_000_000, 995);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    assert_eq!(
        rig.feed().lastprice(&rig.xlm()),
        price(25_050_000_000_000, 990)
    );
}

#[test]
fn one_stale_of_three_with_min_two_still_returns_a_price() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 101 * E12, 995);
    let c = rig.oracle(14, 100 * E12, 600);
    rig.configure(&[&a, &b, &c], 2, 300, 100, Policy::Median);
    assert_eq!(
        rig.feed().lastprice(&rig.xlm()),
        price(100_500_000_000_000, 990)
    );
    assert_eq!(rig.statuses(), [Status::Ok, Status::Ok, Status::Stale]);
}

#[test]
fn two_of_three_stale_with_min_two_returns_none_and_emits_insufficient() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 100 * E12, 500);
    let c = rig.oracle(14, 100 * E12, 600);
    rig.configure(&[&a, &b, &c], 2, 300, 100, Policy::Median);
    let readings = rig.admin_client().sources_status(&rig.xlm());
    assert_eq!(rig.feed().lastprice(&rig.xlm()), None);
    assert!(rig.events_contain(&Insufficient {
        asset: rig.xlm(),
        readings
    }));
}

#[test]
fn source_missing_the_asset_is_marked_missing() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let empty = MockOracle::custom(&rig.env, 14, 300);
    let c = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&a, &empty, &c], 2, 300, 100, Policy::Median);
    assert_eq!(rig.statuses(), [Status::Ok, Status::Missing, Status::Ok]);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(100 * E12, 990));
}

#[test]
fn zero_and_negative_prices_are_non_positive_and_excluded() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let zero = rig.oracle(14, 0, 990);
    let negative = rig.oracle(14, -5, 990);
    rig.configure(&[&a, &zero, &negative], 1, 300, 100, Policy::Median);
    assert_eq!(
        rig.statuses(),
        [Status::Ok, Status::NonPositive, Status::NonPositive]
    );
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(100 * E12, 990));
}

#[test]
fn broken_source_is_failed_and_the_router_does_not_trap() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let broken = rig.oracle(14, 100 * E12, 990);
    let c = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&a, &broken, &c], 2, 300, 100, Policy::Median);
    broken.set_broken(true);
    assert_eq!(rig.statuses(), [Status::Ok, Status::Failed, Status::Ok]);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(100 * E12, 990));
}

#[test]
fn far_future_timestamp_is_excluded_and_the_tolerance_edge_is_accepted() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let far = rig.oracle(14, 100 * E12, 1061);
    let edge = rig.oracle(14, 100 * E12, 1060);
    rig.configure(&[&a, &far, &edge], 2, 300, 100, Policy::Median);
    assert_eq!(rig.statuses(), [Status::Ok, Status::Future, Status::Ok]);
}

#[test]
fn divergence_above_threshold_returns_none_and_emits_diverged() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 102 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    let readings = rig.admin_client().sources_status(&rig.xlm());
    assert_eq!(rig.feed().lastprice(&rig.xlm()), None);
    assert!(rig.events_contain(&Diverged {
        asset: rig.xlm(),
        readings
    }));
}

#[test]
fn divergence_exactly_at_threshold_returns_a_price() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 101 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    assert_eq!(
        rig.feed().lastprice(&rig.xlm()),
        price(100_500_000_000_000, 990)
    );
}

#[test]
fn a_clean_read_emits_no_router_events() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    rig.feed().lastprice(&rig.xlm());
    assert_eq!(rig.router_events(), 0);
}

#[test]
fn first_healthy_skips_a_stale_first_source_and_ignores_divergence() {
    let rig = Rig::new(1000);
    let stale = rig.oracle(14, 100 * E12, 500);
    let b = rig.oracle(14, 105 * E12, 990);
    let c = rig.oracle(14, 300 * E12, 995);
    rig.configure(&[&stale, &b, &c], 1, 300, 100, Policy::FirstHealthy);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(105 * E12, 990));
}

#[test]
fn unconfigured_asset_returns_none() {
    let rig = Rig::new(1000);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), None);
    assert_eq!(rig.feed().price(&rig.xlm(), &1000), None);
    assert_eq!(rig.feed().prices(&rig.xlm(), &3), None);
    assert_eq!(
        rig.admin_client().try_sources_status(&rig.xlm()),
        Err(Ok(RouterError::AssetNotConfigured))
    );
    assert_eq!(
        rig.admin_client().try_report(&rig.xlm()),
        Err(Ok(RouterError::AssetNotConfigured))
    );
}

#[test]
fn set_asset_rejects_invalid_configs() {
    let rig = Rig::new(1000);
    let client = rig.admin_client();
    let xlm = rig.xlm();
    let os: StdVec<MockOracle> = (0..6).map(|_| rig.oracle(14, 100 * E12, 990)).collect();
    let refs = |n: usize| os[..n].iter().collect::<StdVec<_>>();
    let good = |n: usize| rig.config(&refs(n), 1, 300, 100, Policy::Median);

    let mut zero = good(1);
    zero.sources = Vec::new(&rig.env);
    assert_eq!(
        client.try_set_asset(&xlm, &zero),
        Err(Ok(RouterError::InvalidConfig))
    );

    assert_eq!(
        client.try_set_asset(&xlm, &good(6)),
        Err(Ok(RouterError::TooManySources))
    );

    let mut c = good(2);
    c.min_sources = 0;
    assert_eq!(
        client.try_set_asset(&xlm, &c),
        Err(Ok(RouterError::InvalidConfig))
    );
    c.min_sources = 3;
    assert_eq!(
        client.try_set_asset(&xlm, &c),
        Err(Ok(RouterError::InvalidConfig))
    );

    let mut c = good(2);
    c.max_age = 0;
    assert_eq!(
        client.try_set_asset(&xlm, &c),
        Err(Ok(RouterError::InvalidConfig))
    );
    let mut c = good(2);
    c.max_deviation_bps = 0;
    assert_eq!(
        client.try_set_asset(&xlm, &c),
        Err(Ok(RouterError::InvalidConfig))
    );
    c.max_deviation_bps = 10_001;
    assert_eq!(
        client.try_set_asset(&xlm, &c),
        Err(Ok(RouterError::InvalidConfig))
    );

    let dup = rig.config(&[&os[0], &os[0]], 1, 300, 100, Policy::Median);
    assert_eq!(
        client.try_set_asset(&xlm, &dup),
        Err(Ok(RouterError::DuplicateSource))
    );

    assert!(client.try_set_asset(&xlm, &good(5)).is_ok());
}

#[test]
fn set_asset_allows_the_same_oracle_with_different_asset_keys() {
    let rig = Rig::new(1000);
    let o = rig.oracle(14, 100 * E12, 990);
    let mut sources = Vec::new(&rig.env);
    for key in ["XLM", "XLM2"] {
        sources.push_back(Source {
            oracle: o.address(),
            asset: sym(&rig.env, key),
            decimals: 0,
        });
    }
    let cfg = AssetConfig {
        sources,
        min_sources: 1,
        max_age: 300,
        max_deviation_bps: 100,
        policy: Policy::Median,
    };
    assert!(rig.admin_client().try_set_asset(&rig.xlm(), &cfg).is_ok());
}

#[test]
fn set_asset_rejects_a_base_mismatch() {
    let rig = Rig::new(1000);
    let eur_base = MockOracle::new(
        &rig.env,
        quorum_testkit::OracleConfig {
            decimals: 14,
            resolution: 300,
            base: sym(&rig.env, "EUR"),
        },
    );
    let cfg = rig.config(&[&eur_base], 1, 300, 100, Policy::Median);
    assert_eq!(
        rig.admin_client().try_set_asset(&rig.xlm(), &cfg),
        Err(Ok(RouterError::BaseMismatch))
    );
}

#[test]
fn set_asset_rejects_unreachable_oracles() {
    let rig = Rig::new(1000);
    let not_a_contract = Source {
        oracle: Address::generate(&rig.env),
        asset: rig.xlm(),
        decimals: 0,
    };
    let cfg = AssetConfig {
        sources: vec![&rig.env, not_a_contract],
        min_sources: 1,
        max_age: 300,
        max_deviation_bps: 100,
        policy: Policy::Median,
    };
    assert_eq!(
        rig.admin_client().try_set_asset(&rig.xlm(), &cfg),
        Err(Ok(RouterError::SourceUnreachable))
    );

    let broken = rig.oracle(14, 100 * E12, 990);
    broken.set_broken(true);
    let cfg = rig.config(&[&broken], 1, 300, 100, Policy::Median);
    assert_eq!(
        rig.admin_client().try_set_asset(&rig.xlm(), &cfg),
        Err(Ok(RouterError::SourceUnreachable))
    );
}

#[test]
fn set_asset_requires_the_admin() {
    let rig = Rig::without_auth_mocking(1000);
    let o = rig.oracle(14, 100 * E12, 990);
    let cfg = rig.config(&[&o], 1, 300, 100, Policy::Median);
    assert!(rig.admin_client().try_set_asset(&rig.xlm(), &cfg).is_err());
    assert!(rig.admin_client().try_remove_asset(&rig.xlm()).is_err());
    assert!(rig
        .admin_client()
        .try_set_admin(&Address::generate(&rig.env))
        .is_err());
}

#[test]
fn stored_decimals_come_from_the_oracle_not_the_caller() {
    let rig = Rig::new(1000);
    let o = rig.oracle(8, 25_130_000, 990);
    let mut cfg = rig.config(&[&o], 1, 300, 100, Policy::Median);
    cfg.sources = vec![
        &rig.env,
        Source {
            oracle: o.address(),
            asset: rig.xlm(),
            decimals: 99,
        },
    ];
    rig.admin_client().set_asset(&rig.xlm(), &cfg);
    let stored = rig.admin_client().config(&rig.xlm()).unwrap();
    assert_eq!(stored.sources.get(0).unwrap().decimals, 8);
    assert_eq!(
        rig.feed().lastprice(&rig.xlm()),
        price(25_130_000_000_000, 990)
    );
}

#[test]
fn normalisation_overflow_is_failed_without_a_panic() {
    let rig = Rig::new(1000);
    let huge = rig.oracle(0, i128::MAX / 2, 990);
    let ok = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&huge, &ok], 1, 300, 100, Policy::Median);
    assert_eq!(rig.statuses(), [Status::Failed, Status::Ok]);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), price(100 * E12, 990));
}

#[test]
fn a_price_that_truncates_to_zero_is_non_positive() {
    let rig = Rig::new(1000);
    let tiny = rig.oracle(18, 5, 990);
    let ok = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&tiny, &ok], 1, 300, 100, Policy::Median);
    assert_eq!(rig.statuses(), [Status::NonPositive, Status::Ok]);
}

#[test]
fn deviation_arithmetic_overflow_fails_closed() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 10i128.pow(36), 990);
    let b = rig.oracle(14, 2 * 10i128.pow(36), 990);
    rig.configure(&[&a, &b], 2, 300, 10_000, Policy::Median);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), None);
}

#[test]
fn report_returns_the_same_readings_as_sources_status_and_emits_events() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 110 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    let status = rig.admin_client().sources_status(&rig.xlm());
    let reported = rig.admin_client().report(&rig.xlm());
    assert_eq!(status, reported);
    assert!(rig.events_contain(&Diverged {
        asset: rig.xlm(),
        readings: reported
    }));
}

#[test]
fn sources_status_emits_no_events() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 110 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    rig.admin_client().sources_status(&rig.xlm());
    assert_eq!(rig.router_events(), 0);
}

#[test]
fn event_topics_are_quorum_diverged_and_quorum_insuff() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 990);
    let b = rig.oracle(14, 110 * E12, 990);
    rig.configure(&[&a, &b], 2, 300, 100, Policy::Median);
    rig.admin_client().report(&rig.xlm());
    let all = rig.env.events().all();
    let event = all.filter_by_contract(&rig.router).events()[0].clone();
    let soroban_sdk::xdr::ContractEventBody::V0(body) = event.body;
    let topics: StdVec<String> = body
        .topics
        .iter()
        .take(2)
        .map(|t| match t {
            soroban_sdk::xdr::ScVal::Symbol(s) => s.to_utf8_string_lossy(),
            _ => String::from("?"),
        })
        .collect();
    assert_eq!(topics, [EVENT_NAMESPACE, EVENT_DIVERGED]);
    assert_eq!(body.topics.len(), 3);
}

#[test]
fn insufficient_event_topics_match_the_spec_constants() {
    let rig = Rig::new(1000);
    let a = rig.oracle(14, 100 * E12, 500);
    rig.configure(&[&a], 1, 300, 100, Policy::Median);
    rig.admin_client().report(&rig.xlm());
    let all = rig.env.events().all();
    let event = all.filter_by_contract(&rig.router).events()[0].clone();
    let soroban_sdk::xdr::ContractEventBody::V0(body) = event.body;
    let topics: StdVec<String> = body
        .topics
        .iter()
        .take(2)
        .map(|t| match t {
            soroban_sdk::xdr::ScVal::Symbol(s) => s.to_utf8_string_lossy(),
            _ => String::from("?"),
        })
        .collect();
    assert_eq!(topics, [EVENT_NAMESPACE, EVENT_INSUFFICIENT]);
}

#[test]
fn sep40_metadata_and_asset_listing() {
    let rig = Rig::new(1000);
    let feed = rig.feed();
    assert_eq!(feed.base(), usd());
    assert_eq!(feed.decimals(), 14);
    assert_eq!(feed.resolution(), 300);
    assert_eq!(feed.assets().len(), 0);
    let o = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&o], 1, 300, 100, Policy::Median);
    assert_eq!(feed.assets(), vec![&rig.env, rig.xlm()]);
    rig.configure(&[&o], 1, 300, 100, Policy::Median);
    assert_eq!(feed.assets().len(), 1);
}

#[test]
fn remove_asset_clears_config_and_listing() {
    let rig = Rig::new(1000);
    let o = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&o], 1, 300, 100, Policy::Median);
    rig.admin_client().remove_asset(&rig.xlm());
    assert_eq!(rig.admin_client().config(&rig.xlm()), None);
    assert_eq!(rig.feed().assets().len(), 0);
    assert_eq!(rig.feed().lastprice(&rig.xlm()), None);
}

#[test]
fn set_admin_hands_over_control() {
    let rig = Rig::new(1000);
    let new_admin = Address::generate(&rig.env);
    rig.admin_client().set_admin(&new_admin);
    let o = rig.oracle(14, 100 * E12, 990);
    let cfg = rig.config(&[&o], 1, 300, 100, Policy::Median);
    rig.admin_client().set_asset(&rig.xlm(), &cfg);
    let auths = rig.env.auths();
    assert_eq!(auths.last().unwrap().0, new_admin);
}

#[test]
fn price_and_prices_pass_through_to_the_first_source_with_normalisation() {
    let rig = Rig::new(1000);
    let first = MockOracle::custom(&rig.env, 8, 300);
    first.load_history(&rig.xlm(), &[("1.00", 700), ("1.10", 800), ("1.20", 900)]);
    let second = rig.oracle(14, 999 * E12, 990);
    rig.configure(&[&first, &second], 1, 300, 100, Policy::Median);
    let feed = rig.feed();
    assert_eq!(
        feed.price(&rig.xlm(), &850),
        price(110 * E12 / 100 * 100, 800)
    );
    let list = feed.prices(&rig.xlm(), &2).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(
        list.get(0).unwrap(),
        PriceData {
            price: 120 * E12 * 1_000_000 / 1_000_000 / 100 * 100,
            timestamp: 900
        }
    );
    assert_eq!(feed.price(&rig.xlm(), &100), None);
}

#[test]
fn passthrough_returns_none_when_the_first_source_is_broken() {
    let rig = Rig::new(1000);
    let first = rig.oracle(14, 100 * E12, 990);
    rig.configure(&[&first], 1, 300, 100, Policy::Median);
    first.set_broken(true);
    assert_eq!(rig.feed().price(&rig.xlm(), &1000), None);
    assert_eq!(rig.feed().prices(&rig.xlm(), &1), None);
}

#[test]
fn extend_ttl_is_callable_by_anyone() {
    let rig = Rig::without_auth_mocking(1000);
    rig.admin_client().extend_ttl();
}

#[test]
fn five_sources_fit_in_the_default_test_budget() {
    let rig = Rig::new(1000);
    let os: StdVec<MockOracle> = (0..5)
        .map(|i| rig.oracle(14, (100 + i) * E12, 990))
        .collect();
    let refs: StdVec<&MockOracle> = os.iter().collect();
    rig.configure(&refs, 3, 300, 500, Policy::Median);
    rig.env.cost_estimate().budget().reset_default();
    let got = rig.feed().lastprice(&rig.xlm());
    assert_eq!(got, price(102 * E12, 990));
    let cpu = rig.env.cost_estimate().budget().cpu_instruction_cost();
    let mem = rig.env.cost_estimate().budget().memory_bytes_cost();
    std::println!("five source lastprice: cpu={cpu} mem={mem}");
    assert!(cpu < 100_000_000, "cpu {cpu}");
}

#[test]
fn every_shared_vector_passes() {
    let vectors: serde_json::Value =
        serde_json::from_str(include_str!("../../../fixtures/vectors.json")).unwrap();
    let vectors = vectors.as_array().unwrap();
    assert!(vectors.len() >= 12);
    for v in vectors {
        let name = v["name"].as_str().unwrap();
        let request = &v["request"];
        let number = |key: &str| request[key].as_u64().unwrap();
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(number("now"));
        let out_decimals = number("out_decimals") as u32;
        let router = env.register(
            Router,
            (
                Address::generate(&env),
                usd(),
                out_decimals,
                DEFAULT_RESOLUTION,
            ),
        );
        let xlm = sym(&env, "XLM");
        let reads = request["sources"].as_array().unwrap();
        let oracles: StdVec<MockOracle> = reads
            .iter()
            .map(|read| {
                let oracle =
                    MockOracle::custom(&env, read["decimals"].as_u64().unwrap() as u32, 300);
                if read["state"] != "missing" {
                    let price = read["price"].as_str().map_or(1, |p| p.parse().unwrap());
                    oracle.set_raw(&xlm, price, read["timestamp"].as_u64().unwrap());
                }
                oracle
            })
            .collect();
        let mut sources = Vec::new(&env);
        for oracle in &oracles {
            sources.push_back(Source {
                oracle: oracle.address(),
                asset: xlm.clone(),
                decimals: 0,
            });
        }
        let policy = match request["policy"].as_str().unwrap() {
            "median" => Policy::Median,
            _ => Policy::FirstHealthy,
        };
        let client = RouterClient::new(&env, &router);
        client.set_asset(
            &xlm,
            &AssetConfig {
                sources,
                min_sources: number("min_sources") as u32,
                max_age: number("max_age"),
                max_deviation_bps: number("max_deviation_bps") as u32,
                policy,
            },
        );
        for (oracle, read) in oracles.iter().zip(reads) {
            if read["state"] == "broken" {
                oracle.set_broken(true);
            }
        }
        let got = PriceFeedClient::new(&env, &router).lastprice(&xlm);
        let want = v["expect"].as_object().map(|e| PriceData {
            price: e["price"].as_str().unwrap().parse().unwrap(),
            timestamp: e["timestamp"].as_u64().unwrap(),
        });
        assert_eq!(got, want, "vector {name:?}");
        let statuses: StdVec<&str> = v["statuses"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s.as_str().unwrap())
            .collect();
        let actual: StdVec<&str> = client
            .sources_status(&xlm)
            .iter()
            .map(|r| status_name(r.status))
            .collect();
        assert_eq!(actual, statuses, "statuses for vector {name:?}");
    }
}

fn status_name(status: Status) -> &'static str {
    match status {
        Status::Ok => "ok",
        Status::Stale => "stale",
        Status::Missing => "missing",
        Status::NonPositive => "non_positive",
        Status::Future => "future",
        Status::Failed => "failed",
    }
}
