import { Keypair, scValToNative } from '@stellar/stellar-sdk';
import { Network } from '@stellar-price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../src/errors.js';
import {
  assertTestnet,
  deployMock,
  dropMockAsset,
  mirrorPrices,
  mirrorSource,
  recordTimestamp,
  scaleDecimal,
  scaleToMock,
  setMockBroken,
  setMockPrice,
  setPriceArgs,
} from '../src/mock.js';
import * as oracle from '../src/oracle.js';
import { loadRegistry } from '../src/registry.js';
import * as rpc from '../src/rpc.js';
import * as transaction from '../src/transaction.js';
import { fakeContext, ORACLE, TOKEN } from './support.js';

const signer = Keypair.random();
const testnet = fakeContext({}, Network.TESTNET);
const mainnet = fakeContext({}, Network.MAINNET);
const registry = loadRegistry();
const receipt = { hash: 'txhash', ledger: 1, returnValue: undefined };
const meta = (decimals: number) => ({ decimals, resolution: 300, base: { other: 'USD' } });

afterEach(() => vi.restoreAllMocks());

describe('scaleDecimal', () => {
  it.each([
    ['0', 14, '0'],
    ['1', 8, '100000000'],
    ['0.00000001', 8, '1'],
    ['0.2513', 14, '25130000000000'],
    ['123456.789', 8, '12345678900000'],
    ['1.50', 1, '15'],
    ['7', 0, '7'],
    ['0.10', 1, '1'],
  ])('scales %s to %i decimals as %s', (input, decimals, expected) => {
    expect(scaleDecimal(input, decimals)).toBe(expected);
  });

  it('refuses digits the oracle cannot keep, but allows trailing zeros', () => {
    expect(() => scaleDecimal('0.123456789', 8)).toThrow(/more decimals than the 8/);
    expect(scaleDecimal('0.100000000', 8)).toBe('10000000');
  });

  it.each(['', 'abc', '-1', '1.', '.5', '1,5', '1e3', '0x10', ' 1'])('rejects %j', (input) => {
    expect(() => scaleDecimal(input, 8)).toThrow(/not a plain decimal/);
  });

  it('rejects prices beyond an i128', () => {
    expect(() => scaleDecimal('170141183460469231731687303715884105728', 0)).toThrow(
      /does not fit/,
    );
    expect(scaleDecimal('170141183460469231731687303715884105727', 0)).toBe(
      '170141183460469231731687303715884105727',
    );
  });
});

describe('recordTimestamp', () => {
  it('subtracts the age from the ledger clock', () => {
    expect(recordTimestamp(1000)).toBe(1000);
    expect(recordTimestamp(1000, 250)).toBe(750);
    expect(recordTimestamp(1000, 1000)).toBe(0);
  });

  it.each([-1, 1.5, 1001, Number.NaN])('rejects an age of %s', (age) => {
    expect(() => recordTimestamp(1000, age)).toThrow(ConfigError);
  });
});

describe('scaleToMock', () => {
  it('rescales between decimals', () => {
    expect(scaleToMock('11980677016756', 14, 8)).toBe('11980677');
    expect(scaleToMock('11973388', 8, 14)).toBe('11973388000000');
  });

  it('rejects prices that vanish or overflow', () => {
    expect(() => scaleToMock('5', 14, 8)).toThrow(/cannot be scaled/);
    expect(() => scaleToMock('170141183460469231731687303715884105727', 0, 5)).toThrow(
      /cannot be scaled/,
    );
  });
});

describe('mirrorSource', () => {
  it('uses the first verified USD oracle of the registry on mainnet', () => {
    expect(mirrorSource(registry, 'XLM').label).toBe('reflector-cex');
    expect(mirrorSource(registry, 'BTC').label).toBe('reflector-cex');
  });

  it('fails for an asset nobody serves', () => {
    expect(() => mirrorSource(registry, 'DOGE')).toThrow(/no verified USD oracle serves DOGE/);
  });
});

describe('setPriceArgs', () => {
  it('encodes asset, price and timestamp in contract order', () => {
    expect(setPriceArgs('XLM', '11980677', 1_797_285_776).map((arg) => scValToNative(arg))).toEqual(
      [['Other', 'XLM'], 11980677n, 1_797_285_776n],
    );
  });
});

describe('assertTestnet', () => {
  it('only lets testnet through', () => {
    expect(() => assertTestnet(testnet)).not.toThrow();
    expect(() => assertTestnet(mainnet)).toThrow(/refusing to touch mainnet/);
  });
});

