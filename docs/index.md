---
title: Overview
nav_order: 1
---

# Price Quorum

Test against realistic oracles, then ship behind more than one.

If your Soroban contract reads a price oracle, Price Quorum gives you:

- **`quorum-testkit`**, a Rust test dependency with a realistic mock oracle, one line failure scenarios (stale, missing, zero, diverging, broken) and real price snapshots.
- **A router contract** that reads several SEP-40 oracles, checks them against each other and exposes the same SEP-40 interface. Moving from one oracle to several is an address change.
- **`quorum`**, a CLI to compare oracles, capture snapshots and deploy a router.
- **An MCP server** so coding agents can look up verified oracles, read live prices and write the tests.

## Start here

| I want to | Go to |
|---|---|
| Test my contract against oracle failures | [Testkit](testkit) |
| Read several oracles from one address | [Router](router) |
| See which oracles agree right now | [CLI](cli) |
| Let my coding agent do this | [MCP server](mcp) |
| Know which oracles and assets are supported | [Oracles](oracles) |

Price Quorum is not audited. Read [Limits](limits) before relying on it.
