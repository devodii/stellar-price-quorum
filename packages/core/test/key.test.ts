import { Network } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { keyLabel, otherKey, resolveKey, sameKey } from '../src/key.js';

const token = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';

describe('resolveKey', () => {
  it('passes symbol keys through and keeps a single address', () => {
    expect(resolveKey({ other: 'XLM' }, Network.MAINNET)).toEqual({ other: 'XLM' });
    expect(resolveKey({ stellar: token }, Network.TESTNET)).toEqual({ stellar: token });
  });

  it('picks the address of the requested network or null when it has none', () => {
    const key = { stellar: { mainnet: token, testnet: null } };
    expect(resolveKey(key, Network.MAINNET)).toEqual({ stellar: token });
    expect(resolveKey(key, Network.TESTNET)).toBeNull();
  });
});

describe('keyLabel and sameKey', () => {
  it('labels with the symbol or the address', () => {
    expect(keyLabel(otherKey('USDC'))).toBe('USDC');
    expect(keyLabel({ stellar: token })).toBe(token);
  });

  it('compares kind and label together', () => {
    expect(sameKey({ other: 'XLM' }, { other: 'XLM' })).toBe(true);
    expect(sameKey({ other: 'XLM' }, { other: 'USDC' })).toBe(false);
    expect(sameKey({ other: token }, { stellar: token })).toBe(false);
  });
});
