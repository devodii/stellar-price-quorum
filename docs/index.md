---
title: Home
nav_order: 1
---

# Price Quorum

Test against realistic oracles, then ship behind more than one.

Price Quorum is a price feed devkit for Soroban. It does two jobs:

1. **Testing.** A realistic mock oracle and one line failure scenarios, so teams stop writing their own mock.
2. **Production.** A router contract that reads several SEP-40 oracles, checks them against each other and exposes the same interface, so moving from one oracle to several is an address change.

A registry of verified oracle metadata, a CLI and an MCP server for coding agents sit around those two.

## Why

We scanned a dataset of 9,210 Soroban repos (8,984 after removing forks) and found 130 repos that read a price oracle. 106 of them wrote their own mock oracle, and 31 of the 57 we could classify read a single source. Most of them already check staleness, so the pitch is not that developers forget safety checks. It is that everyone rebuilds the same test double, and moving to several oracles should not need new code. See [the census](census) for the numbers and [the method](method) for what they cannot tell you. Counts are lower bounds.

## Try it

```
docker compose up
```

That runs the testnet demo, both test suites and the MCP server. Read [getting started](getting-started) for the pieces on their own.

## Pages

- [Getting started](getting-started) covers requirements, Docker and running locally.
- [The testkit](testkit) is the Rust dev dependency.
- [The router](router) explains the read algorithm and how to deploy it.
- [CLI](cli) and [MCP server](mcp) are the reference for the tooling.
- [Deployed contracts](deployed) lists real testnet contract ids and transactions.
- [Architecture](architecture) explains how the pieces fit together.
- [Prior art](prior-art), [limitations](limitations), [the census](census), [future work](future) and [the verification log](verification-log) close the loop.
