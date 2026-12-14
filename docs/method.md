---
title: Census method and limits
nav_order: 12
---

# Method and limits of the census

## What was done

A dataset of Soroban repos was scanned for contracts that read a price oracle. The dataset had 9,210 repos, or 8,984 after removing forks. The scan found 130 repos that read a price oracle and labelled each with the properties in [the census](census): provider, project type, whether it wrote its own mock, whether it reads one source, whether it checks staleness, and whether it unwraps the price `Option`.

The scanner is not part of Price Quorum. We publish only the aggregate results, and the tables on the census page are the complete record.

## Limits you should keep in mind

- Recall. Estimated index recall was 56.9%. Roughly four in ten matching repos were never indexed, so every count is a lower bound.
- Language. Only Rust was indexed.
- Labels. A repo is labelled "mainnet" if it mentions mainnet. That is a text match. It says nothing about deployment.
- Unknowns. Several questions have large Unknown columns, for example 73 of 130 for the single source question. Percentages computed over the whole 130 would mislead, so the README quotes the 57 repos we could classify.
- Repos, not protocols. One protocol can have several repos and one repo can read several oracles.
- Mocks. A repo that wrote its own mock oracle duplicated work. We do not claim those mocks are naive or wrong.

## What we do not claim

- That any repo in the census is deployed on mainnet.
- That the repos are protocols with users or value locked.
- That the numbers are exact.
