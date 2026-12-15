import { Network } from '@stellar-price-quorum/types';
import { describe, expect, it } from 'vitest';
import { check, defaultTarget } from '../src/check.js';
import { keyLabel, resolveKey } from '../src/key.js';
import { readMeta, readSep40 } from '../src/oracle.js';
import { loadRegistry, oracleBase } from '../src/registry.js';
import { getServer } from '../src/rpc.js';
import { capture } from '../src/snapshot.js';

const live = process.env['QUORUM_LIVE'] === '1';
const registry = loadRegistry();
const networks = Object.values(Network);

describe.skipIf(!live)('registry matches live contracts', () => {
  for (const network of networks) {
    for (const [id, oracle] of Object.entries(registry.oracles)) {
      const address = oracle.contracts[network];
      if (!address) continue;
      it(`${id} on ${network} reports the registered decimals, resolution and base`, async () => {
        const meta = await readMeta(getServer(network), address);
        expect(meta.decimals).toBe(oracle.decimals);
        expect(meta.resolution).toBe(oracle.resolution);
        expect(meta.base).toEqual(oracleBase(oracle, network));
      });
    }
  }

  for (const network of networks) {
    for (const [symbol, asset] of Object.entries(registry.assets)) {
      for (const [oracleId, assetKey] of Object.entries(asset.keys)) {
        const address = registry.oracles[oracleId]?.contracts[network];
        const key = resolveKey(assetKey, network);
        if (!address || !key) continue;
        it(`${oracleId} serves ${symbol} on ${network} (${keyLabel(key)})`, async () => {
          const reading = await readSep40(getServer(network), address, key);
          expect(reading.errors).toEqual([]);
          expect(BigInt(reading.last?.price ?? '0') > 0n).toBe(true);
        });
      }
    }
  }

  it('check reaches consensus for XLM on mainnet from two oracles', async () => {
    const result = await check(
      defaultTarget(registry, 'XLM', Network.MAINNET),
      getServer(Network.MAINNET),
    );
    expect(result.readings).toHaveLength(2);
    expect(result.consensus).not.toBeNull();
    expect(BigInt(result.spread_bps ?? '10000') < 100n).toBe(true);
  });

  it('capture returns reflector and redstone for XLM on mainnet', async () => {
    const snapshot = await capture(getServer(Network.MAINNET), registry, ['XLM']);
    expect(Object.keys(snapshot.oracles).sort()).toEqual(['redstone', 'reflector']);
    expect(snapshot.oracles['reflector']?.decimals).toBe(14);
    expect(snapshot.oracles['redstone']?.decimals).toBe(8);
  });
});
