import { Keypair } from '@stellar/stellar-sdk';
import * as core from '@price-quorum/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as funding from '../src/funding.js';
import {
  describeDeployment,
  describeMirror,
  parseBreakState,
  runMockBreak,
  runMockDeploy,
  runMockDrop,
  runMockMirror,
  runMockSet,
} from '../src/commands/mock.js';
import { CliError, EXIT_OK } from '../src/errors.js';
import { ORACLE } from './support.js';

const keypair = Keypair.random();
const target = { mock: ORACLE };
let output: string[];

beforeEach(() => {
  vi.stubEnv('QUORUM_SECRET_KEY', keypair.secret());
  vi.stubEnv('QUORUM_NETWORK', '');
  output = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => void output.push(line));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('parseBreakState', () => {
  it('defaults to on and accepts on and off', () => {
    expect(parseBreakState(undefined)).toBe(true);
    expect(parseBreakState('on')).toBe(true);
    expect(parseBreakState('off')).toBe(false);
  });

  it('rejects anything else', () => {
    expect(() => parseBreakState('maybe')).toThrow(/on or off/);
  });
});

describe('descriptions', () => {
  it('lists the deployment transactions', () => {
    const text = describeDeployment({ contractId: ORACLE, uploadTx: 'up', createTx: 'cr' }, 14);
    expect(text.split('\n')).toEqual([
      `deployed mock oracle ${ORACLE} (14 decimals)`,
      '  wasm upload tx up',
      '  creation tx    cr',
    ]);
  });

  it('shows source and mock price side by side', () => {
    const text = describeMirror(
      {
        mirrored: [
          {
            asset: 'XLM',
            source: 'reflector-cex',
            sourcePrice: '11980677016756',
            price: '11980677',
          },
        ],
        decimals: 8,
        txHash: 'abc',
      },
      ORACLE,
    );
    expect(text.split('\n')).toEqual([
      `mirrored 1 prices into ${ORACLE}, tx abc`,
      '  asset  source         source price    mock price',
      '  XLM    reflector-cex  11980677016756  0.11980677',
    ]);
  });
});

describe('mock commands', () => {
  it('sets a price with the age from the flag', async () => {
    const set = vi.spyOn(core, 'setMockPrice').mockResolvedValue({ txHash: 'tx1' });
    await expect(runMockSet('XLM', '0.2513', { ...target, age: '90' }, {})).resolves.toBe(EXIT_OK);
    expect(set.mock.calls[0]?.[2]).toEqual({
      mock: ORACLE,
      asset: 'XLM',
      price: '0.2513',
      ageSeconds: 90,
    });
    expect(output).toEqual(['set XLM to 0.2513, 90s old, tx tx1']);
  });

  it('drops an asset and toggles broken mode', async () => {
    vi.spyOn(core, 'dropMockAsset').mockResolvedValue({ txHash: 'tx2' });
    const broken = vi.spyOn(core, 'setMockBroken').mockResolvedValue({ txHash: 'tx3' });
    await runMockDrop('XLM', target, {});
    await runMockBreak('off', target, {});
    expect(broken.mock.calls[0]?.[2]).toEqual({ mock: ORACLE, broken: false });
    expect(output[0]).toContain('dropped XLM');
    expect(output[1]).toBe('broken mode off, tx tx3');
  });

  it('deploys with the requested decimals after making sure the account exists', async () => {
    const fund = vi.spyOn(funding, 'ensureFunded').mockResolvedValue();
    const deploy = vi
      .spyOn(core, 'deployMock')
      .mockResolvedValue({ contractId: ORACLE, uploadTx: 'up', createTx: 'cr' });
    await runMockDeploy({ decimals: '8', resolution: '60', fund: true }, {});
    expect(fund).toHaveBeenCalledWith(expect.anything(), expect.anything(), true);
    expect(deploy.mock.calls[0]?.[3]).toEqual({ decimals: 8, resolution: 60 });
    expect(output[0]?.split('\n')[0]).toBe(`deployed mock oracle ${ORACLE} (8 decimals)`);
  });

  it('mirrors prices reading mainnet read only', async () => {
    const mirror = vi
      .spyOn(core, 'mirrorPrices')
      .mockResolvedValue({ mirrored: [], decimals: 8, txHash: 'tx4' });
    await runMockMirror(['XLM'], target, {});
    expect(mirror.mock.calls[0]?.[1].network).toBe('mainnet');
    expect(mirror.mock.calls[0]?.[0].network).toBe('testnet');
  });

  it('prints json when asked to', async () => {
    vi.spyOn(core, 'dropMockAsset').mockResolvedValue({ txHash: 'tx2' });
    await runMockDrop('XLM', target, { json: true });
    expect(JSON.parse(output[0] ?? '')).toEqual({ asset: 'XLM', txHash: 'tx2' });
  });

  it('rejects bad numbers before touching the network', async () => {
    const set = vi.spyOn(core, 'setMockPrice');
    await expect(runMockSet('XLM', '1', { ...target, age: '-5' }, {})).rejects.toThrow(/--age/);
    await expect(runMockDeploy({ decimals: '99', resolution: '300' }, {})).rejects.toThrow(
      /--decimals/,
    );
    await expect(runMockDeploy({ decimals: '14', resolution: '0' }, {})).rejects.toThrow(
      /--resolution/,
    );
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    ['flag', { network: 'mainnet' }],
    ['env', {}],
  ])('refuses mainnet by %s before reading the key or the network', async (via, global) => {
    if (via === 'env') vi.stubEnv('QUORUM_NETWORK', 'mainnet');
    vi.stubEnv('QUORUM_SECRET_KEY', '');
    const set = vi.spyOn(core, 'setMockPrice');
    await expect(runMockSet('XLM', '1', target, global)).rejects.toThrow(CliError);
    await expect(runMockSet('XLM', '1', target, global)).rejects.toThrow(/only exist on testnet/);
    expect(set).not.toHaveBeenCalled();
  });
});
