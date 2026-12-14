extern crate std;

use super::*;
use quorum_types::{DEFAULT_BASE_SYMBOL, DEFAULT_DECIMALS, DEFAULT_RESOLUTION};
use soroban_sdk::{testutils::Address as _, vec, Env, Symbol};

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
