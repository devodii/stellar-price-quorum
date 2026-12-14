import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  I128_MAX,
  deviationBps,
  evaluate,
  median,
  normalize,
  type EvalConfig,
  type SourceReadingInput,
} from '../src/math.js';

interface Vector {
  name: string;
  out_decimals: number;
  now: number;
  max_age: number;
  min_sources: number;
  max_deviation_bps: number;
  policy: 'median' | 'first_healthy';
  sources: { decimals: number; price?: string; timestamp: number; state?: 'missing' | 'broken' }[];
  expect: { price: string; timestamp: number } | null;
  statuses: string[];
}

const vectorsPath = fileURLToPath(new URL('../../../fixtures/vectors.json', import.meta.url));
const vectors: Vector[] = JSON.parse(readFileSync(vectorsPath, 'utf8'));

const cfg = (over: Partial<EvalConfig> = {}): EvalConfig => ({
  outDecimals: 14,
  maxAge: 300n,
  minSources: 1,
  maxDeviationBps: 100n,
  policy: 'median',
  ...over,
});

const src = (price: bigint, timestamp: bigint, decimals = 14): SourceReadingInput => ({
  decimals,
  price,
  timestamp,
});

describe('shared vectors', () => {
  it('has the expected number of vectors', () => {
    expect(vectors.length).toBeGreaterThanOrEqual(12);
  });

  for (const v of vectors) {
    it(v.name, () => {
      const inputs: SourceReadingInput[] = v.sources.map((s) => ({
        decimals: s.decimals,
        price: s.price === undefined ? null : BigInt(s.price),
        timestamp: BigInt(s.timestamp),
        state: s.state,
      }));
      const result = evaluate(
        {
          outDecimals: v.out_decimals,
          maxAge: BigInt(v.max_age),
          minSources: v.min_sources,
          maxDeviationBps: BigInt(v.max_deviation_bps),
          policy: v.policy,
        },
        inputs,
        BigInt(v.now),
      );
      expect(result.readings.map((r) => r.status)).toEqual(v.statuses);
      if (v.expect === null) {
        expect(result.consensus).toBeNull();
      } else {
        expect(result.consensus).toEqual({
          price: BigInt(v.expect.price),
          timestamp: BigInt(v.expect.timestamp),
        });
      }
    });
  }
});

describe('normalize', () => {
  it('returns the price unchanged for equal decimals', () => {
    expect(normalize(123n, 8, 8)).toBe(123n);
  });
  it('scales up exactly', () => {
    expect(normalize(25140000n, 8, 14)).toBe(25140000000000n);
  });
  it('scales down truncating toward zero', () => {
    expect(normalize(199n, 2, 0)).toBe(1n);
    expect(normalize(99n, 2, 0)).toBe(0n);
  });
  it('returns null when scaling up overflows i128', () => {
    expect(normalize(I128_MAX / 10n + 1n, 0, 1)).toBeNull();
    expect(normalize(1n, 0, 39)).toBeNull();
  });
  it('accepts the largest value that still fits', () => {
    expect(normalize(I128_MAX / 10n, 0, 1)).toBe((I128_MAX / 10n) * 10n);
  });
});

describe('median', () => {
  it('takes the middle of an odd list regardless of order', () => {
    expect(median([30n, 10n, 20n])).toBe(20n);
  });
  it('takes the floored mean of the middle pair for an even list', () => {
    expect(median([10n, 21n])).toBe(15n);
    expect(median([4n, 1n, 3n, 2n])).toBe(2n);
  });
  it('does not overflow near i128 max', () => {
    expect(median([I128_MAX, I128_MAX])).toBe(I128_MAX);
    expect(median([I128_MAX - 1n, I128_MAX])).toBe(I128_MAX - 1n);
  });
  it('rejects an empty list', () => {
    expect(() => median([])).toThrow();
  });
});

