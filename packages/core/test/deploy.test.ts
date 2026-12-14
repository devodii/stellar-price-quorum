import { Account, Keypair, Operation, scValToNative, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  assetConfigToScVal,
  DeployError,
  mockConstructorArgs,
  policyToScVal,
  routerConstructorArgs,
  scvStruct,
  submit,
  wasmHash,
} from '../src/deploy.js';
import { keyToScVal } from '../src/oracle.js';
import type { RpcContext } from '../src/rpc.js';

const oracle = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';
const token = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';

const mapOf = (v: xdr.ScVal) =>
  (
    JSON.parse(JSON.stringify(v)) as {
      map: { key: { symbol: string }; val: Record<string, unknown> }[];
    }
  ).map;

describe('ScVal encoding', () => {
  it('orders struct fields by name as the host requires', () => {
    const v = scvStruct({
      zeta: xdr.ScVal.scvU32(1),
      alpha: xdr.ScVal.scvU32(2),
      mid: xdr.ScVal.scvU32(3),
    });
    const keys = mapOf(v).map((e) => e.key.symbol);
    expect(keys).toEqual(['alpha', 'mid', 'zeta']);
  });

  it('encodes policy as a unit enum variant', () => {
    expect(scValToNative(policyToScVal('median'))).toEqual(['Median']);
    expect(scValToNative(policyToScVal('first_healthy'))).toEqual(['FirstHealthy']);
  });

  it('encodes asset keys as the SEP-40 Asset enum', () => {
    expect(scValToNative(keyToScVal({ kind: 'other', symbol: 'XLM' }))).toEqual(['Other', 'XLM']);
    expect(scValToNative(keyToScVal({ kind: 'stellar', address: token }))).toEqual([
      'Stellar',
      token,
    ]);
  });

  it('encodes a router asset config with exact field types', () => {
    const v = assetConfigToScVal({
      sources: [
        { oracle, key: { kind: 'other', symbol: 'XLM' }, decimals: 14 },
        { oracle: token, key: { kind: 'stellar', address: token }, decimals: 8 },
      ],
      minSources: 2,
      maxAge: 600,
      maxDeviationBps: 100,
      policy: 'median',
    });
    const native = scValToNative(v) as Record<string, unknown>;
    expect(Object.keys(native)).toEqual([
      'max_age',
      'max_deviation_bps',
      'min_sources',
      'policy',
      'sources',
    ]);
    expect(native['max_age']).toBe(600n);
    expect(native['max_deviation_bps']).toBe(100);
    expect(native['min_sources']).toBe(2);
    expect(native['policy']).toEqual(['Median']);
    const sources = native['sources'] as Record<string, unknown>[];
    expect(sources[0]).toEqual({ asset: ['Other', 'XLM'], decimals: 14, oracle });
    expect(sources[1]).toEqual({ asset: ['Stellar', token], decimals: 8, oracle: token });
    const maxAge = mapOf(v).find((e) => e.key.symbol === 'max_age')!;
    expect(Object.keys(maxAge.val)).toEqual(['u64']);
  });

  it('builds constructor arguments in contract order', () => {
    const admin = Keypair.random().publicKey();
    const router = routerConstructorArgs(oracle, {
      baseKey: { kind: 'other', symbol: 'USD' },
      decimals: 14,
      resolution: 300,
    });
    expect(router.map((a) => scValToNative(a))).toEqual([oracle, ['Other', 'USD'], 14, 300]);
    const mock = mockConstructorArgs(oracle, { kind: 'other', symbol: 'USD' }, 8, 60);
    expect(mock.map((a) => scValToNative(a))).toEqual([oracle, ['Other', 'USD'], 8, 60]);
    expect(admin.startsWith('G')).toBe(true);
  });
});

describe('wasmHash', () => {
  it('is the sha256 of the bytes', () => {
    expect(wasmHash(new Uint8Array([])).toString('hex')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('submit', () => {
  const signer = Keypair.random();
  const fakeCtx = (simulate: () => unknown) => {
    const getAccount = vi.fn(async () => new Account(signer.publicKey(), '1'));
    const simulateTransaction = vi.fn(async () => simulate());
    const ctx = {
      server: { getAccount, simulateTransaction },
      network: 'testnet',
      passphrase: 'Test SDF Network ; September 2015',
      url: 'http://localhost',
      sourceAccount: signer.publicKey(),
    } as unknown as RpcContext;
    return { ctx, getAccount, simulateTransaction };
  };
  const op = Operation.invokeContractFunction({ contract: oracle, function: 'decimals', args: [] });

  it('does not retry a failed simulation and reports it as a deploy error', async () => {
    const { ctx, simulateTransaction } = fakeCtx(() => ({
      error: 'HostError: boom',
      id: '1',
      latestLedger: 1,
      events: [],
      _parsed: true,
    }));
    await expect(submit(ctx, signer, op, { attempts: 3 })).rejects.toThrow(DeployError);
    expect(simulateTransaction).toHaveBeenCalledTimes(1);
  });
});
