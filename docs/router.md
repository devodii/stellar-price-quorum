---
title: The router
nav_order: 4
---

# The router

The router is a SEP-40 contract that reads several oracles for each asset, checks them against each other and exposes the same interface. A consumer that reads one oracle starts reading several by changing one address.

## Configure it

`quorum.yaml` describes the router. Sources are registry ids or raw SEP-40 addresses, and the registry knows each oracle's key for each asset.

```yaml
version: 1
network: mainnet
base: USD
decimals: 14
resolution: 300
router: null
assets:
  XLM:
    key: { other: XLM }
    policy: median
    min_sources: 2
    max_age: 900
    max_deviation_bps: 100
    sources:
      - oracle: reflector-cex
      - oracle: redstone
```

Deploy it with `quorum deploy`, which needs `QUORUM_SECRET_KEY`. It writes the router address back into `quorum.yaml`. Then point your contract at that address. On mainnet it prints a summary and requires `--yes`.

## How a read works

`lastprice(asset)` does this:

1. Load the asset config. If there is none, return `None`.
2. For each source, call the oracle with `try_lastprice`, so a trap in one oracle never traps the router. Judge the result:

| Status | When |
|---|---|
| `Failed` | The call trapped, or scaling overflowed |
| `Missing` | The oracle returned `None` |
| `NonPositive` | The price is zero or negative, before or after scaling |
| `Future` | The timestamp is more than 60 seconds ahead of the ledger |
| `Stale` | The price is older than `max_age` |
| `Ok` | Otherwise, scaled to the router's decimals |

3. If fewer than `min_sources` are `Ok`, emit `insuff` and return `None`.
4. With `first_healthy`, return the first `Ok` reading and stop.
5. With `median`, compute the spread between the highest and lowest healthy price in basis points. Above `max_deviation_bps`, emit `diverged` and return `None`. Otherwise return the median, using the mean of the two middle values for an even count, stamped with the oldest healthy timestamp.

The router fails closed: whenever it is unsure it returns `None`. Spread arithmetic that overflows counts as a divergence.

`base`, `assets`, `decimals` and `resolution` are the configured values. `price` and `prices` pass through to the first source, scaled, with no cross check.

## Admin and views

`set_asset` validates the config in order: admin auth, one to five sources, `min_sources` between 1 and the number of sources, a positive `max_age`, `max_deviation_bps` between 1 and 10000, and no duplicate `(oracle, asset)` pair. Then it asks every source for `decimals()` and `base()`, rejects a base that differs from the router's with `BaseMismatch`, and stores the decimals it read, ignoring whatever the caller passed. There is no upgrade function: each team deploys its own router so nobody has to trust a shared admin key.

| Function | Who | Result |
|---|---|---|
| `set_asset`, `remove_asset`, `set_admin` | admin | Manage assets |
| `config(asset)` | anyone | The stored config |
| `sources_status(asset)` | anyone | Each source as the router sees it, without events |
| `report(asset)` | anyone | The same readings, and emits the events |
| `extend_ttl()` | anyone | Extends storage lifetime |

Events: `("quorum", "diverged", asset)` and `("quorum", "insuff", asset)`, each carrying the readings. If a consumer panics when `lastprice` returns `None`, its whole transaction fails and the events are discarded. That is what `report` is for: anyone can put a disagreement on chain in its own transaction.

Errors: `InvalidConfig`, `TooManySources`, `DuplicateSource`, `BaseMismatch`, `SourceUnreachable`, `AssetNotConfigured`.

## Cost

On testnet, a `lastprice` read through a router with five sources simulates at about 4.0 million instructions and 14 ledger entries, far under the network limits.
