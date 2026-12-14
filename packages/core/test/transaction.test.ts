import { Account, Keypair, Operation } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeployError } from '../src/errors.js';
import { submit, wasmHash } from '../src/transaction.js';
import { fakeContext, ORACLE } from './support.js';

const signer = Keypair.random();
const operation = Operation.invokeContractFunction({
  contract: ORACLE,
  function: 'decimals',
  args: [],
});

function serverWith(overrides: Record<string, unknown>) {
  return {
    getAccount: vi.fn(async () => new Account(signer.publicKey(), '1')),
    simulateTransaction: vi.fn(async () => ({ error: 'HostError: boom' })),
    ...overrides,
  };
}

afterEach(() => vi.useRealTimers());

describe('wasmHash', () => {
  it('is the sha256 of the bytes', () => {
    expect(wasmHash(new Uint8Array([])).toString('hex')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('submit', () => {
  it('does not retry a failed simulation and reports it as a deploy error', async () => {
    const server = serverWith({});
    await expect(submit(fakeContext(server), signer, operation)).rejects.toThrow(DeployError);
    expect(server.simulateTransaction).toHaveBeenCalledTimes(1);
  });

  it('retries transport failures and gives up with a deploy error', async () => {
    vi.useFakeTimers();
    const server = serverWith({ getAccount: vi.fn().mockRejectedValue(new Error('timeout')) });
    const outcome = expect(
      submit(fakeContext(server), signer, operation, { attempts: 3 }),
    ).rejects.toThrow(
      new RegExp(`localhost:8000: could not load account ${signer.publicKey()}: timeout`),
    );
    await vi.runAllTimersAsync();
    await outcome;
    expect(server.getAccount).toHaveBeenCalledTimes(3);
  });
});
