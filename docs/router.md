---
title: Router
nav_order: 3
---

# Router

The router is a SEP-40 contract that reads several oracles for each asset, checks them against each other and returns one price. A consumer that reads one oracle starts reading several by changing one address.

## Deploy it

Describe the sources in `quorum.yaml`. A source is a registry id or a raw SEP-40 address.

```yaml
version: 1
network: mainnet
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

```
export QUORUM_SECRET_KEY=S...
npx @stellar-price-quorum/cli deploy
```

`deploy` uploads the router, configures every asset, writes the router address back into `quorum.yaml` and prints the transaction hashes. On mainnet it asks for `--yes`. Then give your contract the router address instead of the oracle address. Nothing else changes, because the router implements SEP-40.

[`quorum status`](cli#deploy-and-status) shows each source as the router sees it.

## Settings

| Field | Meaning |
|---|---|
| `policy` | `median` (default) or `first_healthy` |
| `min_sources` | Healthy sources needed before it answers, default 2 |
| `max_age` | Seconds before a price counts as stale, default 600 |
| `max_deviation_bps` | Largest spread between healthy sources, default 100 (1%) |
| `sources` | One to five oracles |

Mixed decimals are fine. Each price is scaled to the router's decimals.

## How it decides

For `lastprice(asset)` the router calls each source with `try_lastprice`, so one oracle trapping never traps the router, then judges each result:

| Status | When |
|---|---|
| `Ok` | A positive, fresh price, scaled to the router's decimals |
| `Stale` | Older than `max_age` |
| `Future` | More than 60 seconds ahead of the ledger |
| `Missing` | The oracle returned `None` |
| `NonPositive` | Zero or negative |
| `Failed` | The call trapped, or scaling overflowed |

Then:

- Fewer than `min_sources` healthy: no price.
- `first_healthy`: the first healthy price.
- `median`: if the highest and lowest healthy prices differ by more than `max_deviation_bps`, no price. Otherwise the median, or the mean of the middle two, stamped with the oldest healthy timestamp.

When the router returns no price it returns `None`, so your contract must handle `None`. It never guesses.

## Seeing disagreements

`sources_status(asset)` returns each source's reading without side effects. `report(asset)` returns the same and emits `("quorum", "diverged", asset)` or `("quorum", "insuff", asset)` events when the router would withhold a price. Call `report` from a keeper to record a disagreement on chain: events emitted inside a transaction that later fails are discarded, so your consumer's own failed call will not leave one behind.

## Admin

`set_asset`, `remove_asset` and `set_admin` need the admin. `set_asset` rejects an empty or oversized source list, bad thresholds, duplicate sources, and any oracle whose base asset differs from the router's. It reads each source's decimals itself instead of trusting the caller. Each team deploys its own router. There is no upgrade function, so nobody has to trust a shared admin key.
