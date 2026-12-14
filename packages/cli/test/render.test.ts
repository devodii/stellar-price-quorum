import { assemble, type CheckTarget } from '@price-quorum/core';
import { Network, Policy, Status, type SourceReading } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { renderCheck, shortId, statusRows, table } from '../src/render.js';
import { ORACLE } from './support.js';

const now = 100_000;

const target: CheckTarget = {
  symbol: 'XLM',
  network: Network.MAINNET,
  outDecimals: 14,
  rules: { policy: Policy.MEDIAN, min_sources: 2, max_age: 600, max_deviation_bps: 100 },
  sources: ['reflector-cex', 'redstone'].map((label) => ({
    label,
    oracleId: label,
    address: ORACLE,
    key: { other: 'XLM' },
  })),
};

const read = (price: string, age: number, decimals = 14) => ({
  meta: { decimals, resolution: 300, base: { other: 'USD' } },
  last: { price, timestamp: now - age },
  priceFailed: false,
  errors: [],
});

describe('table', () => {
  it('pads columns to the widest cell and trims the right edge', () => {
    expect(
      table([
        ['a', 'bbb'],
        ['cccc', 'd'],
      ]),
    ).toEqual(['a     bbb', 'cccc  d']);
  });

  it('renders nothing for no rows', () => {
    expect(table([])).toEqual([]);
  });
});

describe('shortId', () => {
  it('shortens contract ids and keeps short labels', () => {
    expect(shortId(ORACLE)).toBe('CAFJZQWS...N34DLN');
    expect(shortId('reflector-cex')).toBe('reflector-cex');
  });
});

describe('renderCheck', () => {
  it('shows each reading, the consensus and the informational notes', () => {
    const result = assemble(target, [read('11980677016756', 171), read('11973388', 381, 8)], now);
    expect(renderCheck(result)).toBe(
      [
        'XLM on mainnet  (median, min 2 sources, max age 10m 0s, max deviation 100 bps)',
        '  oracle         price       age     status',
        '  reflector-cex  0.11980677  2m 51s  ok',
        '  redstone       0.11973388  6m 21s  ok',
        '  consensus 0.11977032 (oldest healthy age 6m 21s), spread 6 bps',
        '  notes: decimals_differ',
      ].join('\n'),
    );
  });

  it('explains why there is no consensus and lists blocking flags', () => {
    const result = assemble(target, [read('11980677016756', 171), read('11973388', 21600, 8)], now);
    const text = renderCheck(result);
    expect(text).toContain('stale');
    expect(text).toContain('no consensus: 1 healthy source, need 2, spread n/a');
    expect(text).toContain('flags: stale, insufficient_sources');
  });

  it('explains a divergence', () => {
    const result = assemble(target, [read('11980677016756', 10), read('12580000', 10, 8)], now);
    expect(renderCheck(result)).toContain(
      'no consensus: healthy sources differ by more than 100 bps, spread 500 bps',
    );
  });

  it('shows why a source failed', () => {
    const failed = {
      meta: null,
      last: null,
      priceFailed: true,
      errors: ['lastprice: Error(Contract, #1)'],
    };
    const result = assemble(target, [read('11980677016756', 10), failed], now);
    expect(renderCheck(result)).toContain('failed (lastprice: Error(Contract, #1))');
  });
});

describe('statusRows', () => {
  const reading = (status: Status, price: string, timestamp: number): SourceReading => ({
    oracle: ORACLE,
    status,
    price,
    timestamp,
  });

  it('labels sources and hides prices that were rejected', () => {
    const rows = statusRows(
      [reading(Status.OK, '11980677016756', now - 10), reading(Status.STALE, '0', 0)],
      ['mock-a', 'mock-b'],
      14,
      now,
    );
    expect(rows).toEqual([
      ['source', 'status', 'price', 'age'],
      ['mock-a', 'ok', '0.11980677', '10s'],
      ['mock-b', 'stale', '-', '-'],
    ]);
  });

  it('falls back to the short oracle id without a label', () => {
    expect(statusRows([reading(Status.OK, '1', 1)], [], 0, 2)[1]?.[0]).toBe('CAFJZQWS...N34DLN');
  });
});
