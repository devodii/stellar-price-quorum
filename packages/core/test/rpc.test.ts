import { xdr } from '@stellar/stellar-sdk';
import { Network } from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetworkError, SimulationError } from '../src/errors.js';
import { DEFAULT_RPC, getServer, latestLedgerTime, simulateRead, withRetry } from '../src/rpc.js';
import { fakeContext, ORACLE, SOURCE_ACCOUNT } from './support.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('withRetry', () => {
  const fast = { baseDelayMs: 0 };

  it('returns the first success without retrying', async () => {
    const fn = vi.fn().mockResolvedValue('done');
    await expect(withRetry(fn, fast)).resolves.toBe('done');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries until the attempt limit and rethrows the last error', async () => {
    const fn = vi.fn().mockRejectedValue(new NetworkError('down'));
    await expect(withRetry(fn, { ...fast, attempts: 3 })).rejects.toThrow('down');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('recovers when a later attempt succeeds', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new NetworkError('blip')).mockResolvedValue(7);
    await expect(withRetry(fn, fast)).resolves.toBe(7);
  });

  it('does not retry simulation errors by default', async () => {
    const fn = vi.fn().mockRejectedValue(new SimulationError('trap'));
    await expect(withRetry(fn, fast)).rejects.toThrow(SimulationError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('honours a custom retry predicate', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('fatal'));
    await expect(withRetry(fn, { ...fast, isRetryable: () => false })).rejects.toThrow('fatal');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('getServer', () => {
  it('uses the public endpoint of each network unless overridden', () => {
    expect(getServer(Network.TESTNET).url).toBe(DEFAULT_RPC[Network.TESTNET]);
    expect(getServer(Network.MAINNET).url).toBe(DEFAULT_RPC[Network.MAINNET]);
    expect(getServer(Network.MAINNET, { url: 'http://localhost:1' }).url).toBe(
      'http://localhost:1',
    );
  });

  it('reads the endpoint and source account from the environment', () => {
    vi.stubEnv('QUORUM_RPC_URL', 'https://rpc.example');
    vi.stubEnv('QUORUM_SOURCE_ACCOUNT', SOURCE_ACCOUNT);
    expect(getServer(Network.TESTNET)).toMatchObject({
      url: 'https://rpc.example',
      sourceAccount: SOURCE_ACCOUNT,
    });
  });

  it('generates a throwaway source account when none is configured', () => {
    vi.stubEnv('QUORUM_SOURCE_ACCOUNT', '');
    expect(getServer(Network.TESTNET, { sourceAccount: undefined }).sourceAccount).toMatch(
      /^G[A-Z2-7]{55}$/,
    );
  });
});

describe('simulateRead', () => {
  const server = (simulate: () => unknown) => ({
    simulateTransaction: vi.fn(async () => simulate()),
  });

  it('decodes the returned value', async () => {
    const ctx = fakeContext(server(() => ({ result: { retval: xdr.ScVal.scvU32(14) } })));
    await expect(simulateRead(ctx, ORACLE, 'decimals')).resolves.toBe(14);
  });

  it('turns a failed simulation into a SimulationError without retrying', async () => {
    const simulate = server(() => ({ error: 'HostError: boom' }));
    await expect(simulateRead(fakeContext(simulate), ORACLE, 'decimals')).rejects.toThrow(
      SimulationError,
    );
    expect(simulate.simulateTransaction).toHaveBeenCalledTimes(1);
  });

  it('reports a response without a result', async () => {
    await expect(simulateRead(fakeContext(server(() => ({}))), ORACLE, 'decimals')).rejects.toThrow(
      /no result/,
    );
  });

  it('wraps transport failures with the endpoint', async () => {
    const failing = { simulateTransaction: vi.fn().mockRejectedValue(new Error('socket hang up')) };
    vi.useFakeTimers();
    const pending = simulateRead(fakeContext(failing), ORACLE, 'decimals');
    const assertion = expect(pending).rejects.toThrow(/localhost:8000: socket hang up/);
    await vi.runAllTimersAsync();
    await assertion;
    vi.useRealTimers();
    expect(failing.simulateTransaction).toHaveBeenCalledTimes(3);
  });
});

describe('latestLedgerTime', () => {
  const stubFetch = (response: { ok: boolean; status?: number; body?: unknown }) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: response.ok,
        status: response.status ?? 200,
        json: async () => response.body,
      })),
    );

  it('reads the close time of the latest ledger', async () => {
    stubFetch({ ok: true, body: { result: { latestLedgerCloseTime: '1797285776' } } });
    await expect(latestLedgerTime(fakeContext({}))).resolves.toBe(1797285776);
  });

  it('fails loudly when the node reports no close time', async () => {
    stubFetch({ ok: true, body: { result: {} } });
    await expect(latestLedgerTime(fakeContext({}))).rejects.toThrow(/close time/);
  });

  it('fails with the status when the node answers with an error', async () => {
    stubFetch({ ok: false, status: 503 });
    vi.useFakeTimers();
    const assertion = expect(latestLedgerTime(fakeContext({}))).rejects.toThrow(/HTTP 503/);
    await vi.runAllTimersAsync();
    await assertion;
    vi.useRealTimers();
  });
});
