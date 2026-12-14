extern crate std;

use super::*;
use quorum_types::{DEFAULT_BASE_SYMBOL, DEFAULT_DECIMALS, DEFAULT_RESOLUTION};
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _,
    },
    vec, Env, Symbol,
};

struct Ctx {
    env: Env,
    id: Address,
}

fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let base = Asset::Other(Symbol::new(&env, DEFAULT_BASE_SYMBOL));
    let id = env.register(
        MockOracle,
        (admin.clone(), base, DEFAULT_DECIMALS, DEFAULT_RESOLUTION),
    );
    Ctx { env, id }
}

fn client(c: &Ctx) -> MockOracleClient<'_> {
    MockOracleClient::new(&c.env, &c.id)
}

fn is_broken<T, E, I>(r: Result<Result<T, E>, Result<soroban_sdk::Error, I>>) -> bool {
    let code = soroban_sdk::Error::from_contract_error(MockError::OracleBroken as u32);
    matches!(r, Err(Ok(e)) if e == code)
}

fn sym(env: &Env, s: &str) -> Asset {
    Asset::Other(Symbol::new(env, s))
}

#[test]
fn constructor_sets_sep40_metadata() {
    let c = setup();
    let o = client(&c);
    assert_eq!(o.base(), sym(&c.env, "USD"));
    assert_eq!(o.decimals(), 14);
    assert_eq!(o.resolution(), 300);
    assert_eq!(o.assets().len(), 0);
}

#[test]
fn lastprice_returns_newest_record() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    assert_eq!(o.lastprice(&xlm), None);
    o.set_price(&xlm, &100, &1000);
    o.set_price(&xlm, &200, &1300);
    assert_eq!(
        o.lastprice(&xlm),
        Some(PriceData {
            price: 200,
            timestamp: 1300
        })
    );
}

#[test]
fn price_returns_newest_record_at_or_before_timestamp() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    o.set_price(&xlm, &100, &1000);
    o.set_price(&xlm, &200, &1300);
    o.set_price(&xlm, &300, &1600);
    assert_eq!(o.price(&xlm, &1600).unwrap().price, 300);
    assert_eq!(o.price(&xlm, &1599).unwrap().price, 200);
    assert_eq!(o.price(&xlm, &1300).unwrap().price, 200);
    assert_eq!(o.price(&xlm, &1000).unwrap().price, 100);
    assert_eq!(o.price(&xlm, &999), None);
    assert_eq!(o.price(&sym(&c.env, "BTC"), &2000), None);
}

#[test]
fn prices_returns_newest_first_and_caps_at_records() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    for i in 1..=5u64 {
        o.set_price(&xlm, &(i as i128 * 10), &(i * 300));
    }
    let got = o.prices(&xlm, &3).unwrap();
    assert_eq!(got.len(), 3);
    assert_eq!(got.get(0).unwrap().price, 50);
    assert_eq!(got.get(1).unwrap().price, 40);
    assert_eq!(got.get(2).unwrap().price, 30);
    assert_eq!(o.prices(&xlm, &50).unwrap().len(), 5);
    assert_eq!(o.prices(&xlm, &0), None);
    assert_eq!(o.prices(&sym(&c.env, "BTC"), &3), None);
}

#[test]
fn assets_lists_each_asset_with_records_once() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    let btc = sym(&c.env, "BTC");
    o.set_price(&xlm, &1, &1);
    o.set_price(&xlm, &2, &2);
    o.set_price(&btc, &3, &3);
    assert_eq!(o.assets(), vec![&c.env, xlm, btc]);
}

#[test]
fn set_price_accepts_zero_negative_and_any_timestamp() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    o.set_price(&xlm, &0, &0);
    assert_eq!(o.lastprice(&xlm).unwrap().price, 0);
    o.set_price(&xlm, &-5, &u64::MAX);
    assert_eq!(
        o.lastprice(&xlm),
        Some(PriceData {
            price: -5,
            timestamp: u64::MAX
        })
    );
}

#[test]
fn set_prices_appends_a_batch() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    let btc = sym(&c.env, "BTC");
    o.set_prices(&vec![
        &c.env,
        (xlm.clone(), 10i128, 100u64),
        (btc.clone(), 20i128, 200u64),
        (xlm.clone(), 11i128, 300u64),
    ]);
    assert_eq!(o.lastprice(&xlm).unwrap().price, 11);
    assert_eq!(o.lastprice(&btc).unwrap().price, 20);
    assert_eq!(o.prices(&xlm, &10).unwrap().len(), 2);
}

