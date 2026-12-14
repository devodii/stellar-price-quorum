use quorum_testkit::*;
use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, Address, Env};

const SNAPSHOT: &str = r#"{
  "version": 1,
  "network": "sample",
  "captured_at": 1765700000,
  "oracles": {
    "reflector": {
      "address": null,
      "decimals": 14,
      "resolution": 300,
      "base": "USD",
      "prices": {
        "XLM": [
          { "price": "25130000000000", "timestamp": 1765699800 },
          { "price": "25000000000000", "timestamp": 1765699500 }
        ],
        "USDC": [ { "price": "100000000000000", "timestamp": 1765699800 } ]
      }
    },
    "redstone": {
      "address": "CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF",
      "decimals": 8,
      "resolution": 43200,
      "base": "USD",
      "prices": { "XLM": [ { "price": "25140000", "timestamp": 1765690000 } ] }
    }
  }
}"#;

fn env_at_snapshot() -> (Env, Snapshot) {
    let env = Env::default();
    let snapshot = Snapshot::parse(SNAPSHOT);
    snapshot.apply_time(&env);
    (env, snapshot)
}

#[test]
fn scale_handles_whole_fractional_and_tiny_values() {
    assert_eq!(scale("0", 14), 0);
    assert_eq!(scale("1", 14), 100_000_000_000_000);
    assert_eq!(scale("0.2513", 14), 25_130_000_000_000);
    assert_eq!(scale("0.00000001", 8), 1);
    assert_eq!(scale("123456.789", 8), 12_345_678_900_000);
    assert_eq!(scale("123456.789", 3), 123_456_789);
    assert_eq!(scale("5", 0), 5);
    assert_eq!(scale("007.50", 2), 750);
}

#[test]
fn scale_allows_extra_decimals_only_when_they_are_zeros() {
    assert_eq!(scale("0.25130000", 4), 2513);
    assert_eq!(
        try_scale("0.25139", 4),
        Err(ScaleError::TooManyDecimals {
            input: "0.25139".into(),
            decimals: 4
        })
    );
    assert!(matches!(
        try_scale("0.000000001", 8),
        Err(ScaleError::TooManyDecimals { .. })
    ));
}

#[test]
fn scale_rejects_garbage() {
    for bad in [
        "", "abc", "1.2.3", ".5", "5.", "-1", "+1", " 1", "1 ", "1e5", "0x10", "1,5", ".",
    ] {
        assert!(try_scale(bad, 8).is_err(), "{bad:?} should be rejected");
    }
    assert_eq!(try_scale("", 8), Err(ScaleError::Empty));
}

#[test]
fn scale_reports_overflow() {
    assert!(matches!(
        try_scale("170141183460469231731687303715884105728", 0),
        Err(ScaleError::Overflow(_))
    ));
    assert_eq!(
        try_scale("170141183460469231731687303715884105727", 0),
        Ok(i128::MAX)
    );
    assert!(matches!(
        try_scale("1000000000000000000000000", 18),
        Err(ScaleError::Overflow(_))
    ));
    assert!(matches!(try_scale("1", 39), Err(ScaleError::Overflow(_))));
}

#[test]
#[should_panic(expected = "is not a plain decimal")]
fn set_price_panics_on_garbage() {
    let env = Env::default();
    MockOracle::custom(&env, 8, 60).set_price(&sym(&env, "XLM"), "twelve");
}

#[test]
fn rescale_scales_up_exactly_and_down_by_truncation() {
    assert_eq!(rescale(25_140_000, 8, 14), 25_140_000_000_000);
    assert_eq!(rescale(251_234_567_890_123_456, 18, 14), 25_123_456_789_012);
    assert_eq!(rescale(7, 14, 14), 7);
    assert_eq!(rescale(5, 18, 14), 0);
}

#[test]
fn presets_match_verified_values() {
    let env = Env::default();
    let reflector = MockOracle::reflector(&env);
    let c = reflector.client();
    assert_eq!((c.decimals(), c.resolution()), (14, 300));
    assert_eq!(c.base(), sym(&env, "USD"));
    let redstone = MockOracle::redstone(&env);
    let c = redstone.client();
    assert_eq!((c.decimals(), c.resolution()), (8, 43200));
}

#[test]
fn set_price_scales_to_oracle_decimals_and_uses_ledger_time() {
    let env = Env::default();
    env.ledger().set_timestamp(5000);
    let oracle = MockOracle::reflector(&env);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "0.2513");
    let last = oracle.client().lastprice(&xlm).unwrap();
    assert_eq!(
        last,
        PriceData {
            price: 25_130_000_000_000,
            timestamp: 5000
        }
    );
}

