# Agent guide

## Working on Price Quorum

Run everything from the project root.

```
pnpm install --frozen-lockfile
pnpm codegen            # regenerate TypeScript types and zod schemas after editing spec/quorum.openapi.yaml
pnpm build && pnpm test # build and test every TypeScript package
pnpm changeset          # describe a change to be released; pnpm release publishes
cargo test --workspace  # test every Rust crate and contract
pnpm demo               # real testnet demo, needs network access and no secrets
pnpm artifacts          # rebuild packages/cli/artifacts, needs stellar-cli 30 or newer
pnpm artifacts:verify   # fail if packages/cli/artifacts differs from a fresh build
```

The rules for changing code:

- Shapes and enums live in `spec/quorum.openapi.yaml`. Never edit `packages/types/src/generated/`, and never retype a spec value as a string literal. CI fails when the generated files drift. The contract types in `crates/types` mirror the `Router*` schemas by hand, and the shared constants exist in `crates/types/src/lib.rs` and `packages/types/src/constants.ts`; a test fails if they differ.
- The quorum rules (classify, normalise, aggregate, validate) exist twice by necessity: in `contracts/router/src/rules.rs`, which runs on chain, and in `packages/core/src/rules`, which `quorum check` and the demo use off chain. Both run `fixtures/vectors.json`. When you change a rule, change both and add a vector.
- After changing any Rust that ends up in `packages/cli/artifacts/`, run `pnpm artifacts` and commit the result. CI runs `pnpm artifacts:verify`.
- There are no scripts directories or one-off runners. Commands live in `package.json` scripts.
- Shared test vectors are `fixtures/vectors.json`. Add a vector instead of a one-off test when you change a rule.
- No comments unless they explain something that cannot be read from the code, such as an escape hatch.
- Commits are atomic, `type: lowercase imperative subject`, no body, no em dashes, no AI attribution.
- Prices are `i128` in Rust and `bigint` or decimal strings in TypeScript. Never use floats for prices.
- Never write to mainnet from automated code. The mock oracle is testnet only.

## Working on a project that reads a price oracle

- Test against `quorum-testkit` and do not write a mock oracle. It gives you Reflector and RedStone shaped mocks, one line failure scenarios (`stale_by`, `drop_asset`, `skew_bps`, `set_zero`, `set_negative`, `set_broken`) and real price snapshots.
- Get oracle addresses and per oracle asset keys from the registry (`packages/core/registry/feeds.yaml`, the `list_feeds` MCP tool or `quorum check`), never from memory. Only entries with `verified: true` are safe to use.
- Read prices through the SEP-40 interface and handle `None`. Do not unwrap the result.
- To read several oracles, deploy a router with `quorum deploy` and point your contract at its address.
