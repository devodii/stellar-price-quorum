---
title: CLI
nav_order: 4
---

# CLI

```
npx @stellar-price-quorum/cli <command>
```

or install it once with `npm install -g @stellar-price-quorum/cli` and run `quorum <command>`.

Options for every command: `--network <testnet|mainnet>`, `--rpc <url>`, `--json`, `--config <path>` (default `./quorum.yaml`). Exit code `0` means success, `1` means a check found no consensus, `2` means a usage, config or network error.

## check

```
quorum check XLM USDC --network mainnet
```

Reads each asset from every verified oracle on the network and prints each price, its age and status, the spread in basis points and the consensus price, or the reason there is none. With a `quorum.yaml` it applies that file's thresholds. Without one it uses a 600 second max age and 100 bps max deviation. Use `--json` for machine readable output.

## snapshot

```
quorum snapshot XLM USDC BTC --network mainnet --out fixtures/snapshot.json
```

Captures real prices into the fixture the [testkit](testkit) loads. `--records <n>` keeps several records per asset.

## deploy and status

```
export QUORUM_SECRET_KEY=S...
quorum deploy --network testnet --fund
quorum status
```

`deploy` creates a [router](router) for `quorum.yaml`. `--fund` funds the account with friendbot on testnet, and mainnet needs `--yes`. `status` prints each source as the router sees it.

## mock

Mock oracles for testnet integration tests. Every command refuses any network but testnet, and needs `QUORUM_SECRET_KEY`.

| Command | Result |
|---|---|
| `quorum mock deploy [--decimals 14] [--resolution 300] [--fund]` | Deploy a mock oracle you administer |
| `quorum mock set XLM 0.2513 --mock C... [--age 7200]` | Write a price, optionally already that many seconds old |
| `quorum mock drop XLM --mock C...` | Remove an asset |
| `quorum mock break [on\|off] --mock C...` | Make every read trap, or stop |
| `quorum mock mirror XLM --mock C...` | Copy the current mainnet `reflector-cex` price into the mock |

## Environment

| Variable | Meaning |
|---|---|
| `QUORUM_SECRET_KEY` | Funded account secret for `deploy` and `mock`. Never logged |
| `QUORUM_NETWORK` | Default network |
| `QUORUM_RPC_URL` | Soroban RPC endpoint, instead of the public default |
