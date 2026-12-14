import { Keypair, scValToNative, xdr } from '@stellar/stellar-sdk';
import { Policy, Status, type RouterAssetConfig } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { ConfigError, DecodeError } from '../src/errors.js';
import {
  feedConstructorArgs,
  fromVariant,
  keyFromNative,
  keyToScVal,
  priceTuple,
  routerConfigToScVal,
  scvI128,
  scvStruct,
  scvU64,
  scvVariant,
  toVariant,
} from '../src/scval.js';
import { ORACLE, TOKEN } from './support.js';

const plain = (value: xdr.ScVal) => JSON.parse(JSON.stringify(value));
const native = (value: xdr.ScVal) => scValToNative(value);

describe('scvStruct', () => {
  it('orders fields by name as the host requires', () => {
    const fields = plain(scvStruct({ zeta: scvU64(1), alpha: scvU64(2), mid: scvU64(3) })).map as {
      key: { symbol: string };
    }[];
    expect(fields.map((f) => f.key.symbol)).toEqual(['alpha', 'mid', 'zeta']);
  });
});

describe('asset keys', () => {
  it('encodes and decodes the SEP-40 Asset enum', () => {
    expect(native(keyToScVal({ other: 'XLM' }))).toEqual(['Other', 'XLM']);
    expect(native(keyToScVal({ stellar: TOKEN }))).toEqual(['Stellar', TOKEN]);
    expect(keyFromNative(['Other', 'XLM'])).toEqual({ other: 'XLM' });
    expect(keyFromNative(['Stellar', TOKEN])).toEqual({ stellar: TOKEN });
  });

  it('refuses a key that still has per network addresses', () => {
    expect(() => keyToScVal({ stellar: { mainnet: TOKEN, testnet: null } })).toThrow(ConfigError);
  });

  it('rejects unknown encodings', () => {
    expect(() => keyFromNative(['Nope', 'x'])).toThrow(DecodeError);
    expect(() => keyFromNative('Other')).toThrow(DecodeError);
  });
});

describe('variant names', () => {
  it.each([
    ['median', 'Median'],
    ['first_healthy', 'FirstHealthy'],
    ['ok', 'Ok'],
    ['non_positive', 'NonPositive'],
  ])('maps %s to %s and back', (value, name) => {
    expect(toVariant(value)).toBe(name);
    expect(fromVariant(name)).toBe(value);
  });

  it('round trips every policy and status', () => {
    for (const value of [...Object.values(Policy), ...Object.values(Status)]) {
      expect(fromVariant(toVariant(value))).toBe(value);
    }
  });
});

describe('numbers and variants', () => {
  it('encodes integers with the widths the contracts expect', () => {
    expect(Object.keys(plain(scvU64(5)))).toEqual(['u64']);
    expect(Object.keys(plain(scvI128('-7')))).toEqual(['i128']);
    expect(native(scvI128(123456789012345678901234567890n))).toBe(123456789012345678901234567890n);
  });

  it('encodes unit variants as a one element vector', () => {
    expect(native(scvVariant('Median'))).toEqual(['Median']);
  });
});

describe('routerConfigToScVal', () => {
  const config: RouterAssetConfig = {
    sources: [
      { oracle: ORACLE, asset: { other: 'XLM' }, decimals: 14 },
      { oracle: TOKEN, asset: { stellar: TOKEN }, decimals: 8 },
    ],
    min_sources: 2,
    max_age: 600,
    max_deviation_bps: 100,
    policy: Policy.FIRST_HEALTHY,
  };

  it('encodes a router asset config with the field types of the contract', () => {
    const decoded = native(routerConfigToScVal(config)) as Record<string, unknown>;
    expect(Object.keys(decoded)).toEqual([
      'max_age',
      'max_deviation_bps',
      'min_sources',
      'policy',
      'sources',
    ]);
    expect(decoded).toMatchObject({
      max_age: 600n,
      max_deviation_bps: 100,
      min_sources: 2,
      policy: ['FirstHealthy'],
    });
    expect(decoded['sources']).toEqual([
      { asset: ['Other', 'XLM'], decimals: 14, oracle: ORACLE },
      { asset: ['Stellar', TOKEN], decimals: 8, oracle: TOKEN },
    ]);
  });

  it('marks max_age as a u64 on the wire', () => {
    const entries = plain(routerConfigToScVal(config)).map as {
      key: { symbol: string };
      val: object;
    }[];
    expect(Object.keys(entries.find((e) => e.key.symbol === 'max_age')!.val)).toEqual(['u64']);
  });
});

describe('contract arguments', () => {
  it('builds constructor arguments in contract order', () => {
    const admin = Keypair.random().publicKey();
    const args = feedConstructorArgs(admin, { other: 'USD' }, 14, 300);
    expect(args.map(native)).toEqual([admin, ['Other', 'USD'], 14, 300]);
  });

  it('builds the tuple the mock oracle takes in set_prices', () => {
    expect(native(priceTuple({ other: 'XLM' }, '11980677', 1797285776))).toEqual([
      ['Other', 'XLM'],
      11980677n,
      1797285776n,
    ]);
  });
});