#[test]
fn works_without_the_caller_mocking_all_auths() {
    let env = Env::default();
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    assert!(oracle.client().try_set_price(&xlm, &1, &1).is_err());
}

#[test]
fn set_raw_and_load_history_record_in_order() {
    let env = Env::default();
    let oracle = MockOracle::custom(&env, 2, 60);
    let xlm = sym(&env, "XLM");
    oracle.load_history(&xlm, &[("1.00", 100), ("1.10", 200), ("1.20", 300)]);
    let c = oracle.client();
    assert_eq!(
        c.lastprice(&xlm).unwrap(),
        PriceData {
            price: 120,
            timestamp: 300
        }
    );
    assert_eq!(c.prices(&xlm, &3).unwrap().get(2).unwrap().price, 100);
    oracle.set_raw(&xlm, -7, 9);
    assert_eq!(
        c.lastprice(&xlm).unwrap(),
        PriceData {
            price: -7,
            timestamp: 9
        }
    );
}

#[test]
fn stale_by_moves_newest_record_back_from_ledger_time() {
    let env = Env::default();
    env.ledger().set_timestamp(10_000);
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    oracle.stale_by(&xlm, 7200);
    assert_eq!(oracle.client().lastprice(&xlm).unwrap().timestamp, 2800);
}

#[test]
#[should_panic(expected = "is lower than")]
fn stale_by_panics_when_it_would_underflow() {
    let env = Env::default();
    env.ledger().set_timestamp(100);
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    oracle.stale_by(&xlm, 101);
}

#[test]
fn advance_time_moves_the_clock_so_prices_age() {
    let env = Env::default();
    env.ledger().set_timestamp(1000);
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    advance_time(&env, 7200);
    assert_eq!(env.ledger().timestamp(), 8200);
    assert_eq!(oracle.client().lastprice(&xlm).unwrap().timestamp, 1000);
}

#[test]
fn drop_asset_makes_lastprice_none() {
    let env = Env::default();
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    oracle.drop_asset(&xlm);
    assert_eq!(oracle.client().lastprice(&xlm), None);
}

#[test]
fn skew_bps_moves_the_newest_price_and_keeps_its_timestamp() {
    let env = Env::default();
    env.ledger().set_timestamp(1000);
    let oracle = MockOracle::custom(&env, 2, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "100.00");
    oracle.skew_bps(&xlm, 500);
    let c = oracle.client();
    assert_eq!(
        c.lastprice(&xlm).unwrap(),
        PriceData {
            price: 10_500,
            timestamp: 1000
        }
    );
    oracle.skew_bps(&xlm, -1000);
    assert_eq!(c.lastprice(&xlm).unwrap().price, 9_450);
    assert_eq!(c.prices(&xlm, &10).unwrap().len(), 3);
}

#[test]
#[should_panic(expected = "no price")]
fn skew_bps_panics_without_a_price() {
    let env = Env::default();
    MockOracle::custom(&env, 8, 60).skew_bps(&sym(&env, "XLM"), 100);
}

#[test]
fn set_zero_and_set_negative_write_bad_prices() {
    let env = Env::default();
    env.ledger().set_timestamp(1000);
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "2");
    oracle.set_zero(&xlm);
    let c = oracle.client();
    assert_eq!(c.lastprice(&xlm).unwrap().price, 0);
    oracle.set_price(&xlm, "2");
    oracle.set_negative(&xlm);
    assert_eq!(c.lastprice(&xlm).unwrap().price, -200_000_000);
    let btc = sym(&env, "BTC");
    oracle.set_negative(&btc);
    assert_eq!(c.lastprice(&btc).unwrap().price, -1);
}

#[test]
fn set_broken_makes_reads_fail_until_cleared() {
    let env = Env::default();
    let oracle = MockOracle::custom(&env, 8, 60);
    let xlm = sym(&env, "XLM");
    oracle.set_price(&xlm, "1");
    oracle.set_broken(true);
    assert!(oracle.client().try_lastprice(&xlm).is_err());
    oracle.set_broken(false);
    assert!(oracle.client().try_lastprice(&xlm).is_ok());
}

#[test]
fn snapshot_parse_exposes_metadata() {
    let snapshot = Snapshot::parse(SNAPSHOT);
    assert_eq!(snapshot.captured_at(), 1_765_700_000);
    assert_eq!(snapshot.network(), "sample");
    assert_eq!(snapshot.oracle_ids(), vec!["redstone", "reflector"]);
}

#[test]
#[should_panic(expected = "snapshot is not valid snapshot json")]
fn snapshot_parse_panics_on_bad_json() {
    Snapshot::parse("{ not json");
}

