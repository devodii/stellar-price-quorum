---
title: Architecture
nav_order: 7
---

# Architecture

```
spec/quorum.openapi.yaml   shapes and enums, the single source of truth for data
contracts/
  mock-oracle/             SEP-40 oracle whose admin can set anything
  router/                  the quorum router, rules in src/rules.rs
  example-consumer/        a consumer that only knows SEP-40
crates/
  sep40/                   SEP-40 types and client
  types/                   contract types and shared constants
  testkit/                 the Rust test dependency
packages/
  types/                   types and zod schemas generated from the spec
  core/                    registry, RPC, checks, snapshots, deploy, mock, and the off chain quorum rules
  cli/                     the quorum binary
  mcp/                     the MCP server
registry/feeds.yaml        verified oracle metadata
fixtures/                  captured prices and shared test vectors
artifacts/                 built contract wasm with SHA256SUMS
```

## One place for each thing

- **Data shapes.** Enums, config files, the registry, snapshots and MCP tool inputs are defined in the OpenAPI spec. `pnpm codegen` runs `openapi-ts` and produces TypeScript types and zod schemas. CI fails when the generated files drift. Code never retypes a spec value as a string literal, and a test enforces that.
- **The rules.** Judging each source and combining them has to run on chain, so it lives in `contracts/router/src/rules.rs`. The CLI needs the same rules off chain to show what a router would do, so `packages/core/src/rules` repeats them in TypeScript. This is the one deliberate duplication. Both run `fixtures/vectors.json`, so a rule change that is not mirrored fails a test. A shared WebAssembly build was tried and removed because it added a crate, unsafe FFI and an artifact that is not byte identical across operating systems.
- **Constants.** They exist in `crates/types/src/lib.rs` and `packages/types/src/constants.ts`, and a test fails if they differ.
- **Contract binaries.** `artifacts/` holds the built wasm, so the demo needs only Node. `pnpm artifacts:verify` rebuilds and compares, and the Rust toolchain is pinned so hashes are reproducible.

## Conventions

Prices are `i128` in Rust and decimal strings or `bigint` in TypeScript, never floats. Commands live in `package.json` scripts, with no script directories. There are no code comments except where something cannot be read from the code.
