---
title: Limits
nav_order: 7
---

# Limits

- **Not audited.** Do not put real value behind it yet.
- **`price` and `prices` are not cross checked.** They pass through to the router's first source. Only `lastprice` combines sources.
- **No outlier rejection.** With `median`, if healthy sources disagree by more than `max_deviation_bps` the router returns no price, even when one source is clearly the outlier.
- **The router returns `None` instead of guessing.** Your contract must handle `None`.
- **Events from a failed transaction are discarded.** Use `report` from a keeper to record a disagreement.
- **Five sources per asset.** On testnet a five source read costs about 4 million instructions.
- **The mock oracle is for testnet and tests.** Nothing deploys it to mainnet.
- **`quorum check` repeats the router's rules in TypeScript** to show what a router would answer. The contract is authoritative, and shared test vectors keep the two in agreement.
- **Mainnet deploys** have only been exercised in tests. Try on testnet first.

## Related work

`sep-40-oracle` defines the SEP-40 trait and a basic test mock. Blend's `oracle-aggregator` routes each asset to one source with a deviation check. The `safe-oracle` crate has staleness, deviation and circuit breaker checks. Price Quorum adds a testkit with oracle faithful presets and real snapshots, a router that takes several sources and returns a median, a registry of verified oracle keys, and agent tooling.
