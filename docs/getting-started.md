---
title: Getting started
nav_order: 2
---

# Getting started

## With Docker

Docker with Compose is the only requirement.

```
docker compose up
```

| Service | What it does |
|---|---|
| `demo` | Deploys three mock oracles, a router and a consumer on Stellar testnet, then walks through a stale source and a diverging source. No secrets needed. |
| `test-typescript` | Builds and tests every TypeScript package. |
| `test-rust` | Runs every Rust test, including the contracts. |
| `mcp` | Serves the MCP server on `http://localhost:3333/mcp`. |

Run one service with `docker compose up demo`. The demo needs network access to the testnet RPC and friendbot.

## Without Docker

You need Node 22.13 or newer and pnpm 11. Rust 1.98.1 and stellar-cli 30 or newer are only needed to change or rebuild the contracts, because built contracts are committed in `artifacts/`.

```
pnpm install
pnpm demo
```

The demo prints one numbered line per step and ends with a table of every contract id and transaction hash with explorer links. It generates a throwaway keypair in memory, funds it with friendbot and never writes the key to disk. A failed step never prints a success line, and a failing network call is retried three times before the demo exits with the failing step and URL.

## Environment variables

None are required for the demo.

| Variable | Used by | Meaning |
|---|---|---|
| `QUORUM_NETWORK` | CLI | `testnet` or `mainnet`, overridden by `--network` |
| `QUORUM_RPC_URL` | CLI, MCP | Soroban RPC endpoint, overrides the default for the network |
| `QUORUM_SOURCE_ACCOUNT` | CLI, MCP | A public key used as the simulation source. Optional, a random one works |
| `QUORUM_SECRET_KEY` | `deploy`, `mock`, MCP `mock_set` | A funded account secret key. Never required for the demo, never logged |
| `QUORUM_LIVE` | tests | Set to `1` to run the tests that call live contracts |
| `PORT` | MCP | Port of the MCP server, default 3333 |

Public RPC endpoints: testnet `https://soroban-testnet.stellar.org`, mainnet `https://mainnet.sorobanrpc.com`.

## Tests and artifacts

```
pnpm build && pnpm test
cargo test --workspace
pnpm artifacts          rebuild artifacts/, needs stellar-cli 30 or newer
pnpm artifacts:verify   fail if artifacts/ differs from a fresh build
```
