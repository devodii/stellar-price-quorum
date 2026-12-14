---
title: Oracles
nav_order: 5
---

# Oracles

The registry lists oracles whose settings were read from the live contracts. `quorum`, the MCP server and `router_config` only use these entries.

| Id | Provider | Networks | Decimals | Update interval | Quoted in |
|---|---|---|---|---|---|
| `reflector-cex` | Reflector, external exchanges | mainnet, testnet | 14 | 5 min | USD |
| `reflector-dex` | Reflector, Stellar DEX | mainnet, testnet | 14 | 5 min | USDC |
| `reflector-fx` | Reflector, fiat rates | mainnet, testnet | 14 | 5 min | USD |
| `redstone` | RedStone | mainnet | 8 | 12 hours or on deviation | USD |

## Assets

| Asset | `reflector-cex` | `reflector-dex` | `redstone` |
|---|---|---|---|
| XLM | yes | yes | yes |
| USDC | yes | yes | yes |
| EURC | yes | yes | yes |
| BTC | yes | | |
| ETH | yes | | |

Each oracle names an asset differently: a symbol on some, a token contract address on others. The registry holds the right key for each, so `sources: - oracle: reflector-cex` is enough. `reflector-fx` serves fiat currencies such as EUR and GBP.

## Notes

- A router has one base asset. `reflector-dex` quotes in USDC, so a USD router rejects it with `BaseMismatch`. `quorum check` only compares oracles that share a base.
- RedStone updates on a price move or at least every 12 hours. At the default 600 second `max_age` it can look stale, so raise `max_age` when RedStone is a source.
- RedStone's BTC and ETH feeds use a different, non SEP-40 interface and are not supported.
- Chainlink and Pyth are not supported.

You can also use any SEP-40 contract directly:

```yaml
sources:
  - address: C...
    key: { other: XLM }
```
