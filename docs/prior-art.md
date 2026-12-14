---
title: Prior art
nav_order: 8
---

# Prior art

- **`sep-40-oracle` crate** defines the SEP-40 trait and ships a basic test mock behind a `testutils` feature. We define identical types locally because the crate depends on an older `soroban-sdk`.
- **`blend-capital/oracle-aggregator`** routes each asset to one source oracle, with a max age and a deviation check against that same source's previous price.
- **`safe-oracle` crate** is a Rust library with staleness, deviation, an optional secondary oracle cross check and a circuit breaker.
- **Stellar Oracle Shield**, an SCF submission, has a circuit breaker and stress simulations. Its status is unknown to us.

What Price Quorum adds: a general test dependency with oracle faithful presets and real price snapshots, a router that takes several sources and returns a median, a registry of asset keys per oracle, and agent tooling.

Staleness checks, deviation checks, circuit breakers and a basic SEP-40 mock are not new, and we do not claim them as new.
