import { Keypair } from '@stellar/stellar-sdk';
import { Policy, Status } from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedAsset } from '../src/config.js';
import { DecodeError } from '../src/errors.js';
import * as oracle from '../src/oracle.js';
import { configureRouter, decodeSourceReadings } from '../src/router.js';
import { routerConfigToScVal } from '../src/scval.js';
import * as transaction from '../src/transaction.js';
import { fakeContext, ORACLE, TOKEN } from './support.js';

afterEach(() => vi.restoreAllMocks());

describe('decodeSourceReadings', () => {
  it('maps on chain variant names to statuses', () => {
    const variants = ['Ok', 'Stale', 'Missing', 'NonPositive', 'Future', 'Failed'];
    const decoded = decodeSourceReadings(
      variants.map((v) => ({ oracle: ORACLE, status: [v], price: 1n, timestamp: 2n })),
    );
    expect(decoded.map((d) => d.status)).toEqual([
      Status.OK,
      Status.STALE,
      Status.MISSING,
      Status.NON_POSITIVE,
      Status.FUTURE,
      Status.FAILED,
    ]);
    expect(decoded[0]).toEqual({ oracle: ORACLE, status: Status.OK, price: '1', timestamp: 2 });
  });

  it('accepts a bare variant name and rejects unknown ones', () => {
    expect(
      decodeSourceReadings([{ oracle: ORACLE, status: 'Ok', price: 1n, timestamp: 1n }])[0]?.status,
    ).toBe(Status.OK);
    expect(() =>
      decodeSourceReadings([{ oracle: ORACLE, status: ['Nope'], price: 1n, timestamp: 1n }]),
    ).toThrow(/unknown status/);
    expect(() => decodeSourceReadings('x')).toThrow(DecodeError);
  });
});

describe('configureRouter', () => {
  const asset: ResolvedAsset = {
    symbol: 'XLM',
    routerKey: { other: 'XLM' },
    rules: { policy: Policy.MEDIAN, min_sources: 2, max_age: 600, max_deviation_bps: 100 },
    sources: [
      { label: 'a', oracleId: null, address: ORACLE, key: { other: 'XLM' } },
      { label: 'b', oracleId: null, address: TOKEN, key: { stellar: TOKEN } },
    ],
  };

  it('reads each source decimals live and sets the asset with them', async () => {
    const decimals = new Map([
      [ORACLE, 14],
      [TOKEN, 8],
    ]);
    vi.spyOn(oracle, 'readMeta').mockImplementation(async (_ctx, address) => ({
      decimals: decimals.get(address)!,
      resolution: 300,
      base: { other: 'USD' },
    }));
    const invoke = vi
      .spyOn(transaction, 'invoke')
      .mockResolvedValue({ hash: 'abc', ledger: 1, returnValue: undefined });
    const result = await configureRouter(fakeContext({}), Keypair.random(), ORACLE, [asset]);
    expect(result).toEqual([{ asset: 'XLM', txHash: 'abc' }]);
    const [, , contractId, fn, args] = invoke.mock.calls[0]!;
    expect([contractId, fn]).toEqual([ORACLE, 'set_asset']);
    expect(JSON.stringify(args[1])).toBe(
      JSON.stringify(
        routerConfigToScVal({
          ...asset.rules,
          sources: [
            { oracle: ORACLE, asset: { other: 'XLM' }, decimals: 14 },
            { oracle: TOKEN, asset: { stellar: TOKEN }, decimals: 8 },
          ],
        }),
      ),
    );
  });
});