describe('mock writes', () => {
  const invoke = () => vi.spyOn(transaction, 'invoke').mockResolvedValue(receipt);

  it('sets a price scaled to the mock decimals at the ledger time minus the age', async () => {
    vi.spyOn(oracle, 'readMeta').mockResolvedValue(meta(8));
    vi.spyOn(rpc, 'latestLedgerTime').mockResolvedValue(1000);
    const spy = invoke();
    const result = await setMockPrice(testnet, signer, {
      mock: ORACLE,
      asset: 'XLM',
      price: '0.2513',
      ageSeconds: 40,
    });
    expect(result).toEqual({ txHash: 'txhash' });
    const [, , contract, fn, args] = spy.mock.calls[0]!;
    expect([contract, fn]).toEqual([ORACLE, 'set_price']);
    expect(args.map((arg) => scValToNative(arg))).toEqual([['Other', 'XLM'], 25130000n, 960n]);
  });

  it('refuses mainnet before reading or sending anything', async () => {
    const read = vi.spyOn(oracle, 'readMeta');
    const spy = invoke();
    await expect(
      setMockPrice(mainnet, signer, { mock: ORACLE, asset: 'XLM', price: '1' }),
    ).rejects.toThrow(ConfigError);
    await expect(dropMockAsset(mainnet, signer, { mock: ORACLE, asset: 'XLM' })).rejects.toThrow(
      ConfigError,
    );
    await expect(setMockBroken(mainnet, signer, { mock: ORACLE, broken: true })).rejects.toThrow(
      ConfigError,
    );
    await expect(
      deployMock(mainnet, signer, new Uint8Array(), { decimals: 14, resolution: 300 }),
    ).rejects.toThrow(ConfigError);
    expect(read).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects an invalid mock address and a bad price without sending', async () => {
    const spy = invoke();
    await expect(
      setMockPrice(testnet, signer, { mock: 'CABC', asset: 'XLM', price: '1' }),
    ).rejects.toThrow(/mock address/);
    vi.spyOn(oracle, 'readMeta').mockResolvedValue(meta(8));
    await expect(
      setMockPrice(testnet, signer, { mock: ORACLE, asset: 'XLM', price: 'cheap' }),
    ).rejects.toThrow(/plain decimal/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('drops an asset', async () => {
    const spy = invoke();
    await expect(dropMockAsset(testnet, signer, { mock: ORACLE, asset: 'XLM' })).resolves.toEqual({
      txHash: 'txhash',
    });
    const [, , , fn, args] = spy.mock.calls[0]!;
    expect(fn).toBe('remove_asset');
    expect(args.map((arg) => scValToNative(arg))).toEqual([['Other', 'XLM']]);
  });

  it('turns broken mode on and off', async () => {
    const spy = invoke();
    await setMockBroken(testnet, signer, { mock: ORACLE, broken: true });
    await setMockBroken(testnet, signer, { mock: ORACLE, broken: false });
    expect(spy.mock.calls.map(([, , , fn, args]) => [fn, scValToNative(args[0]!)])).toEqual([
      ['set_broken', true],
      ['set_broken', false],
    ]);
  });
});

describe('deployMock', () => {
  it('uploads the wasm and creates the mock with the signer as admin', async () => {
    const hash = Buffer.from('hash');
    vi.spyOn(transaction, 'uploadWasm').mockResolvedValue({ hash, txHash: 'up' });
    const create = vi
      .spyOn(transaction, 'createContract')
      .mockResolvedValue({ contractId: ORACLE, txHash: 'cr' });
    const result = await deployMock(testnet, signer, new Uint8Array([1]), {
      decimals: 8,
      resolution: 60,
    });
    expect(result).toEqual({ contractId: ORACLE, uploadTx: 'up', createTx: 'cr' });
    const args = create.mock.calls[0]![3].map((arg) => scValToNative(arg));
    expect(args).toEqual([signer.publicKey(), ['Other', 'USD'], 8, 60]);
  });
});

describe('mirrorPrices', () => {
  it('copies the mainnet reflector price scaled to the mock and writes it once', async () => {
    vi.spyOn(oracle, 'readMeta').mockResolvedValue(meta(8));
    vi.spyOn(rpc, 'latestLedgerTime').mockResolvedValue(1000);
    vi.spyOn(oracle, 'readSep40').mockResolvedValue({
      meta: meta(14),
      last: { price: '11980677016756', timestamp: 990 },
      priceFailed: false,
      errors: [],
    });
    const spy = vi.spyOn(transaction, 'invoke').mockResolvedValue(receipt);
    const result = await mirrorPrices(testnet, mainnet, registry, signer, {
      mock: ORACLE,
      assets: ['XLM', 'USDC'],
    });
    expect(result.decimals).toBe(8);
    expect(result.mirrored).toEqual([
      { asset: 'XLM', source: 'reflector-cex', sourcePrice: '11980677016756', price: '11980677' },
      { asset: 'USDC', source: 'reflector-cex', sourcePrice: '11980677016756', price: '11980677' },
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    const [, , , fn, args] = spy.mock.calls[0]!;
    expect(fn).toBe('set_prices');
    expect(scValToNative(args[0]!)).toEqual([
      [['Other', 'XLM'], 11980677n, 1000n],
      [['Other', 'USDC'], 11980677n, 1000n],
    ]);
  });

  it('fails without writing when a mainnet source has no price', async () => {
    vi.spyOn(oracle, 'readMeta').mockResolvedValue(meta(8));
    vi.spyOn(oracle, 'readSep40').mockResolvedValue({
      meta: meta(14),
      last: null,
      priceFailed: false,
      errors: [],
    });
    const spy = vi.spyOn(transaction, 'invoke').mockResolvedValue(receipt);
    await expect(
      mirrorPrices(testnet, mainnet, registry, signer, { mock: TOKEN, assets: ['XLM'] }),
    ).rejects.toThrow(/reflector-cex gave no XLM price on mainnet/);
    expect(spy).not.toHaveBeenCalled();
  });
});
