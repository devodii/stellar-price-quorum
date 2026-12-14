import { RouterError, type AssetKey, type RouterAssetConfig } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import {
  I128_MAX,
  classify,
  deviationBps,
  evaluate,
  evaluateReadings,
  median,
  normalize,
  validateConfig,
  type EvalConfig,
  type RawReading,
  type Reading,
} from '../src/index.js';

const cfg = (over: Partial<EvalConfig> = {}): EvalConfig => ({
  outDecimals: 14,
  maxAge: 300n,
  minSources: 1,
  maxDeviationBps: 100n,
  policy: 'median',
  ...over,
});

const raw = (price: bigint, timestamp: bigint, decimals = 14): RawReading => ({
  decimals,
  price,
  timestamp,
});

describe('normalize', () => {
  it('mirrors the contract cases', () => {
    expect(normalize(7n, 14, 14)).toBe(7n);
    expect(normalize(25_140_000n, 8, 14)).toBe(25_140_000_000_000n);
    expect(normalize(251_234_567_890_123_456n, 18, 14)).toBe(25_123_456_789_012n);
    expect(normalize(5n, 18, 14)).toBe(0n);
    expect(normalize(I128_MAX, 0, 1)).toBeNull();
    expect(normalize(1n, 0, 39)).toBeNull();
    expect(normalize(1n, 39, 0)).toBeNull();
    expect(normalize(I128_MAX, 0, 0)).toBe(I128_MAX);
  });
  it('accepts the largest value that still fits when scaling up', () => {
    expect(normalize(I128_MAX / 10n, 0, 1)).toBe((I128_MAX / 10n) * 10n);
    expect(normalize(I128_MAX / 10n + 1n, 0, 1)).toBeNull();
  });
  it('truncates toward zero when scaling down', () => {
    expect(normalize(199n, 2, 0)).toBe(1n);
    expect(normalize(-199n, 2, 0)).toBe(-1n);
  });
});

describe('classify', () => {
  it('applies the checks in the contract order', () => {
    const c = (...a: Parameters<typeof classify>) => classify(...a);
    expect(c(0n, 990n, 14, 14, 1000n, 300n)).toEqual({ status: 'non_positive', price: 0n });
    expect(c(-1n, 5000n, 14, 14, 1000n, 300n)).toEqual({ status: 'non_positive', price: 0n });
    expect(c(10n, 1061n, 14, 14, 1000n, 300n)).toEqual({ status: 'future', price: 0n });
    expect(c(10n, 1060n, 14, 14, 1000n, 300n)).toEqual({ status: 'ok', price: 10n });
    expect(c(10n, 700n, 14, 14, 1000n, 300n)).toEqual({ status: 'ok', price: 10n });
    expect(c(10n, 699n, 14, 14, 1000n, 300n)).toEqual({ status: 'stale', price: 0n });
    expect(c(10n, 1000n, 14, 14, 1000n, 300n)).toEqual({ status: 'ok', price: 10n });
    expect(c(5n, 990n, 18, 14, 1000n, 300n)).toEqual({ status: 'non_positive', price: 0n });
    expect(c(I128_MAX, 990n, 0, 14, 1000n, 300n)).toEqual({ status: 'failed', price: 0n });
    expect(c(25_140_000n, 990n, 8, 14, 1000n, 300n)).toEqual({
      status: 'ok',
      price: 25_140_000_000_000n,
    });
    const u64Max = (1n << 64n) - 1n;
    expect(c(10n, u64Max, 14, 14, 1000n, 300n)).toEqual({ status: 'future', price: 0n });
    expect(c(10n, u64Max, 14, 14, u64Max, 300n)).toEqual({ status: 'ok', price: 10n });
  });
});

