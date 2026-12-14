---
title: CLI
nav_order: 5
---

# CLI

The binary is `quorum`. Run it from a clone of the source with `pnpm quorum <command>`.

Global flags: `--network <testnet|mainnet>`, `--rpc <url>`, `--json`, `--config <path>` (default `./quorum.yaml`).

Exit codes: `0` success, `1` a check found no consensus, `2` usage, config or network error.

## check

```
quorum check XLM USDC --network mainnet
```

Without a `quorum.yaml` it checks the named assets against every verified registry oracle on the network that shares the router base, with a 600 second max age and 100 bps max deviation. With one, it applies each asset's own thresholds. It prints one table per asset with each oracle's price, age and status, then the spread in basis points and the consensus price, or the reason there is none. Exit code 1 when any asset has no consensus. `--json` prints the machine readable result.

Flags it can raise: `stale`, `missing`, `non_positive`, `future`, `failed`, `diverged`, `insufficient_sources`, `single_source`, `decimals_differ` and `resolution_differs`. The last three are informational.

RedStone updates on a deviation or a 12 hour heartbeat, so it can legitimately look stale at 600 seconds. Raise `max_age` per asset in `quorum.yaml` when RedStone is a source.

## snapshot

```
quorum snapshot XLM USDC BTC ETH EURC --network mainnet --out fixtures/snapshot.json
```

Reads each asset from each verified USD registry oracle and writes the fixture the [testkit](testkit) loads. `--records <n>` keeps up to n records per asset.

## deploy and status

```
QUORUM_SECRET_KEY=S... quorum deploy --network testnet --fund
quorum status
```

`deploy` uploads the router from `artifacts/`, creates it, configures every asset in `quorum.yaml`, writes the router address back into the file and prints contract ids and transaction hashes. `--fund` funds the account with friendbot on testnet. Mainnet needs `--yes`. `status` calls `sources_status` on the router in `quorum.yaml` and prints each source as the router sees it.

## demo

```
pnpm demo
```

Runs the [testnet demo](getting-started).

## mock

Testnet only. Every `mock` command refuses any other network before doing anything, and the mock oracle is never deployed to mainnet. All of them need `QUORUM_SECRET_KEY`.

| Command | Result |
|---|---|
| `quorum mock deploy [--decimals 14] [--resolution 300] [--fund]` | Deploys a mock with you as admin and USD as base |
| `quorum mock set XLM 0.2513 --mock C... [--age 7200]` | Writes a price scaled to the mock's decimals, optionally made that many seconds old |
| `quorum mock drop XLM --mock C...` | Removes an asset |
| `quorum mock break [on\|off] --mock C...` | Makes every read trap, or behave again |
| `quorum mock mirror XLM USDC --mock C...` | Copies the last mainnet price from the first verified USD registry oracle (`reflector-cex`) into the mock, stamped with the testnet ledger time |
