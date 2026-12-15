---
title: MCP server
nav_order: 6
---

# MCP server

A Model Context Protocol server so your coding agent can look up verified oracles, read live prices and write oracle failure tests for your contract.

## Connect

A hosted server is available at:

```
https://mcp-production-0b1d8e1c.up.railway.app/mcp
```

Add it to your MCP client:

```json
{
  "price-quorum": { "url": "https://mcp-production-0b1d8e1c.up.railway.app/mcp" }
}
```

A client that only speaks stdio can bridge with `npx mcp-remote <url>`.

To run your own, install `@stellar-price-quorum/mcp` and run `quorum-mcp`. It serves on `http://localhost:3333/mcp`, or on `PORT`.

## Tools

| Tool | Input | Result |
|---|---|---|
| `list_feeds` | `asset?`, `network` | Verified oracles with address, decimals, base, resolution and the key for the asset |
| `get_price` | `asset`, `network` | Each oracle's price, age and status, the spread and the consensus |
| `snapshot` | `assets[]`, `network` | A snapshot fixture as JSON, to save as `fixtures/snapshot.json` |
| `test_template` | `scenarios[]` of `stale`, `missing`, `zero`, `diverged`, `broken`; `oracle_arg_name?` | Rust tests using the [testkit](testkit) |
| `router_config` | `assets[]`, `network`, `min_sources?`, `max_age?`, `max_deviation_bps?` | A `quorum.yaml` for the [router](router) |
| `mock_set` | `mock_address`, `asset`, `price`, `age_seconds?` | Sets a price on a testnet mock. Only works on a server you run with `QUORUM_SECRET_KEY` set |

Nothing here writes to mainnet or deploys a router.