describe('median and deviation', () => {
  it('takes the middle of an odd list in any order', () => {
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
  it('rejects empty input', () => {
    expect(() => median([])).toThrow();
    expect(() => deviationBps([])).toThrow();
  });
  it('is zero for one price and floors (max - min) * 10000 / min', () => {
    expect(deviationBps([5n])).toBe(0n);
    expect(deviationBps([10000n, 10100n])).toBe(100n);
    expect(deviationBps([10000n, 10099n])).toBe(99n);
    expect(deviationBps([3n, 4n])).toBe(3333n);
  });
  it('returns null when the scaled spread overflows', () => {
    expect(deviationBps([1n, I128_MAX])).toBeNull();
  });
});

describe('evaluateReadings', () => {
  const ok = (price: bigint, timestamp: bigint): Reading => ({ status: 'ok', price, timestamp });
  const stale: Reading = { status: 'stale', price: 0n, timestamp: 1n };

  it('is insufficient with no healthy readings even for min_sources zero', () => {
    expect(evaluateReadings('median', 0, 100n, [stale]).outcome).toBe('insufficient');
    expect(evaluateReadings('first_healthy', 1, 100n, []).outcome).toBe('insufficient');
  });

  it('names the outcome that caused none', () => {
    const readings = [ok(100n, 1n), ok(1000n, 1n)];
    expect(evaluateReadings('median', 2, 100n, readings)).toMatchObject({
      consensus: null,
      outcome: 'diverged',
    });
    expect(evaluateReadings('median', 3, 100n, readings).outcome).toBe('insufficient');
    expect(evaluateReadings('first_healthy', 1, 100n, readings).consensus).toEqual({
      price: 100n,
      timestamp: 1n,
    });
  });

  it('reports a spread overflow as diverged, like the contract', () => {
    const r = evaluateReadings('median', 2, 10000n, [ok(1n, 1n), ok(I128_MAX, 1n)]);
    expect(r.outcome).toBe('diverged');
    expect(r.consensus).toBeNull();
  });
});

describe('evaluate boundaries', () => {
  const now = 10_000n;

  it('accepts a deviation exactly at the threshold and rejects one bps over', () => {
    const at = evaluate(cfg({ minSources: 2 }), [raw(10000n, now), raw(10100n, now)], now);
    expect(at.consensus).toEqual({ price: 10050n, timestamp: now });
    expect(at.spreadBps).toBe(100n);
    const over = evaluate(cfg({ minSources: 2 }), [raw(10000n, now), raw(10101n, now)], now);
    expect(over.consensus).toBeNull();
    expect(over.reason).toBe('diverged');
  });

  it('treats age equal to max_age as fresh and one more as stale', () => {
    expect(evaluate(cfg(), [raw(1n, now - 300n)], now).readings[0]!.status).toBe('ok');
    expect(evaluate(cfg(), [raw(1n, now - 301n)], now).readings[0]!.status).toBe('stale');
  });

  it('uses the oldest healthy timestamp for the median result', () => {
    const r = evaluate(cfg({ minSources: 2 }), [raw(100n, now - 10n), raw(100n, now - 200n)], now);
    expect(r.consensus!.timestamp).toBe(now - 200n);
  });

  it('first_healthy skips unhealthy sources and ignores divergence', () => {
    const r = evaluate(
      cfg({ policy: 'first_healthy' }),
      [raw(1n, now - 5000n), raw(100n, now - 7n), raw(900n, now)],
      now,
    );
    expect(r.consensus).toEqual({ price: 100n, timestamp: now - 7n });
  });

  it('marks broken and missing sources without reading their price', () => {
    const r = evaluate(
      cfg(),
      [
        { decimals: 14, price: 1n, timestamp: now, state: 'broken' },
        { decimals: 14, price: null, timestamp: 0n, state: 'missing' },
        raw(5n, now),
      ],
      now,
    );
    expect(r.readings.map((x) => x.status)).toEqual(['failed', 'missing', 'ok']);
  });
});

describe('validateConfig', () => {
  const key = (s: string): AssetKey => ({ other: s });
  const a = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';
  const b = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';
  const src = (oracle: string, asset: string) => ({ oracle, asset: key(asset), decimals: 14 });
  const good: RouterAssetConfig = {
    sources: [src(a, 'XLM'), src(b, 'XLM')],
    min_sources: 2,
    max_age: 600,
    max_deviation_bps: 100,
    policy: 'median',
  };

  it('accepts a good config', () => {
    expect(validateConfig(good)).toBeNull();
    expect(validateConfig({ ...good, max_deviation_bps: 10_000 })).toBeNull();
  });
  it('names each rejection', () => {
    expect(validateConfig({ ...good, sources: [] })).toBe(RouterError.INVALID_CONFIG);
    const six = Array.from({ length: 6 }, (_, i) => src(`C${i}`, 'XLM'));
    expect(validateConfig({ ...good, sources: six })).toBe(RouterError.TOO_MANY_SOURCES);
    for (const min of [0, 3]) {
      expect(validateConfig({ ...good, min_sources: min })).toBe(RouterError.INVALID_CONFIG);
    }
    expect(validateConfig({ ...good, max_age: 0 })).toBe(RouterError.INVALID_CONFIG);
    for (const bps of [0, 10_001]) {
      expect(validateConfig({ ...good, max_deviation_bps: bps })).toBe(RouterError.INVALID_CONFIG);
    }
    expect(validateConfig({ ...good, sources: [src(a, 'XLM'), src(a, 'XLM')] })).toBe(
      RouterError.DUPLICATE_SOURCE,
    );
    expect(validateConfig({ ...good, sources: [src(a, 'XLM'), src(a, 'USDC')] })).toBeNull();
  });
});
