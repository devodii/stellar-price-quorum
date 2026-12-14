import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { decodeWith, toPricePoint, zOnChainPrice } from '../src/decode.js';
import { DecodeError } from '../src/errors.js';

describe('decodeWith', () => {
  it('returns the parsed value', () => {
    expect(decodeWith(zOnChainPrice, { price: 1n, timestamp: 2n }, 'PriceData')).toEqual({
      price: 1n,
      timestamp: 2n,
    });
  });

  it('names what could not be decoded', () => {
    expect(() => decodeWith(z.number(), 'x', 'Counter')).toThrow(/unexpected Counter encoding/);
    expect(() => decodeWith(z.number(), 'x', 'Counter')).toThrow(DecodeError);
  });
});

describe('toPricePoint', () => {
  it('converts the on chain record to a string price and a number timestamp', () => {
    expect(toPricePoint({ price: 123n, timestamp: 456n })).toEqual({
      price: '123',
      timestamp: 456,
    });
  });

  it('keeps prices beyond double precision exact', () => {
    const price = 170141183460469231731687303715884105727n;
    expect(toPricePoint({ price, timestamp: 1n }).price).toBe(price.toString());
  });

  it('rejects anything else', () => {
    expect(() => toPricePoint({ price: 1, timestamp: 2n })).toThrow(DecodeError);
    expect(() => toPricePoint(null)).toThrow(DecodeError);
  });
});
