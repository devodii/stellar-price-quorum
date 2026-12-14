---
title: The testkit
nav_order: 3
---

# The testkit

`quorum-testkit` is a Rust dev dependency. It registers a mock SEP-40 oracle natively in a Soroban test `Env`, so no wasm is needed, and wraps it in a small API.

```toml
[dev-dependencies]
quorum-testkit = { git = "https://github.com/devodii/stellar-price-quorum" }
```

The crate is not published to crates.io.

## A test a team can copy

```rust
let env = Env::default();
let snapshot = Snapshot::parse(include_str!("../fixtures/snapshot.json"));
snapshot.apply_time(&env);

let reflector = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
let other = MockOracle::custom(&env, 8, 60);
other.set_price(&sym(&env, "XLM"), "0.1198");

let pool = register_pool(&env, &reflector.address());

advance_time(&env, 7200);
assert!(pool.try_borrow(/* ... */).is_err());
```

`examples/consumer-test.rs` in the source is a complete version that compiles and passes.

## Building mocks

| Call | Result |
|---|---|
| `MockOracle::reflector(&env)` | 14 decimals, 300 second resolution, base USD, as the Reflector contracts report |
| `MockOracle::redstone(&env)` | 8 decimals, 43200 second resolution, base USD, as RedStone reports |
| `MockOracle::custom(&env, decimals, resolution)` | Base USD |
| `MockOracle::new(&env, OracleConfig { .. })` | Any base |

## Setting prices

Prices are decimal strings such as `"0.2513"`. They are scaled to the oracle's decimals with no float math. Extra decimals are accepted only when they are zeros, and garbage input panics with a clear message.

| Call | Result |
|---|---|
| `set_price(&asset, "0.2513")` | Appends a record stamped with the ledger time |
| `set_raw(&asset, price, timestamp)` | Appends any `i128` at any time |
| `load_history(&asset, &[("1.0", 100), ..])` | Appends records oldest first |

## Failure scenarios

| Call | Result |
|---|---|
| `stale_by(&asset, seconds)` | The newest record is `seconds` old |
| `drop_asset(&asset)` | `lastprice` returns `None` |
| `skew_bps(&asset, 500)` | A new record 5% above the newest one |
| `set_zero(&asset)`, `set_negative(&asset)` | A zero or negative price |
| `set_broken(true)` | Every read traps |
| `advance_time(&env, seconds)` | Moves the ledger clock, so every oracle you stop updating goes stale |

## Real price snapshots

`quorum snapshot XLM USDC --network mainnet` captures real prices into `fixtures/snapshot.json`. `with_snapshot(&snapshot, "reflector")` loads every asset of one captured oracle. `with_snapshot_mapped` loads symbols under `Asset::Stellar` keys. Call `snapshot.apply_time(&env)` first: a test `Env` starts at ledger time 0 and loading a snapshot at time 0 panics with a message that says so. The committed snapshot says in its `network` field whether it is captured (`mainnet`) or made up (`sample`).

The admin calls the testkit makes use narrow per call auth mocking, so your own contract's authorization is still checked for real.
