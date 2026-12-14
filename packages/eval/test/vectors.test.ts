import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zVector } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { evaluate, type RawReading } from '../src/index.js';

const path = fileURLToPath(new URL('../../../fixtures/vectors.json', import.meta.url));
const vectors = zVector.array().parse(JSON.parse(readFileSync(path, 'utf8')));

describe('shared vectors', () => {
  it('loads every vector', () => {
    expect(vectors.length).toBeGreaterThanOrEqual(12);
  });

  for (const v of vectors) {
    it(v.name, () => {
      const raws: RawReading[] = v.sources.map((s) => ({
        decimals: s.decimals,
        price: s.price === undefined ? null : BigInt(s.price),
        timestamp: BigInt(s.timestamp),
        ...(s.state ? { state: s.state } : {}),
      }));
      const result = evaluate(
        {
          outDecimals: v.out_decimals,
          maxAge: BigInt(v.max_age),
          minSources: v.min_sources,
          maxDeviationBps: BigInt(v.max_deviation_bps),
          policy: v.policy,
        },
        raws,
        BigInt(v.now),
      );
      expect(result.readings.map((r) => r.status)).toEqual(v.statuses);
      expect(result.consensus).toEqual(
        v.expect === null
          ? null
          : { price: BigInt(v.expect.price), timestamp: BigInt(v.expect.timestamp) },
      );
    });
  }
});
