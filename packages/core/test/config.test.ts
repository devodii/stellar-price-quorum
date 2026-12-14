import { Network, Policy } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { resolveConfig, resolveSource } from '../src/config.js';
import { ConfigError } from '../src/errors.js';
import { loadRegistry } from '../src/registry.js';
import { parseQuorumConfig } from '../src/schema.js';
import { ORACLE, TOKEN } from './support.js';

const registry = loadRegistry();
const redstone = registry.oracles['redstone']?.contracts.mainnet;

const resolve = (spec: object, network: Network = Network.MAINNET, asset = 'XLM') =>
  resolveSource(registry, network, asset, spec);

const configYaml = (sources: string, extra = '') => `
version: 1
network: mainnet
assets:
  XLM:
    key: { other: XLM }
${extra}
    sources:
${sources}
`;

const resolved = (yaml: string) => resolveConfig(parseQuorumConfig(yaml), registry);

describe('resolveSource', () => {
  it('resolves a registry oracle to its address and key', () => {
    expect(resolve({ oracle: 'reflector-cex' })).toEqual({
      label: 'reflector-cex',
      oracleId: 'reflector-cex',
      address: ORACLE,
      key: { other: 'XLM' },
    });
  });

  it('resolves a raw address with its key', () => {
    expect(resolve({ address: ORACLE, key: { other: 'XLM' } })).toMatchObject({
      oracleId: null,
      address: ORACLE,
    });
  });

  it('rejects an unknown registry id and lists the known ones', () => {
    expect(() => resolve({ oracle: 'nope' })).toThrow(/unknown oracle "nope".*reflector-cex/);
  });

  it('rejects an oracle with no key for the asset and names who serves it', () => {
    expect(() => resolve({ oracle: 'redstone' }, Network.MAINNET, 'BTC')).toThrow(
      /no key for asset BTC; oracles serving it on mainnet: reflector-cex/,
    );
  });

  it('rejects an oracle with no contract on the network', () => {
    expect(() => resolve({ oracle: 'redstone' }, Network.TESTNET)).toThrow(
      /no contract on testnet/,
    );
  });

  it('rejects malformed source specs', () => {
    expect(() => resolve({ oracle: 'redstone', address: redstone })).toThrow(
      /both "oracle" and "address"/,
    );
    expect(() => resolve({})).toThrow(/needs either/);
    expect(() => resolve({ address: redstone })).toThrow(/needs a "key"/);
    expect(() => resolve({ oracle: 'redstone', key: { other: 'XLM' } })).toThrow(/remove "key"/);
    expect(() =>
      resolve({ address: redstone, key: { stellar: { mainnet: null, testnet: null } } }),
    ).toThrow(/no address for mainnet/);
  });
});

describe('resolveConfig', () => {
  it('applies the documented defaults', () => {
    const config = resolved(configYaml('      - oracle: reflector-cex\n      - oracle: redstone'));
    expect(config).toMatchObject({
      decimals: 14,
      resolution: 300,
      router: null,
      base: { other: 'USD' },
    });
    expect(config.assets[0]?.rules).toEqual({
      policy: Policy.MEDIAN,
      min_sources: 2,
      max_age: 600,
      max_deviation_bps: 100,
    });
  });

  it('uses a single source as its own minimum', () => {
    expect(resolved(configYaml('      - oracle: reflector-cex')).assets[0]?.rules.min_sources).toBe(
      1,
    );
  });

  it('accepts a mix of registry ids and raw addresses', () => {
    const dex = registry.oracles['reflector-dex']?.contracts.mainnet;
    const sources = `      - oracle: reflector-cex\n      - address: ${dex}\n        key: { stellar: ${TOKEN} }`;
    expect(resolved(configYaml(sources)).assets[0]?.sources).toHaveLength(2);
  });

  it('rejects more than five sources', () => {
    const six = Array(6).fill('      - oracle: reflector-cex').join('\n');
    expect(() => resolved(configYaml(six))).toThrow(/at most 5/);
  });

  it('rejects duplicate sources', () => {
    expect(() =>
      resolved(configYaml('      - oracle: reflector-cex\n      - oracle: reflector-cex')),
    ).toThrow(/listed twice/);
  });

  it('rejects a min_sources above the number of sources', () => {
    expect(() =>
      resolved(configYaml('      - oracle: reflector-cex', '    min_sources: 2')),
    ).toThrow(/min_sources.*out of range/);
  });

  it('rejects a router key that has no address on the network', () => {
    const yaml = configYaml('      - oracle: reflector-cex').replace(
      '{ other: XLM }',
      '{ stellar: { mainnet: null, testnet: null } }',
    );
    expect(() => resolved(yaml)).toThrow(ConfigError);
  });

  it('resolves a base given as an address key', () => {
    const yaml = configYaml('      - oracle: reflector-cex').replace(
      'network: mainnet',
      `network: mainnet\nbase: { stellar: ${TOKEN} }`,
    );
    expect(resolved(yaml).base).toEqual({ stellar: TOKEN });
  });
});
