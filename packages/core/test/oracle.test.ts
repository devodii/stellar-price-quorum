import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecodeError, SimulationError } from '../src/errors.js';
import { readHistory, readLastPrice, readMeta, readSep40 } from '../src/oracle.js';
import * as rpc from '../src/rpc.js';
import { fakeContext, ORACLE } from './support.js';

const ctx = fakeContext({});
const key = { other: 'XLM' };

function stubReads(responses: Record<string, unknown>) {
  return vi.spyOn(rpc, 'simulateRead').mockImplementation(async (_ctx, _id, fn) => {
    const response = responses[fn];
    if (response instanceof Error) throw response;
    return response;
  });
}

afterEach(() => vi.restoreAllMocks());

describe('readMeta', () => {
  it('reads decimals, resolution and base', async () => {
    stubReads({ decimals: 14, resolution: 300, base: ['Other', 'USD'] });
    await expect(readMeta(ctx, ORACLE)).resolves.toEqual({
      decimals: 14,
      resolution: 300,
      base: { other: 'USD' },
    });
  });

  it('rejects non numeric metadata', async () => {
    stubReads({ decimals: '14', resolution: 300, base: ['Other', 'USD'] });
    await expect(readMeta(ctx, ORACLE)).rejects.toThrow(DecodeError);
  });
});

describe('readLastPrice', () => {
  it('returns null when the oracle has no price', async () => {
    stubReads({ lastprice: null });
    await expect(readLastPrice(ctx, ORACLE, key)).resolves.toBeNull();
  });

  it('returns the decoded price', async () => {
    stubReads({ lastprice: { price: 5n, timestamp: 9n } });
    await expect(readLastPrice(ctx, ORACLE, key)).resolves.toEqual({ price: '5', timestamp: 9 });
  });
});

describe('readSep40', () => {
  const meta = { decimals: 14, resolution: 300, base: ['Other', 'USD'] };

  it('combines metadata and the last price', async () => {
    stubReads({ ...meta, lastprice: { price: 5n, timestamp: 9n } });
    expect(await readSep40(ctx, ORACLE, key)).toEqual({
      meta: { decimals: 14, resolution: 300, base: { other: 'USD' } },
      last: { price: '5', timestamp: 9 },
      priceFailed: false,
      errors: [],
    });
  });

  it('keeps the metadata when the price call traps and says so', async () => {
    stubReads({ ...meta, lastprice: new SimulationError('Error(Contract, #1)') });
    const reading = await readSep40(ctx, ORACLE, key);
    expect(reading.priceFailed).toBe(true);
    expect(reading.last).toBeNull();
    expect(reading.meta?.decimals).toBe(14);
    expect(reading.errors).toEqual(['lastprice: Error(Contract, #1)']);
  });

  it('keeps the price when the metadata is unreadable', async () => {
    stubReads({
      decimals: new SimulationError('gone'),
      resolution: 300,
      base: ['Other', 'USD'],
      lastprice: { price: 1n, timestamp: 1n },
    });
    const reading = await readSep40(ctx, ORACLE, key);
    expect(reading.meta).toBeNull();
    expect(reading.last).toEqual({ price: '1', timestamp: 1 });
    expect(reading.errors).toEqual(['metadata: gone']);
  });

  it('reports a missing price without an error', async () => {
    stubReads({ ...meta, lastprice: null });
    const reading = await readSep40(ctx, ORACLE, key);
    expect(reading).toMatchObject({ last: null, priceFailed: false, errors: [] });
  });
});

describe('readHistory', () => {
  const records = [
    { price: 3n, timestamp: 300n },
    { price: 2n, timestamp: 200n },
    { price: 1n, timestamp: 100n },
  ];

  it('uses lastprice for one record', async () => {
    const spy = stubReads({ lastprice: records[0] });
    await expect(readHistory(ctx, ORACLE, key, 1)).resolves.toEqual([
      { price: '3', timestamp: 300 },
    ]);
    expect(spy.mock.calls.map((call) => call[2])).toEqual(['lastprice']);
  });

  it('returns nothing when an oracle has no price for one record', async () => {
    stubReads({ lastprice: null });
    await expect(readHistory(ctx, ORACLE, key, 1)).resolves.toEqual([]);
  });

  it('keeps the newest records and returns them oldest first', async () => {
    stubReads({ prices: records });
    await expect(readHistory(ctx, ORACLE, key, 2)).resolves.toEqual([
      { price: '2', timestamp: 200 },
      { price: '3', timestamp: 300 },
    ]);
  });

  it('returns nothing for a null history and rejects other shapes', async () => {
    stubReads({ prices: null });
    await expect(readHistory(ctx, ORACLE, key, 3)).resolves.toEqual([]);
    stubReads({ prices: 5 });
    await expect(readHistory(ctx, ORACLE, key, 3)).rejects.toThrow(DecodeError);
  });
});
