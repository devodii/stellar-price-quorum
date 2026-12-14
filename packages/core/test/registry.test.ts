import { Network } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { loadRegistry, oracleBase, oraclesFor, registryKey } from '../src/registry.js';
import { TOKEN } from './support.js';

const registry = loadRegistry();

const ids = (asset: string, network: Network) =>
  oraclesFor(registry, asset, network).map((source) => source.oracleId);

describe('loadRegistry', () => {
  it('only lists verified oracles with their reading rules', () => {
    for (const [id, oracle] of Object.entries(registry.oracles)) {
      expect(oracle.verified, id).toBe(true);
      expect(oracle.decimals, id).not.toBeNull();
      expect(oracle.resolution, id).not.toBeNull();
    }
  });

  it('lists the v1 assets', () => {
    expect(Object.keys(registry.assets).sort()).toEqual(['BTC', 'ETH', 'EURC', 'USDC', 'XLM']);
  });

  it('has no redstone testnet contract and no redstone btc or eth key', () => {
    expect(registry.oracles['redstone']?.contracts.testnet).toBeNull();
    expect(registry.assets['BTC']?.keys['redstone']).toBeUndefined();
    expect(registry.assets['ETH']?.keys['redstone']).toBeUndefined();
  });
});

describe('registryKey and oracleBase', () => {
  it('resolves per network keys and returns null where an oracle has none', () => {
    expect(registryKey(registry, 'XLM', 'redstone', Network.MAINNET)).toEqual({ stellar: TOKEN });
    expect(registryKey(registry, 'XLM', 'redstone', Network.TESTNET)).toBeNull();
    expect(registryKey(registry, 'XLM', 'ghost', Network.MAINNET)).toBeNull();
    expect(registryKey(registry, 'DOGE', 'redstone', Network.MAINNET)).toBeNull();
  });

  it('gives the dex a stellar base and the others USD', () => {
    expect(oracleBase(registry.oracles['reflector-cex']!, Network.MAINNET)).toEqual({
      other: 'USD',
    });
    expect(oracleBase(registry.oracles['reflector-dex']!, Network.MAINNET)).toHaveProperty(
      'stellar',
    );
  });
});

describe('oraclesFor', () => {
  it('returns the USD oracles serving XLM and skips the USDC based dex', () => {
    expect(ids('XLM', Network.MAINNET)).toEqual(['reflector-cex', 'redstone']);
  });

  it('returns only reflector for BTC and ETH', () => {
    expect(ids('BTC', Network.MAINNET)).toEqual(['reflector-cex']);
    expect(ids('ETH', Network.TESTNET)).toEqual(['reflector-cex']);
  });

  it('returns only reflector on testnet where redstone has no contract', () => {
    expect(ids('XLM', Network.TESTNET)).toEqual(['reflector-cex']);
  });

  it('returns the dex when asked for its own base', () => {
    const base = oracleBase(registry.oracles['reflector-dex']!, Network.MAINNET)!;
    expect(oraclesFor(registry, 'XLM', Network.MAINNET, base).map((s) => s.oracleId)).toEqual([
      'reflector-dex',
    ]);
  });

  it('returns nothing for an unknown asset', () => {
    expect(oraclesFor(registry, 'DOGE', Network.MAINNET)).toEqual([]);
  });
});
