import { parseSnapshot } from '@price-quorum/core';
import { SnapshotNetwork } from '@price-quorum/types';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CliError } from '../../src/errors.js';
import { MOCKS, seedPrices, skewedPrice, snapshotOrigin } from '../../src/commands/demo/plan.js';

const snapshot = parseSnapshot(
  readFileSync(
    fileURLToPath(new URL('../../../../fixtures/snapshot.json', import.meta.url)),
    'utf8',
  ),
);
const [mockA, mockB, mockC] = MOCKS;

describe('seedPrices', () => {
  it('scales the reflector price to each mock decimals', () => {
    const reflector = snapshot.oracles['reflector']!.prices['XLM']!.at(-1)!.price;
    expect(seedPrices(snapshot, mockA!)['XLM']).toBe(reflector);
    expect(seedPrices(snapshot, mockC!)['XLM']).toBe(`${reflector}0000`);
  });

  it('uses the redstone price as is for the 8 decimal mock', () => {
    expect(seedPrices(snapshot, mockB!)).toEqual({
      XLM: snapshot.oracles['redstone']!.prices['XLM']!.at(-1)!.price,
      USDC: snapshot.oracles['redstone']!.prices['USDC']!.at(-1)!.price,
    });
  });

  it('falls back to the reflector feed when the snapshot has no such oracle', () => {
    const { redstone: _removed, ...rest } = snapshot.oracles;
    const book = seedPrices({ ...snapshot, oracles: rest }, mockB!);
    expect(BigInt(book['XLM']!)).toBeGreaterThan(0n);
    expect(book['XLM']!.length).toBeLessThan(
      snapshot.oracles['reflector']!.prices['XLM']!.at(-1)!.price.length,
    );
  });

  it('fails clearly when a price is missing or would scale to zero', () => {
    const noUsdc = {
      ...snapshot,
      oracles: {
        reflector: {
          ...snapshot.oracles['reflector']!,
          prices: { XLM: snapshot.oracles['reflector']!.prices['XLM']! },
        },
      },
    };
    expect(() => seedPrices(noUsdc, mockA!)).toThrow(/no USDC price/);
    expect(() => seedPrices({ ...snapshot, oracles: {} }, mockA!)).toThrow(CliError);
    const tiny = {
      ...snapshot.oracles['reflector']!,
      prices: { XLM: [{ price: '5', timestamp: 1 }], USDC: [{ price: '5', timestamp: 1 }] },
    };
    expect(() => seedPrices({ ...snapshot, oracles: { reflector: tiny } }, mockB!)).toThrow(
      /cannot scale/,
    );
  });
});

describe('skewedPrice', () => {
  it('raises a price by a whole percent, truncating', () => {
    expect(skewedPrice('11973388', 5n)).toBe('12572057');
    expect(skewedPrice('100', 5n)).toBe('105');
  });
});

describe('snapshotOrigin', () => {
  it('says where the prices came from and flags sample data', () => {
    expect(snapshotOrigin(snapshot)).toBe(`captured from mainnet at ${snapshot.captured_at}`);
    expect(snapshotOrigin({ ...snapshot, network: SnapshotNetwork.SAMPLE })).toBe(
      'sample values, not captured prices',
    );
  });
});
