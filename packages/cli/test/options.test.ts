import { Network } from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CliError } from '../src/errors.js';
import {
  loadContext,
  parseNetwork,
  requireResolved,
  resolveLoaded,
  rpcFor,
} from '../src/options.js';
import { QUORUM_YAML, tempDir, writeTemp } from './support.js';

afterEach(() => vi.unstubAllEnvs());

describe('parseNetwork', () => {
  it('accepts the two networks and rejects others', () => {
    expect(parseNetwork('testnet')).toBe(Network.TESTNET);
    expect(parseNetwork('mainnet')).toBe(Network.MAINNET);
    expect(parseNetwork(undefined)).toBeUndefined();
    expect(() => parseNetwork('futurenet')).toThrow(/must be one of mainnet, testnet/);
  });
});

describe('loadContext', () => {
  it('defaults to mainnet without a config or flag', () => {
    vi.stubEnv('QUORUM_NETWORK', '');
    const loaded = loadContext({ config: undefined });
    expect(loaded.network).toBe(Network.MAINNET);
  });

  it('reads the config and takes its network', () => {
    vi.stubEnv('QUORUM_NETWORK', '');
    const loaded = loadContext({
      config: writeTemp('quorum.yaml', QUORUM_YAML.replace('mainnet', 'testnet')),
    });
    expect(loaded.network).toBe(Network.TESTNET);
    expect(loaded.config?.assets['XLM']?.max_age).toBe(900);
  });

  it('lets the flag beat the environment and the environment beat the config', () => {
    const config = writeTemp('quorum.yaml', QUORUM_YAML);
    vi.stubEnv('QUORUM_NETWORK', 'testnet');
    expect(loadContext({ config }).network).toBe(Network.TESTNET);
    expect(loadContext({ config, network: 'mainnet' }).network).toBe(Network.MAINNET);
  });

  it('fails when an explicitly named config does not exist', () => {
    expect(() => loadContext({ config: `${tempDir()}/nope.yaml` })).toThrow(CliError);
  });
});

describe('resolved config', () => {
  it('resolves against the loaded network', () => {
    const loaded = loadContext({
      config: writeTemp('quorum.yaml', QUORUM_YAML),
      network: 'mainnet',
    });
    expect(requireResolved(loaded, 'check').assets[0]?.rules.max_age).toBe(900);
  });

  it('is null without a config and required commands say so', () => {
    vi.stubEnv('QUORUM_NETWORK', '');
    const loaded = loadContext({ config: undefined });
    expect(resolveLoaded(loaded)).toBeNull();
    expect(() => requireResolved(loaded, 'deploy')).toThrow(/quorum deploy needs a quorum.yaml/);
  });
});

describe('rpcFor', () => {
  it('uses the override url when one is given', () => {
    expect(rpcFor(Network.TESTNET, { rpc: 'http://localhost:9' }).url).toBe('http://localhost:9');
  });
});