#[test]
#[should_panic(expected = "unsupported snapshot version")]
fn snapshot_parse_panics_on_unknown_version() {
    Snapshot::parse(&SNAPSHOT.replace("\"version\": 1", "\"version\": 2"));
}

#[test]
fn with_snapshot_loads_every_asset_in_time_order() {
    let (env, snapshot) = env_at_snapshot();
    let oracle = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
    let c = oracle.client();
    let xlm = sym(&env, "XLM");
    assert_eq!(
        c.lastprice(&xlm).unwrap(),
        PriceData {
            price: 25_130_000_000_000,
            timestamp: 1_765_699_800
        }
    );
    assert_eq!(
        c.prices(&xlm, &2).unwrap().get(1).unwrap().price,
        25_000_000_000_000
    );
    assert_eq!(
        c.lastprice(&sym(&env, "USDC")).unwrap().price,
        100_000_000_000_000
    );
    assert_eq!(c.assets().len(), 2);
}

#[test]
fn with_snapshot_rescales_to_the_mock_decimals() {
    let (env, snapshot) = env_at_snapshot();
    let oracle = MockOracle::custom(&env, 8, 60).with_snapshot(&snapshot, "reflector");
    assert_eq!(
        oracle.client().lastprice(&sym(&env, "XLM")).unwrap().price,
        25_130_000
    );
    let wide = MockOracle::custom(&env, 18, 60).with_snapshot(&snapshot, "redstone");
    assert_eq!(
        wide.client().lastprice(&sym(&env, "XLM")).unwrap().price,
        251_400_000_000_000_000
    );
}

#[test]
fn with_snapshot_mapped_loads_under_a_stellar_key_and_skips_the_rest() {
    let (env, snapshot) = env_at_snapshot();
    let token = Asset::Stellar(Address::generate(&env));
    let oracle = MockOracle::redstone(&env).with_snapshot_mapped(
        &snapshot,
        "redstone",
        &[("XLM", token.clone())],
    );
    let c = oracle.client();
    assert_eq!(c.lastprice(&token).unwrap().price, 25_140_000);
    assert_eq!(c.lastprice(&sym(&env, "XLM")), None);
    assert_eq!(c.assets().len(), 1);
}

#[test]
#[should_panic(expected = "has no prices for")]
fn with_snapshot_mapped_panics_on_unknown_symbol() {
    let (env, snapshot) = env_at_snapshot();
    let _ = MockOracle::redstone(&env).with_snapshot_mapped(
        &snapshot,
        "redstone",
        &[("DOGE", sym(&env, "DOGE"))],
    );
}

#[test]
#[should_panic(expected = "snapshot has no oracle")]
fn with_snapshot_panics_on_unknown_oracle() {
    let (env, snapshot) = env_at_snapshot();
    let _ = MockOracle::reflector(&env).with_snapshot(&snapshot, "pyth");
}

#[test]
#[should_panic(expected = "ledger time is 0, call snapshot.apply_time(&env) before loading")]
fn with_snapshot_panics_when_ledger_time_is_zero() {
    let env = Env::default();
    let snapshot = Snapshot::parse(SNAPSHOT);
    let _ = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
}

#[test]
#[should_panic(expected = "ledger time is 0, call snapshot.apply_time(&env) before loading")]
fn with_snapshot_mapped_panics_when_ledger_time_is_zero() {
    let env = Env::default();
    let snapshot = Snapshot::parse(SNAPSHOT);
    let _ = MockOracle::reflector(&env).with_snapshot_mapped(
        &snapshot,
        "reflector",
        &[("XLM", sym(&env, "XLM"))],
    );
}

#[test]
fn snapshot_data_ages_after_advance_time() {
    let (env, snapshot) = env_at_snapshot();
    let oracle = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
    advance_time(&env, 7200);
    let last = oracle.client().lastprice(&sym(&env, "XLM")).unwrap();
    assert_eq!(env.ledger().timestamp() - last.timestamp, 7200 + 200);
}

#[test]
fn usd_is_the_symbol_keyed_usd_asset_and_works_as_a_base() {
    let env = Env::default();
    assert_eq!(usd(), sym(&env, "USD"));
    let oracle = MockOracle::new(
        &env,
        OracleConfig {
            decimals: 8,
            resolution: 60,
            base: usd(),
        },
    );
    assert_eq!(oracle.client().base(), usd());
    let usd_asset = usd();
    oracle.set_price(&usd_asset, "1");
    assert_eq!(
        oracle.client().lastprice(&sym(&env, "USD")).unwrap().price,
        100_000_000
    );
}
