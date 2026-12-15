# Price Quorum

Test against realistic oracles, then ship behind more than one.

If your Soroban contract reads a price oracle, Price Quorum gives you a testkit with one line oracle failures, a router that reads several SEP-40 oracles and checks them against each other, a CLI and an MCP server for coding agents.

## Test your contract

```toml
[dev-dependencies]
quorum-testkit = { git = "https://github.com/devodii/stellar-price-quorum", tag = "v0.1.0" }
```

```rust
let oracle = MockOracle::reflector(&env).with_snapshot(&snapshot, "reflector");
let pool = register_pool(&env, &oracle.address());

advance_time(&env, 7200);
assert!(pool.try_borrow(/* ... */).is_err());
```

Mocks for Reflector and RedStone, stale, missing, zero, diverging and trapping oracles, and real price snapshots. See the [testkit guide](https://devodii.github.io/stellar-price-quorum/testkit).

## Read several oracles

```yaml
# quorum.yaml
version: 1
network: mainnet
assets:
  XLM:
    key: { other: XLM }
    min_sources: 2
    sources:
      - oracle: reflector-cex
      - oracle: redstone
```

```
QUORUM_SECRET_KEY=S... npx @stellar-price-quorum/cli deploy
```

Point your contract at the router address. It implements SEP-40, so nothing else changes. See the [router guide](https://devodii.github.io/stellar-price-quorum/router).

## Compare oracles from the terminal

```
npx @stellar-price-quorum/cli check XLM USDC --network mainnet
```

## Use it from your coding agent

```json
{ "price-quorum": { "url": "https://mcp-production-0b1d8e1c.up.railway.app/mcp" } }
```

## Documentation

https://devodii.github.io/stellar-price-quorum

Price Quorum is not audited. Read the [limits](https://devodii.github.io/stellar-price-quorum/limits) before relying on it.

## Run everything

```
docker compose up
```

One command provisions the whole project from a clean clone. It installs dependencies, regenerates the types from `spec/quorum.openapi.yaml`, builds every package, then runs the testnet demo (three mock oracles, a router and a consumer, no secrets needed), the TypeScript and Rust test suites, and the MCP server on http://localhost:3333/mcp. Docker is the only requirement. Run one part with `docker compose up demo`, `test-typescript`, `test-rust` or `mcp`.

## Contributing

See [AGENTS.md](AGENTS.md) for the project rules.

## License

MIT
