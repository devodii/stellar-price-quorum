---
title: The census
nav_order: 11
---

# Census of Soroban repos that read a price oracle

Aggregate numbers only. No repo is named. Read [method](method) for how the numbers were produced and what they cannot tell you.

## Scope

- 9,210 Soroban repos in the dataset, 8,984 after removing forks.
- 130 repos whose contracts read a price oracle.

All counts are lower bounds. Estimated index recall was 56.9% and only Rust was indexed, so repos we did not see are missing. "Mainnet" in the scan means a repo mentions mainnet, not that anything is deployed there. Nothing here says these repos are live protocols.

## Findings about the 130 repos

| Question | True | False | Unknown |
|---|---|---|---|
| Wrote their own mock oracle | 106 | 22 | 2 |
| Reads a single oracle source | 31 | 26 | 73 |
| No staleness check | 13 | 102 | 15 |
| Unwraps the price `Option` | 21 | 95 | 14 |

Reading the table:

- 106 of 130 repos wrote their own mock oracle. That is duplicated effort, not a defect in the mocks.
- 31 of the 57 repos we could classify read a single source (31 true plus 26 false). 73 could not be classified.
- Most repos that we could judge do check staleness. The pitch is not that developers forget safety checks.

## By oracle

| Oracle | Repos |
|---|---|
| Reflector | 56 |
| Unnamed (the code takes an oracle address and never names a provider) | 69 |
| Pyth | 6 |
| RedStone | 6 |
| Band | 1 |
| Chainlink | 0 |

These add up to 138, more than 130, so some repos are counted under more than one oracle.

## By type

| Type | Repos |
|---|---|
| Lending | 55 |
| Vault | 39 |
| DEX | 16 |
| Other | 14 |
| Perps | 5 |

These add up to 129.

## Other facts

- 31 of the 130 ship their own oracle contract while also reading another.

## What this means for the product

- The testkit is the lead feature because so many repos build their own mock.
- 69 repos are address agnostic, so a router that exposes the standard interface fits how they already work: moving from one oracle to several is an address change.
