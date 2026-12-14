# Price Quorum

Test against realistic oracles, then ship behind more than one.

Price Quorum is a price feed devkit for [Soroban](https://soroban.stellar.org). It gives contracts that read a price oracle two things:

- **A testkit.** A realistic mock SEP-40 oracle with one line failure scenarios (stale, missing, zero, diverging, broken) and real price snapshots, so you stop writing your own mock.
- **A router.** A contract that reads several oracles, checks them against each other and exposes the same SEP-40 interface. Moving from one oracle to several is an address change.

It also ships a registry of verified oracles, a `quorum` CLI and an MCP server for coding agents.

## Try it

```
docker compose up
```

This runs the testnet demo, both test suites and the MCP server. The demo deploys three mock oracles, a router and a consumer on Stellar testnet, makes one source stale, makes another diverge, and prints every contract id and transaction. It needs no secrets.

Without Docker you need Node 22.13 or newer and pnpm 11:

```
pnpm install
pnpm demo
```

## Use the testkit

```toml
[dev-dependencies]
quorum-testkit = { git = "https://github.com/devodii/stellar-price-quorum" }
```

```rust
let env = Env::default();
let snapshot = Snapshot::parse(include_str!("../fixtures/snapshot.json"));
snapshot.apply_time(&env);

let oracle = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
let pool = register_pool(&env, &oracle.address());

advance_time(&env, 7200);
assert!(pool.try_borrow(/* ... */).is_err());
```

## Use the router

Describe the sources in `quorum.yaml`, deploy, then point your contract at the router address:

```yaml
version: 1
network: mainnet
assets:
  XLM:
    key: { other: XLM }
    min_sources: 2
    max_age: 900
    sources:
      - oracle: reflector-cex
      - oracle: redstone
```

```
QUORUM_SECRET_KEY=S... pnpm quorum deploy
```

## Documentation

Guides, the CLI and MCP reference, how the router decides, deployed testnet contracts and known limitations are in [docs](docs/index.md), published with GitHub Pages at https://devodii.github.io/stellar-price-quorum.

Price Quorum is not audited. See the [limitations](docs/limitations.md) before relying on it.

## License

MIT
