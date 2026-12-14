import { Status } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { decodeSourceReadings } from '../src/router.js';

const oracle = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';

describe('decodeSourceReadings', () => {
  it('maps on chain variant names to statuses', () => {
    const variants = ['Ok', 'Stale', 'Missing', 'NonPositive', 'Future', 'Failed'];
    const decoded = decodeSourceReadings(
      variants.map((v) => ({ oracle, status: [v], price: 1n, timestamp: 2n })),
    );
    expect(decoded.map((d) => d.status)).toEqual([
      Status.OK,
      Status.STALE,
      Status.MISSING,
      Status.NON_POSITIVE,
      Status.FUTURE,
      Status.FAILED,
    ]);
    expect(decoded[0]).toEqual({ oracle, status: Status.OK, price: 1n, timestamp: 2n });
  });

  it('accepts a bare variant name and rejects unknown ones', () => {
    expect(
      decodeSourceReadings([{ oracle, status: 'Ok', price: 1n, timestamp: 1n }])[0]!.status,
    ).toBe(Status.OK);
    expect(() =>
      decodeSourceReadings([{ oracle, status: ['Nope'], price: 1n, timestamp: 1n }]),
    ).toThrow(/unknown status/);
    expect(() => decodeSourceReadings('x')).toThrow(/unexpected/);
  });
});