describe('deviationBps', () => {
  it('is zero for a single price', () => {
    expect(deviationBps([5n])).toBe(0n);
  });
  it('floors (max - min) * 10000 / min', () => {
    expect(deviationBps([10000n, 10100n])).toBe(100n);
    expect(deviationBps([10000n, 10099n])).toBe(99n);
    expect(deviationBps([3n, 4n])).toBe(3333n);
  });
  it('returns null when the scaled spread overflows i128', () => {
    expect(deviationBps([1n, I128_MAX])).toBeNull();
  });
});

describe('evaluate boundaries', () => {
  const now = 10_000n;

  it('accepts a deviation exactly at the threshold', () => {
    const r = evaluate(cfg({ minSources: 2 }), [src(10000n, now), src(10100n, now)], now);
    expect(r.consensus).toEqual({ price: 10050n, timestamp: now });
    expect(r.spreadBps).toBe(100n);
  });

  it('rejects a deviation one basis point over the threshold', () => {
    const r = evaluate(cfg({ minSources: 2 }), [src(10000n, now), src(10101n, now)], now);
    expect(r.consensus).toBeNull();
    expect(r.reason).toBe('diverged');
  });

  it('treats age equal to max_age as fresh and one more as stale', () => {
    const fresh = evaluate(cfg(), [src(1n, now - 300n)], now);
    expect(fresh.readings[0]!.status).toBe('ok');
    const stale = evaluate(cfg(), [src(1n, now - 301n)], now);
    expect(stale.readings[0]!.status).toBe('stale');
  });

  it('accepts a timestamp at now plus tolerance and rejects one second beyond', () => {
    expect(evaluate(cfg(), [src(1n, now + 60n)], now).readings[0]!.status).toBe('ok');
    expect(evaluate(cfg(), [src(1n, now + 61n)], now).readings[0]!.status).toBe('future');
  });

  it('never marks a record stale when its timestamp is not behind now', () => {
    expect(evaluate(cfg({ maxAge: 0n }), [src(1n, now)], now).readings[0]!.status).toBe('ok');
  });

  it('classifies zero and negative prices before checking time', () => {
    const r = evaluate(cfg(), [src(0n, 1n), src(-5n, now + 1000n)], now);
    expect(r.readings.map((x) => x.status)).toEqual(['non_positive', 'non_positive']);
  });

  it('treats a price that truncates to zero as non positive', () => {
    const r = evaluate(cfg({ outDecimals: 2 }), [src(99n, now, 4)], now);
    expect(r.readings[0]!.status).toBe('non_positive');
  });

  it('marks normalisation overflow as failed', () => {
    const r = evaluate(cfg(), [{ decimals: 0, price: I128_MAX, timestamp: now }], now);
    expect(r.readings[0]!.status).toBe('failed');
  });

  it('returns null with reason overflow when the spread overflows', () => {
    const r = evaluate(
      cfg({ minSources: 2, outDecimals: 0, maxDeviationBps: 10000n }),
      [src(1n, now, 0), src(I128_MAX, now, 0)],
      now,
    );
    expect(r.consensus).toBeNull();
    expect(r.reason).toBe('overflow');
  });

  it('uses the oldest healthy timestamp for the median result', () => {
    const r = evaluate(cfg({ minSources: 2 }), [src(100n, now - 10n), src(100n, now - 200n)], now);
    expect(r.consensus!.timestamp).toBe(now - 200n);
  });

  it('first_healthy skips unhealthy sources and ignores divergence', () => {
    const r = evaluate(
      cfg({ policy: 'first_healthy' }),
      [src(1n, now - 5000n), src(100n, now - 7n), src(900n, now)],
      now,
    );
    expect(r.consensus).toEqual({ price: 100n, timestamp: now - 7n });
  });

  it('is insufficient when healthy sources are below min_sources', () => {
    const r = evaluate(cfg({ minSources: 3 }), [src(1n, now), src(1n, now)], now);
    expect(r.reason).toBe('insufficient');
    expect(r.consensus).toBeNull();
  });
});
