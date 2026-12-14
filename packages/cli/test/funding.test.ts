import { Keypair } from '@stellar/stellar-sdk';
import * as core from '@price-quorum/core';
import { Network } from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CliError } from '../src/errors.js';
import { ensureFunded } from '../src/funding.js';

const signer = Keypair.random();

function context(network: Network, getAccount: () => Promise<unknown>): core.RpcContext {
  return { network, url: 'http://rpc.test', server: { getAccount } } as unknown as core.RpcContext;
}

afterEach(() => vi.restoreAllMocks());

describe('ensureFunded', () => {
  it('does nothing when the account exists', async () => {
    const fund = vi.spyOn(core, 'fundWithFriendbot').mockResolvedValue();
    await ensureFunded(
      context(Network.TESTNET, async () => ({})),
      signer,
      true,
    );
    expect(fund).not.toHaveBeenCalled();
  });

  it('funds a missing testnet account when asked to', async () => {
    const fund = vi.spyOn(core, 'fundWithFriendbot').mockResolvedValue();
    await ensureFunded(
      context(Network.TESTNET, () => Promise.reject(new Error('gone'))),
      signer,
      true,
    );
    expect(fund).toHaveBeenCalledWith(signer.publicKey());
  });

  it('explains how to fund a missing testnet account otherwise', async () => {
    const fund = vi.spyOn(core, 'fundWithFriendbot').mockResolvedValue();
    const missing = context(Network.TESTNET, () => Promise.reject(new Error('gone')));
    await expect(ensureFunded(missing, signer, false)).rejects.toThrow(/fund it or pass --fund/);
    expect(fund).not.toHaveBeenCalled();
  });

  it('never funds on mainnet', async () => {
    const fund = vi.spyOn(core, 'fundWithFriendbot').mockResolvedValue();
    const missing = context(Network.MAINNET, () => Promise.reject(new Error('gone')));
    await expect(ensureFunded(missing, signer, true)).rejects.toThrow(CliError);
    expect(fund).not.toHaveBeenCalled();
  });
});
