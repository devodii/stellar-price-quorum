---
title: Testkit
nav_order: 2
---

# Testkit

`quorum-testkit` registers a mock SEP-40 oracle natively in a Soroban test `Env`, so tests need no wasm and no network.

## Install

Add it as a dev dependency from a release tag:

```toml
[dev-dependencies]
quorum-testkit = { git = "https://github.com/devodii/stellar-price-quorum", tag = "v0.1.0" }
```

It pins `soroban-sdk = "=30.0.0"`, so your contract must use the same version.

## Write a test

```rust
use quorum_testkit::{advance_time, sym, MockOracle, Snapshot};
use soroban_sdk::Env;

#[test]
fn rejects_a_stale_price() {
    let env = Env::default();
    let snapshot = Snapshot::parse(include_str!("../fixtures/snapshot.json"));
    snapshot.apply_time(&env);

    let oracle = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
    let pool = register_pool(&env, &oracle.address());

    advance_time(&env, 7200);
    assert!(pool.try_borrow(/* ... */).is_err());
}
```

`register_pool` stands for however your contract takes an oracle address. Create `fixtures/snapshot.json` with [`quorum snapshot`](cli#snapshot).

## Mocks

| Call | Result |
|---|---|
| `MockOracle::reflector(&env)` | 14 decimals, 300 second resolution, base USD, as Reflector reports |
| `MockOracle::redstone(&env)` | 8 decimals, 43200 second resolution, base USD, as RedStone reports |
| `MockOracle::custom(&env, decimals, resolution)` | Base USD |
| `MockOracle::new(&env, OracleConfig { .. })` | Any base |

## Prices

Prices are decimal strings such as `"0.2513"`, scaled to the oracle's decimals without floats. Extra decimals are accepted only when they are zeros, and bad input panics with a clear message.

| Call | Result |
|---|---|
| `set_price(&asset, "0.2513")` | A record stamped with the ledger time |
| `set_raw(&asset, price, timestamp)` | Any `i128` at any time |
| `load_history(&asset, &[("1.0", 100), ..])` | Records, oldest first |

## Failures

| Call | Result |
|---|---|
| `stale_by(&asset, seconds)` | The newest record is that old |
| `drop_asset(&asset)` | `lastprice` returns `None` |
| `skew_bps(&asset, 500)` | A new record 5% above the newest one |
| `set_zero(&asset)`, `set_negative(&asset)` | A zero or negative price |
| `set_broken(true)` | Every read traps |
| `advance_time(&env, seconds)` | Moves the ledger clock, so every oracle you stop updating goes stale |

## Snapshots

`with_snapshot(&snapshot, "reflector")` loads every asset of one captured oracle. `with_snapshot_mapped` loads symbols under `Asset::Stellar` keys. Call `snapshot.apply_time(&env)` first: a test `Env` starts at ledger time 0, and loading a snapshot there panics with a message that says so.

The admin calls the testkit makes use narrow auth mocking, so your own contract's authorization is still checked for real.
