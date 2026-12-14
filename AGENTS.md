# Agent guide

## Working in this repo

Run everything from the repo root.

```
pnpm install --frozen-lockfile
pnpm codegen            # regenerate Rust and TypeScript types after editing spec/quorum.openapi.yaml
pnpm build && pnpm test # typecheck and test every TypeScript package
cargo test --workspace  # test every Rust crate and contract
pnpm demo               # real testnet demo, needs network access and no secrets
scripts/build-artifacts.sh [--verify | --verify-contracts]   # rebuild artifacts/, needs stellar-cli 30 or newer
```

The rules for changing code:

- One source of truth. Shapes, enums and constants live in `spec/quorum.openapi.yaml`. Never edit `crates/types/src/generated.rs` or `packages/types/src/generated/`, and never retype a spec value as a string literal. CI fails when the generated files drift.
- The quorum rules (classify, normalise, aggregate, validate) live only in `crates/eval`. TypeScript reaches them through `packages/eval`, which calls the same code compiled to `artifacts/quorum_eval.wasm`. Do not reimplement them in TypeScript.
- After changing any Rust that ends up in `artifacts/`, run `scripts/build-artifacts.sh` and commit the result. CI runs `--verify-contracts`. `quorum_eval.wasm` is not byte identical across operating systems, so CI checks it by running the shared vectors through it.
- Shared test vectors are `fixtures/vectors.json`. Add a vector instead of a one-off test when you change a rule.
- No comments unless they explain something that cannot be read from the code, such as an escape hatch.
- Commits are atomic, `type: lowercase imperative subject`, no body, no em dashes, no AI attribution.
- Prices are `i128` in Rust and `bigint` or decimal strings in TypeScript. Never use floats for prices.
- Never write to mainnet from automated code. The mock oracle is testnet only.

## Working in another repo that reads a price oracle

- Test against `quorum-testkit` and do not write a mock oracle. It gives you Reflector and RedStone shaped mocks, one line failure scenarios (`stale_by`, `drop_asset`, `skew_bps`, `set_zero`, `set_negative`, `set_broken`) and real price snapshots.
- Get oracle addresses and per oracle asset keys from the registry (`registry/feeds.yaml`, the `list_feeds` MCP tool or `quorum check`), never from memory. Only entries with `verified: true` are safe to use.
- Read prices through the SEP-40 interface and handle `None`. Do not unwrap the result.
- To read several oracles, deploy a router with `quorum deploy` and point your contract at its address.
