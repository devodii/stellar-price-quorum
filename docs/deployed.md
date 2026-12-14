---
title: Deployed contracts
nav_order: 8
---

# Deployed contracts

These contracts are on Stellar testnet. They are the result of one run of `pnpm demo` on 2026-12-15 with the committed contract builds. Every run of the demo deploys a fresh set, and the mock oracles are never deployed to mainnet.

| Contract | Address | Creation |
|---|---|---|
| mock-a (14 decimals) | [`CC435NG3JT2WROTZ36HSSHOLTX76QVPE2UX3PNPGIQFQNEFV3EVPTQFV`](https://stellar.expert/explorer/testnet/contract/CC435NG3JT2WROTZ36HSSHOLTX76QVPE2UX3PNPGIQFQNEFV3EVPTQFV) | [`2ab63565f0e7`](https://stellar.expert/explorer/testnet/tx/2ab63565f0e791e5a2ea64c0b21402a20362994d12d0d1b70b957adf6ec80b25) |
| mock-b (8 decimals) | [`CAMKOPMERFNSZEFN4W3S6LRZFBCZC3IZFPGNC25U453DKF2VCAYD6SGJ`](https://stellar.expert/explorer/testnet/contract/CAMKOPMERFNSZEFN4W3S6LRZFBCZC3IZFPGNC25U453DKF2VCAYD6SGJ) | [`f2af8c924a1f`](https://stellar.expert/explorer/testnet/tx/f2af8c924a1f957c61f2ace68db992989fcaa42b1b3aa7fc504d39a9333e994a) |
| mock-c (18 decimals) | [`CAALMIDZJEQF3DYO3DXCUYQJFUWRZHFL7R4RQIBXHEWJNLEEABHQHJHP`](https://stellar.expert/explorer/testnet/contract/CAALMIDZJEQF3DYO3DXCUYQJFUWRZHFL7R4RQIBXHEWJNLEEABHQHJHP) | [`b2ce91514ecd`](https://stellar.expert/explorer/testnet/tx/b2ce91514ecdf55e65daf7ddc8bc88d90cfbf6a0835e53348b73a086e95b1c56) |
| router | [`CCP3KUBOLEFNIWIASJFYZKF3UY7UOZ3HJUKVQYKYJNR6FZWTNKL757C5`](https://stellar.expert/explorer/testnet/contract/CCP3KUBOLEFNIWIASJFYZKF3UY7UOZ3HJUKVQYKYJNR6FZWTNKL757C5) | [`720f14c5e2cf`](https://stellar.expert/explorer/testnet/tx/720f14c5e2cf893bcfc1d38b680f57b3521e04761701e78e2ead690e6a8f2608) |
| example consumer | [`CDRX26M3Q3Y7M7GC6JBSLBXL3ORAHR7PJD76GZ5ICSBKCQRBJEAJQJ73`](https://stellar.expert/explorer/testnet/contract/CDRX26M3Q3Y7M7GC6JBSLBXL3ORAHR7PJD76GZ5ICSBKCQRBJEAJQJ73) | [`f86b3e8fc546`](https://stellar.expert/explorer/testnet/tx/f86b3e8fc546254cc40c0126e9cf7d0d515f073831bddde89767097746eaba3a) |

The router reads the three mocks for XLM and USDC with the median policy, a minimum of two sources, a 600 second max age and a 100 bps max deviation. The mocks were seeded from the captured mainnet snapshot, scaled to each mock's decimals.

## What the run shows

1. With all three sources healthy, the router returned 0.11980677 USD for XLM.
2. After mock-a was set two hours stale, the router excluded it and returned 0.11977032 from the other two.
3. After mock-b was skewed by 5%, the healthy sources disagreed by more than 100 bps. The router returned no price and the consumer returned `PriceUnavailable`.
4. Calling `report` put the `diverged` event on chain in its own transaction.

| Step | Transaction |
|---|---|
| Configure XLM on the router | [`cb1e1d9417e3`](https://stellar.expert/explorer/testnet/tx/cb1e1d9417e343190264504828378594dfea38c49d82e0a75be4e705c5e9ac63) |
| Configure USDC on the router | [`e131927e5709`](https://stellar.expert/explorer/testnet/tx/e131927e57099eba263b86dccf115a9032d8848a2d6bc9d1de86860291362887) |
| Set mock-a two hours stale | [`eaa5d74be381`](https://stellar.expert/explorer/testnet/tx/eaa5d74be381ee457222db053f0bc75b012e5bb8a67a1dd0be548b5d9f0ad828) |
| Skew mock-b by 5% | [`30b89b409b84`](https://stellar.expert/explorer/testnet/tx/30b89b409b84e4128943a077ec644e735c8bab257d262c4f335b582e8be8c056) |
| Call `report`, which emits the `diverged` event | [`8c6d9b637944`](https://stellar.expert/explorer/testnet/tx/8c6d9b6379443a24e97960bd394506c80b8fabb8f948e570c64df162122e92a6) |
