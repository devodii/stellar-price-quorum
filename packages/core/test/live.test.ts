import { describe, expect, it } from 'vitest';
import { check, defaultTarget } from '../src/check.js';
import { readMeta, readSep40 } from '../src/oracle.js';
import { loadRegistry, oracleBase, keyLabel } from '../src/registry.js';
import { getServer } from '../src/rpc.js';
import { capture } from '../src/snapshot.js';
import type { Network } from '../src/schema.js';

const live = process.env['QUORUM_LIVE'] === '1';
const registry = loadRegistry();
const networks: Network[] = ['mainnet', 'testnet'];

describe.skipIf(!live)('registry matches live contracts', () => {
  for (const network of networks) {
    for (const [id, oracle] of Object.entries(registry.oracles)) {
      const address = oracle.contracts[network];
      if (!address) continue;
      it(`${id} on ${network} reports the registered decimals, resolution and base`, async () => {
        const ctx = getServer(network);
        const meta = await readMeta(ctx, address);
        expect(meta.decimals).toBe(oracle.decimals);
        expect(meta.resolution).toBe(oracle.resolution);
        const base = oracleBase(oracle, network)!;
        expect(meta.base).toEqual(base);
      });
    }
  }

  for (const network of networks) {
    for (const [symbol, asset] of Object.entries(registry.assets)) {
      for (const [oracleId, key] of Object.entries(asset.keys)) {
        const address = registry.oracles[oracleId]!.contracts[network];
        const resolved =
          'other' in key
            ? { kind: 'other' as const, symbol: key.other }
            : typeof key.stellar === 'string'
              ? { kind: 'stellar' as const, address: key.stellar }
              : key.stellar[network]
                ? { kind: 'stellar' as const, address: key.stellar[network]! }
                : null;
        if (!address || !resolved) continue;
        it(`${oracleId} serves ${symbol} on ${network} (${keyLabel(resolved)})`, async () => {
          const reading = await readSep40(getServer(network), address, resolved);
          expect(reading.error).toBeUndefined();
          expect(reading.price).not.toBeNull();
          expect(reading.price! > 0n).toBe(true);
        });
      }
    }
  }

  it('check reaches consensus for XLM on mainnet from two oracles', async () => {
    const ctx = getServer('mainnet');
    const result = await check(defaultTarget(registry, 'XLM', 'mainnet'), ctx);
    expect(result.readings).toHaveLength(2);
    expect(result.readings.every((r) => r.rawPrice !== null)).toBe(true);
    expect(result.spreadBps).not.toBeNull();
    expect(result.spreadBps! < 100n).toBe(true);
  });

  it('capture returns reflector and redstone for XLM on mainnet', async () => {
    const snap = await capture(getServer('mainnet'), registry, ['XLM']);
    expect(Object.keys(snap.oracles).sort()).toEqual(['redstone', 'reflector']);
    expect(snap.oracles['reflector']!.decimals).toBe(14);
    expect(snap.oracles['redstone']!.decimals).toBe(8);
  });
});