#[test]
fn set_latest_timestamp_rewrites_only_the_newest_record() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    o.set_price(&xlm, &10, &1000);
    o.set_price(&xlm, &20, &1300);
    o.set_latest_timestamp(&xlm, &50);
    assert_eq!(
        o.lastprice(&xlm),
        Some(PriceData {
            price: 20,
            timestamp: 50
        })
    );
    assert_eq!(o.prices(&xlm, &2).unwrap().get(1).unwrap().timestamp, 1000);
}

#[test]
fn set_latest_timestamp_without_records_fails() {
    let c = setup();
    let o = client(&c);
    let r = o.try_set_latest_timestamp(&sym(&c.env, "XLM"), &1);
    let code = soroban_sdk::Error::from_contract_error(MockError::NoRecords as u32);
    assert!(matches!(r, Err(Ok(e)) if e == code));
}

#[test]
fn remove_asset_clears_records_and_listing() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    let btc = sym(&c.env, "BTC");
    o.set_price(&xlm, &1, &1);
    o.set_price(&btc, &2, &2);
    o.remove_asset(&xlm);
    assert_eq!(o.lastprice(&xlm), None);
    assert_eq!(o.assets(), vec![&c.env, btc]);
    o.set_price(&xlm, &3, &3);
    assert_eq!(o.lastprice(&xlm).unwrap().price, 3);
}

#[test]
fn history_is_capped_and_drops_the_oldest() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    for i in 1..=40u64 {
        o.set_price(&xlm, &(i as i128), &i);
    }
    let all = o.prices(&xlm, &100).unwrap();
    assert_eq!(all.len(), MOCK_MAX_RECORDS);
    assert_eq!(all.get(0).unwrap().price, 40);
    assert_eq!(all.get(MOCK_MAX_RECORDS - 1).unwrap().price, 9);
    assert_eq!(o.price(&xlm, &8), None);
}

#[test]
fn set_decimals_and_resolution_update_metadata() {
    let c = setup();
    let o = client(&c);
    o.set_decimals(&8);
    o.set_resolution(&60);
    assert_eq!(o.decimals(), 8);
    assert_eq!(o.resolution(), 60);
}

#[test]
fn broken_mode_makes_every_read_trap_and_can_be_cleared() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    o.set_price(&xlm, &1, &1);
    o.set_broken(&true);
    assert!(is_broken(o.try_base()));
    assert!(is_broken(o.try_assets()));
    assert!(is_broken(o.try_decimals()));
    assert!(is_broken(o.try_resolution()));
    assert!(is_broken(o.try_price(&xlm, &1)));
    assert!(is_broken(o.try_prices(&xlm, &1)));
    assert!(is_broken(o.try_lastprice(&xlm)));
    o.set_broken(&false);
    assert_eq!(o.lastprice(&xlm).unwrap().price, 1);
}

#[test]
fn admin_functions_require_the_admin_signature() {
    let env = Env::default();
    let id = env.register(
        MockOracle,
        (
            Address::generate(&env),
            sym(&env, "USD"),
            DEFAULT_DECIMALS,
            DEFAULT_RESOLUTION,
        ),
    );
    let o2 = MockOracleClient::new(&env, &id);
    let xlm = sym(&env, "XLM");
    assert!(o2.try_set_price(&xlm, &1, &1).is_err());
    assert!(o2
        .try_set_prices(&vec![&env, (xlm.clone(), 1i128, 1u64)])
        .is_err());
    assert!(o2.try_set_latest_timestamp(&xlm, &1).is_err());
    assert!(o2.try_remove_asset(&xlm).is_err());
    assert!(o2.try_set_decimals(&8).is_err());
    assert!(o2.try_set_resolution(&1).is_err());
    assert!(o2.try_set_broken(&true).is_err());
}

#[test]
fn stellar_asset_keys_are_distinct_from_symbol_keys() {
    let c = setup();
    let o = client(&c);
    let token = Asset::Stellar(Address::generate(&c.env));
    o.set_price(&token, &7, &7);
    assert_eq!(o.lastprice(&token).unwrap().price, 7);
    assert_eq!(o.lastprice(&sym(&c.env, "XLM")), None);
}

#[test]
fn writes_extend_instance_and_record_ttl() {
    let c = setup();
    let o = client(&c);
    let xlm = sym(&c.env, "XLM");
    o.set_price(&xlm, &1, &1);
    c.env.as_contract(&c.id, || {
        assert!(c.env.storage().instance().get_ttl() >= TTL_EXTEND_TO - 1);
        assert!(
            c.env
                .storage()
                .persistent()
                .get_ttl(&Key::Records(xlm.clone()))
                >= TTL_EXTEND_TO - 1
        );
    });
}
