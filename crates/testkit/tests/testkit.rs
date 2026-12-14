use quorum_testkit::*;
use soroban_sdk::{testutils::Ledger as _, Env};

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
#[should_panic(expected = "ledger time is 0, call snapshot.apply_time(&env) before loading")]
fn with_snapshot_panics_when_ledger_time_is_zero() {
    let env = Env::default();
    let snapshot = Snapshot::parse(SNAPSHOT);
    let _ = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
}
