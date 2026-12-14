# Future work

Things we considered and left out of this release.

- Outlier rejection in the median. With the median policy, disagreement beyond the threshold among healthy sources returns no price, even if only one source is the outlier. Dropping the outlier and continuing needs a rule for how many sources may be dropped.
- A cross-checked `price` and `prices`. Both pass through to the first source today.
- TWAP, confidence intervals and market hours schedules.
- Upgradeable routers. Each team deploys its own router so nobody has to trust a shared admin key.
- Chainlink and Pyth adapters.
- A GitHub Action that runs `quorum check` in CI.
- Reading RedStone's dedicated per asset feeds, which are not SEP-40 and report millisecond timestamps.
- Publishing the crates and packages to crates.io and npm.
