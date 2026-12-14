---
title: Status and limitations
nav_order: 10
---

# Status and limitations

Everything unfinished or deliberately limited:

- **Not audited.** Do not put real value behind it.
- **`price` and `prices` pass through** to the first configured source with no cross check.
- **No outlier rejection.** With the median policy, disagreement beyond the threshold among healthy sources returns no price, even if only one source is the outlier.
- **Events are lost with a failing transaction.** If a consumer panics when `lastprice` returns `None`, the events emitted in that transaction are discarded. Use `report` to record a disagreement in its own transaction.
- **Supported oracles.** Reflector (CEX, DEX and FX contracts) on mainnet and testnet, and RedStone's SEP-40 contract on mainnet only. The Reflector DEX contract is quoted in USDC, not USD, so it cannot share a router with USD oracles. Chainlink and Pyth are not supported. RedStone's BTC and ETH feeds are not SEP-40.
- **RedStone freshness.** It updates on a deviation or a 12 hour heartbeat, so a short `max_age` can mark it stale.
- **The mock oracle is testnet only.** Nothing deploys it to mainnet.
- **Rules are implemented twice**, in Rust and in TypeScript, and tied together by shared test vectors. See [architecture](architecture).
- **The snapshot is captured, not sample.** `fixtures/snapshot.json` says `"network": "mainnet"` and holds prices read from the live oracles. Its values age, so tests use it with `apply_time`.
- **`quorum deploy` and `quorum status`** were exercised on testnet only. The mainnet deploy path is covered by tests and has never run against mainnet.
- **The census numbers are lower bounds** from a Rust only index with an estimated recall of 56.9%. "Mainnet" in the scan means a project mentions mainnet, not that it is deployed there.
