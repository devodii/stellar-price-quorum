import { readFileSync } from 'node:fs';
import { Outcome, Policy, zVector } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { LogicError, evaluate, normalize } from '../src/index.js';

const vectors = zVector
  .array()
  .parse(JSON.parse(readFileSync(new URL('../../../fixtures/vectors.json', import.meta.url), 'utf8')));

describe('shared vectors run through the wasm logic', () => {
  it('has vectors', () => expect(vectors.length).toBeGreaterThanOrEqual(12));

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    const response = evaluate(v.request);
    expect(response.readings.map((r) => r.status)).toEqual(v.statuses);
    expect(response.consensus).toEqual(v.expect);
    expect(response.outcome === Outcome.OK).toBe(v.expect !== null);
  });
});

describe('evaluate', () => {
  const request = {
    policy: Policy.MEDIAN,
    out_decimals: 14,
    now: 1000,
    max_age: 300,
    min_sources: 1,
    max_deviation_bps: 100,
    sources: [{ decimals: 14, price: '1', timestamp: 990 }],
  };

  it('keeps full i128 precision', () => {
    const big = (10n ** 30n + 7n).toString();
    const response = evaluate({ ...request, sources: [{ decimals: 14, price: big, timestamp: 990 }] });
    expect(response.consensus?.price).toBe(big);
  });

  it('throws a readable error for more sources than a router supports', () => {
    const sources = Array.from({ length: 6 }, () => request.sources[0]!);
    expect(() => evaluate({ ...request, sources })).toThrow(LogicError);
    expect(() => evaluate({ ...request, sources })).toThrow(/at most 5/);
  });
});

describe('normalize', () => {
  it('scales up, truncates down and reports overflow as null', () => {
    expect(normalize({ price: '25140000', from: 8, to: 14 }).price).toBe('25140000000000');
    expect(normalize({ price: '251234567890123456', from: 18, to: 14 }).price).toBe('25123456789012');
    expect(normalize({ price: ((1n << 127n) - 1n).toString(), from: 0, to: 1 }).price).toBeNull();
  });
});
