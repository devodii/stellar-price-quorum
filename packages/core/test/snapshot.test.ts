import { Network } from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../src/errors.js';
import * as oracle from '../src/oracle.js';
import { loadRegistry } from '../src/registry.js';
import * as rpc from '../src/rpc.js';
import { capturableOracles, capture, snapshotId } from '../src/snapshot.js';
import { fakeContext } from './support.js';

const registry = loadRegistry();
const ctx = fakeContext({}, Network.MAINNET);

function stubOracles(history: (address: string) => { price: string; timestamp: number }[]) {
  vi.spyOn(rpc, 'latestLedgerTime').mockResolvedValue(1_797_285_776);
  vi.spyOn(oracle, 'readMeta').mockImplementation(async (_ctx, address) => {
    const reflector = address === registry.oracles['reflector-cex']?.contracts.mainnet;
    return {
      decimals: reflector ? 14 : 8,
      resolution: reflector ? 300 : 43200,
      base: { other: 'USD' },
    };
  });
  vi.spyOn(oracle, 'readHistory').mockImplementation(async (_ctx, address) => history(address));
}

afterEach(() => vi.restoreAllMocks());

describe('snapshotId', () => {
  it('names the reflector cex oracle reflector and keeps other ids', () => {
    expect(snapshotId('reflector-cex')).toBe('reflector');
    expect(snapshotId('redstone')).toBe('redstone');
  });
});

describe('capturableOracles', () => {
  it('lists each USD oracle once, whichever requested asset it serves', () => {
    const ids = capturableOracles(registry, ['XLM', 'USDC', 'BTC'], Network.MAINNET).map(
      (o) => o.id,
    );
    expect(ids).toEqual(['reflector-cex', 'redstone']);
  });

  it('skips oracles that serve none of the assets on the network', () => {
    expect(capturableOracles(registry, ['BTC'], Network.MAINNET).map((o) => o.id)).toEqual([
      'reflector-cex',
    ]);
  });
});

describe('capture', () => {
  it('builds a valid snapshot from every oracle that serves the assets', async () => {
    stubOracles(() => [{ price: '100', timestamp: 1_797_285_700 }]);
    const snapshot = await capture(ctx, registry, ['XLM', 'BTC']);
    expect(snapshot).toMatchObject({
      version: 1,
      network: Network.MAINNET,
      captured_at: 1_797_285_776,
    });
    expect(Object.keys(snapshot.oracles)).toEqual(['reflector', 'redstone']);
    expect(Object.keys(snapshot.oracles['reflector']!.prices)).toEqual(['XLM', 'BTC']);
    expect(Object.keys(snapshot.oracles['redstone']!.prices)).toEqual(['XLM']);
    expect(snapshot.oracles['redstone']).toMatchObject({
      decimals: 8,
      resolution: 43200,
      base: 'USD',
    });
  });

  it('drops oracles that return no prices and fails when none are left', async () => {
    stubOracles((address) =>
      address === registry.oracles['redstone']?.contracts.mainnet
        ? []
        : [{ price: '1', timestamp: 1 }],
    );
    expect(Object.keys((await capture(ctx, registry, ['XLM'])).oracles)).toEqual(['reflector']);
    stubOracles(() => []);
    await expect(capture(ctx, registry, ['XLM'])).rejects.toThrow(/returned no prices/);
  });

  it('validates the request before reading anything', async () => {
    const read = vi.spyOn(oracle, 'readMeta');
    await expect(capture(ctx, registry, ['XLM'], 0)).rejects.toThrow(/records must be/);
    await expect(capture(ctx, registry, ['XLM'], 33)).rejects.toThrow(ConfigError);
    await expect(capture(ctx, registry, ['DOGE'])).rejects.toThrow(/unknown asset DOGE/);
    expect(read).not.toHaveBeenCalled();
  });

  it('fails when no verified oracle serves the assets on the network', async () => {
    const empty = { ...registry, oracles: {}, assets: { XLM: registry.assets['XLM']! } };
    await expect(capture(ctx, empty, ['XLM'])).rejects.toThrow(
      /no verified oracle serves XLM on mainnet/,
    );
  });
});
