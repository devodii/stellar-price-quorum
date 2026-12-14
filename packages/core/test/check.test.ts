import { Outcome } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { assemble, jsonReplacer, type CheckTarget } from '../src/check.js';
import type { Sep40Reading } from '../src/oracle.js';

const now = 10_000n;

const target = (over: Partial<CheckTarget> = {}): CheckTarget => ({
  symbol: 'XLM',
  network: 'mainnet',
  outDecimals: 14,
  policy: 'median',
  minSources: 2,
  maxAge: 600,
  maxDeviationBps: 100,
  sources: [
    { label: 'a', oracleId: 'a', address: 'CA', key: { kind: 'other', symbol: 'XLM' } },
    { label: 'b', oracleId: 'b', address: 'CB', key: { kind: 'other', symbol: 'XLM' } },
    { label: 'c', oracleId: 'c', address: 'CC', key: { kind: 'other', symbol: 'XLM' } },
  ],
  ...over,
});

const reading = (over: Partial<Sep40Reading>): Sep40Reading => ({
  contractId: 'CA',
  key: { kind: 'other', symbol: 'XLM' },
  price: 25130000000000n,
  timestamp: now - 10n,
  decimals: 14,
  resolution: 300,
  base: 'USD',
  priceFailed: false,
  ...over,
});

describe('assemble', () => {
  it('reports consensus and no blocking flags when sources agree', () => {
    const r = assemble(
      target(),
      [
        reading({}),
        reading({ price: 25140000n, decimals: 8, resolution: 43200 }),
        reading({ price: 251200000000000000n, decimals: 18 }),
      ],
      now,
    );
    expect(r.ok).toBe(true);
    expect(r.consensus).toEqual({ price: 25130000000000n, timestamp: now - 10n });
    expect(r.flags.sort()).toEqual(['decimals_differ', 'resolution_differs']);
    expect(r.healthy).toBe(3);
    expect(r.spreadBps).toBe(7n);
  });

  it('flags a stale source and still reaches consensus with two healthy', () => {
    const r = assemble(
      target(),
      [reading({}), reading({}), reading({ timestamp: now - 7200n })],
      now,
    );
    expect(r.ok).toBe(true);
    expect(r.flags).toEqual(['stale']);
    expect(r.readings[2]!.status).toBe('stale');
    expect(r.readings[2]!.age).toBe(7200n);
  });

  it('flags divergence and returns no consensus', () => {
    const r = assemble(
      target(),
      [reading({}), reading({ price: 26400000000000n }), reading({})],
      now,
    );
    expect(r.ok).toBe(false);
    expect(r.outcome).toBe(Outcome.DIVERGED);
    expect(r.flags).toContain('diverged');
    expect(r.spreadBps).toBe(505n);
  });

  it('treats a failed read as failed and a null price as missing', () => {
    const r = assemble(
      target(),
      [
        reading({ priceFailed: true, price: null, timestamp: null, error: 'lastprice: boom' }),
        reading({ price: null, timestamp: null }),
        reading({}),
      ],
      now,
    );
    expect(r.readings.map((x) => x.status)).toEqual(['failed', 'missing', 'ok']);
    expect(r.flags.sort()).toEqual(['failed', 'insufficient_sources', 'missing']);
    expect(r.ok).toBe(false);
  });

  it('treats unreadable metadata as failed', () => {
    const r = assemble(
      target({ minSources: 1 }),
      [reading({ decimals: null }), reading({}), reading({})],
      now,
    );
    expect(r.readings[0]!.status).toBe('failed');
    expect(r.ok).toBe(true);
  });

  it('flags non positive and future readings', () => {
    const r = assemble(
      target({ minSources: 1 }),
      [reading({ price: 0n }), reading({ timestamp: now + 500n }), reading({})],
      now,
    );
    expect(r.readings.map((x) => x.status)).toEqual(['non_positive', 'future', 'ok']);
  });

  it('flags single_source as informational when only one source is configured', () => {
    const r = assemble(
      target({ minSources: 1, sources: [target().sources[0]!] }),
      [reading({})],
      now,
    );
    expect(r.ok).toBe(true);
    expect(r.flags).toEqual(['single_source']);
  });

  it('serialises bigint values as strings', () => {
    const r = assemble(target(), [reading({}), reading({}), reading({})], now);
    const json = JSON.parse(JSON.stringify(r, jsonReplacer));
    expect(json.consensus.price).toBe('25130000000000');
  });
});
