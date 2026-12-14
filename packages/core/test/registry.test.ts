import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  loadRegistry,
  oraclesFor,
  parseQuorumConfig,
  resolveConfig,
  resolveKey,
  resolveSource,
} from '../src/registry.js';

const registry = loadRegistry();

describe('registry file', () => {
  it('parses and every oracle is verified with a source', () => {
    for (const [id, oracle] of Object.entries(registry.oracles)) {
      expect(oracle.verified, id).toBe(true);
      expect(oracle.decimals, id).not.toBeNull();
      expect(oracle.resolution, id).not.toBeNull();
    }
  });

  it('lists the v1 assets', () => {
    expect(Object.keys(registry.assets).sort()).toEqual(['BTC', 'ETH', 'EURC', 'USDC', 'XLM']);
  });

  it('has no redstone testnet contract and no redstone btc or eth key', () => {
    expect(registry.oracles['redstone']!.contracts.testnet).toBeNull();
    expect(registry.assets['BTC']!.keys['redstone']).toBeUndefined();
    expect(registry.assets['ETH']!.keys['redstone']).toBeUndefined();
  });

  it('resolves per network keys and returns null when a network has none', () => {
    const key = registry.assets['XLM']!.keys['redstone']!;
    expect(resolveKey(key, 'mainnet')).toEqual({
      kind: 'stellar',
      address: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
    });
    expect(resolveKey(key, 'testnet')).toBeNull();
  });
});

describe('oraclesFor', () => {
  const ids = (asset: string, network: 'mainnet' | 'testnet') =>
    oraclesFor(registry, asset, network).map((s) => s.oracleId);

  it('returns the USD based oracles serving XLM on mainnet and skips the USDC based dex', () => {
    expect(ids('XLM', 'mainnet')).toEqual(['reflector-cex', 'redstone']);
  });
  it('returns only reflector for BTC and ETH', () => {
    expect(ids('BTC', 'mainnet')).toEqual(['reflector-cex']);
    expect(ids('ETH', 'testnet')).toEqual(['reflector-cex']);
  });
  it('returns only reflector on testnet where redstone has no contract', () => {
    expect(ids('XLM', 'testnet')).toEqual(['reflector-cex']);
  });
  it('returns the dex when asked for its own base', () => {
    const dexBase = {
      kind: 'stellar',
      address: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
    } as const;
    expect(oraclesFor(registry, 'XLM', 'mainnet', dexBase).map((s) => s.oracleId)).toEqual([
      'reflector-dex',
    ]);
  });
});

describe('resolveSource errors', () => {
  const resolve = (spec: object, network: 'mainnet' | 'testnet' = 'mainnet', asset = 'XLM') =>
    resolveSource(registry, network, asset, spec);

  it('resolves a registry oracle', () => {
    const s = resolve({ oracle: 'reflector-cex' });
    expect(s.address).toBe('CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN');
    expect(s.key).toEqual({ kind: 'other', symbol: 'XLM' });
  });
  it('rejects an unknown registry id and lists the known ones', () => {
    expect(() => resolve({ oracle: 'nope' })).toThrow(/unknown oracle "nope".*reflector-cex/);
  });
  it('rejects an oracle with no key for the asset and names who serves it', () => {
    expect(() => resolve({ oracle: 'redstone' }, 'mainnet', 'BTC')).toThrow(/no key for asset BTC/);
  });
  it('rejects an oracle with no contract on the network', () => {
    expect(() => resolve({ oracle: 'redstone' }, 'testnet')).toThrow(/no contract on testnet/);
  });
  it('rejects a source with both oracle and address', () => {
    expect(() =>
      resolve({ oracle: 'redstone', address: registry.oracles['redstone']!.contracts.mainnet }),
    ).toThrow(/both "oracle" and "address"/);
  });
  it('rejects a source with neither', () => {
    expect(() => resolve({})).toThrow(/needs either/);
  });
  it('requires a key for a raw address', () => {
    expect(() => resolve({ address: registry.oracles['redstone']!.contracts.mainnet })).toThrow(
      /needs a "key"/,
    );
  });
});

const baseYaml = (sources: string, extra = '') => `
version: 1
network: mainnet
base: USD
decimals: 14
resolution: 300
router: null
assets:
  XLM:
    key: { other: XLM }
    policy: median
    ${extra}
    max_age: 600
    max_deviation_bps: 100
    sources:
${sources}
`;

describe('quorum.yaml', () => {
  it('resolves a valid config and defaults min_sources', () => {
    const dex = registry.oracles['reflector-dex']!.contracts.mainnet;
    const config = parseQuorumConfig(
      baseYaml(
        `      - oracle: reflector-cex\n      - oracle: redstone\n      - address: ${dex}\n        key: { stellar: CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA }`,
      ),
    );
    const resolved = resolveConfig(config, registry);
    expect(resolved.assets[0]!.sources).toHaveLength(3);
    expect(resolved.assets[0]!.minSources).toBe(2);
  });

  it('rejects more than five sources', () => {
    const six = Array(6).fill('      - oracle: reflector-cex').join('\n');
    expect(() => resolveConfig(parseQuorumConfig(baseYaml(six)), registry)).toThrow(/at most 5/);
  });

  it('rejects duplicate sources', () => {
    const dup = '      - oracle: reflector-cex\n      - oracle: reflector-cex';
    expect(() => resolveConfig(parseQuorumConfig(baseYaml(dup)), registry)).toThrow(/listed twice/);
  });

  it('rejects min_sources above the number of sources', () => {
    const y = baseYaml('      - oracle: reflector-cex', 'min_sources: 2');
    expect(() => resolveConfig(parseQuorumConfig(y), registry)).toThrow(
      /min_sources.*out of range/,
    );
  });

  it('rejects max_deviation_bps outside 1 to 10000 with a field path', () => {
    const y = baseYaml('      - oracle: reflector-cex').replace(
      'max_deviation_bps: 100',
      'max_deviation_bps: 10001',
    );
    expect(() => parseQuorumConfig(y)).toThrow(/assets\.XLM\.max_deviation_bps/);
    const z = baseYaml('      - oracle: reflector-cex').replace(
      'max_deviation_bps: 100',
      'max_deviation_bps: 0',
    );
    expect(() => parseQuorumConfig(z)).toThrow(ConfigError);
  });

  it('rejects an invalid contract id', () => {
    const y = baseYaml('      - address: CABC\n        key: { other: XLM }');
    expect(() => parseQuorumConfig(y)).toThrow(/assets\.XLM\.sources\.0\.address/);
  });

  it('rejects a well shaped contract id with a bad checksum', () => {
    const good = registry.oracles['redstone']!.contracts.mainnet!;
    const bad = `${good.slice(0, -1)}${good.endsWith('A') ? 'B' : 'A'}`;
    const y = baseYaml(`      - address: ${bad}\n        key: { other: XLM }`);
    expect(() => parseQuorumConfig(y)).toThrow(/checksum mismatch/);
  });
});
