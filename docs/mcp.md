---
title: MCP server
nav_order: 6
---

# MCP server

A Model Context Protocol server for coding agents, built with `mcp-handler`. It serves streamable HTTP on `http://localhost:3333/mcp`.

```
docker compose up mcp
```

or without Docker:

```
pnpm --filter @price-quorum/mcp start
```

Add it to an MCP client:

```json
{
  "price-quorum": { "url": "http://localhost:3333/mcp" }
}
```

A client that only speaks stdio can bridge with `npx mcp-remote http://localhost:3333/mcp`.

Tool inputs are validated with the schemas generated from the OpenAPI spec. No tool writes to mainnet and no tool deploys a router.

| Tool | Input | Returns |
|---|---|---|
| `list_feeds` | `asset?`, `network` | Verified oracles with address, decimals, base, resolution and the key for the asset. Unverified entries are never returned |
| `get_price` | `asset`, `network` | Each source's price, age and status, the spread in basis points and the consensus or the reason there is none |
| `snapshot` | `assets[]`, `network`, `out_path?` | Writes a fixture file and returns its path and a summary |
| `test_template` | `scenarios[]` from `stale`, `missing`, `zero`, `diverged`, `broken`; `oracle_arg_name?` | Rust test code using `quorum-testkit` for those scenarios |
| `router_config` | `assets[]`, `network`, `min_sources?`, `max_age?`, `max_deviation_bps?` | A `quorum.yaml` as text |
| `mock_set` | `mock_address`, `asset`, `price`, `age_seconds?` | The transaction hash. Testnet only and needs `QUORUM_SECRET_KEY` in the server's environment, otherwise it refuses |
