---
title: Verification log
nav_order: 12
---

# Verification log

Entries below were verified on 2026-12-14 by calling the live contracts through read-only simulation, unless a source URL says otherwise.

## Registry and oracle facts (TypeScript side)

- Networks: testnet and mainnet both run protocol 30 (`getVersionInfo` on `https://soroban-testnet.stellar.org`, Horizon root on both networks).
- Oracle list source: https://developers.stellar.org/docs/data/oracles/oracle-providers. Every contract id in `registry/feeds.yaml` comes from that page and was then called live.
- Reflector, all three public contracts on both networks: `decimals() = 14`, `resolution() = 300`. CEX and FX contracts have base `Other("USD")`. The DEX contract has a Stellar contract base, the USDC token contract (`CCW67TSZ...` on mainnet, `CA2E53VH...` on testnet), so it cannot be mixed with USD based oracles in one router: the router rejects it with `BaseMismatch`. `quorum check` therefore only compares oracles with the same base.
- RedStone SEP-40 contract exists on mainnet only: `decimals() = 8`, `resolution() = 43200` (12 hours), base `Other("USD")`, keys are `Asset::Stellar(<token contract>)`. The documented testnet addresses are a multi-feed adapter and per-asset feeds, not SEP-40 contracts (`base`, `assets` and `resolution` all trap), so `redstone` has no testnet contract in the registry.
- RedStone BTC and ETH are dedicated per-asset feeds with their own interface (`read_price_and_timestamp`, millisecond timestamps, no `lastprice`), so they are not SEP-40 and are left out of the registry.
- Reflector DEX on testnet lists nine asset contracts that are not deployed token contracts (`symbol()` traps), and none of the five v1 assets resolve there, so no v1 key is registered for `reflector-dex` on testnet.
- `reflector-fx` serves fiat symbols (EUR, GBP, ...), none of the five v1 assets. It stays in the registry as an oracle with no v1 keys.
- Reflector `prices(asset, N)` returns newest first and returns `N + 1` records for `N >= 1` (checked for N = 1, 2, 3, 5, 10). `prices(asset, 0)` returns `None`. `price(asset, t)` returns the newest record with timestamp `<= t`. `snapshot` therefore slices the newest `N` and stores them oldest first.
- Registry keys are only listed where `lastprice` returned a value on that network. Reflector CEX serves XLM, USDC, BTC, ETH and EURC by symbol. Reflector DEX (mainnet) serves XLM, USDC and EURC by token contract. RedStone (mainnet) serves XLM, USDC and EURC by token contract.
- A live test (`QUORUM_LIVE=1 pnpm --filter @price-quorum/core test`) re-checks every registry entry against the contracts.

## RPC

- Simulation from a source account that does not exist works on both networks, so no `QUORUM_SOURCE_ACCOUNT` is needed. A random key is generated per process unless `QUORUM_SOURCE_ACCOUNT` is set.
- Mainnet default RPC is `https://mainnet.sorobanrpc.com`, listed on https://developers.stellar.org/docs/data/apis/rpc/providers. `https://soroban-rpc.mainnet.stellar.gateway.fm` also answered healthy. `QUORUM_RPC_URL` overrides.
- Ages in `check` use the latest ledger close time from `getHealth`, falling back to the local clock.

## Decisions and assumptions

- ASSUMPTION: Node 22.13 or newer. `@stellar/stellar-sdk` 17 requires Node 22.12 and pnpm 11 requires 22.13. SDK 15 runs on Node 20 but predates protocol 30. The plan said Node 20+; CI runs Node 22.
- ASSUMPTION: default `max_age` of 600 seconds applies to every source in `quorum check`. RedStone updates on deviation or a 12 hour heartbeat, so it can legitimately look stale at 600 seconds (EURC was 6 hours old). Set a larger `max_age` per asset in `quorum.yaml` when RedStone is a source.
- Spread overflow in the median policy is reported as `diverged`, matching the contract (`evaluate` in `crates/eval`). The generated `FailReason` still lists `overflow`, which no code path emits.
- `normalize` returns `None` when `10^|from - to|` does not fit in `i128`, in both directions, matching `crates/eval`.
- `min_sources` defaults to `min(2, number of sources)` when omitted from `quorum.yaml`.
- Snapshot ids: `reflector-cex` is stored as `reflector`; other oracles keep their registry id. Only USD based oracles are captured.
- Snapshot records are stored oldest first so loading them in order leaves the newest record last.

## Contracts and shared logic (Rust side)

- ASSUMPTION: `soroban-sdk` 30.0.0 matches protocol 30, which both networks run (`getVersionInfo` on testnet, Horizon root on both). `sep-40-oracle` 1.4.0 depends on `soroban-sdk` 25, so its types cannot be reused. `quorum-sep40` defines the identical `Asset`, `PriceData` and `PriceFeedClient`.
- Building contracts needs stellar-cli 30 or newer (`soroban-sdk` refuses older). 
- The Rust toolchain is pinned to 1.98.1 so `artifacts/` hashes are reproducible. `pnpm artifacts:verify` rebuilds and fails on any difference from the committed files. It passed from a second directory on macOS and in CI on Linux.
- Reflector `prices(asset, N)` returns `N + 1` records. The mock returns exactly `N`, as SEP-40 reads, and returns newest first like Reflector. No Price Quorum code calls `prices` on a real oracle.
- Hardening beyond the plan: a price that scales to zero or less after normalisation is `NonPositive` (the plan only checked the raw price), because a zero minimum would otherwise divide by zero in the spread calculation. Spread arithmetic overflow withholds the price as `Diverged`. The even count median is `a + (b - a) / 2`, equal to `(a + b) / 2` without overflow. Spread is truncated to whole basis points.
- With the median policy any disagreement beyond the threshold among healthy sources returns `None`, even when one source is the outlier. Outlier rejection is future work.
- `report` and `lastprice` both emit `diverged` and `insuff` events. Events emitted inside a transaction that later fails are discarded, so `report` exists to record a disagreement in its own transaction.
- Resource use of `lastprice` with five sources, native test budget: about 0.6 million CPU instructions and 0.35 MB memory, far below the 400 million instruction limit. `MAX_SOURCES` stays 5.
- The quorum rules exist twice, in Rust inside the router and in TypeScript in `packages/core/src/rules`, because the contract must run them on chain and the CLI needs them off chain. A shared WebAssembly build was tried and removed: it added a crate, unsafe FFI, a second build target and an artifact that is not byte identical across operating systems. `fixtures/vectors.json` is the contract between the two.
