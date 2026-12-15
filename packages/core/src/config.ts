import {
  DEFAULT_BASE_SYMBOL,
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  DEFAULT_RESOLUTION,
  MAX_SOURCES,
  type AssetKey,
  type FeedsRegistry,
  type Network,
  type QuorumAssetConfig,
  type QuorumConfig,
  type RouterAssetConfig,
  type SourceSpec,
} from '@stellar-price-quorum/types';
import { ConfigError } from './errors.js';
import { keyLabel, otherKey, resolveKey, type ConcreteKey } from './key.js';
import { registryKey, type ResolvedSource } from './registry.js';

export type AssetRules = Omit<RouterAssetConfig, 'sources'>;

export interface ResolvedAsset {
  symbol: string;
  routerKey: ConcreteKey;
  rules: AssetRules;
  sources: ResolvedSource[];
}

export interface ResolvedConfig {
  network: Network;
  base: ConcreteKey;
  decimals: number;
  resolution: number;
  router: string | null;
  assets: ResolvedAsset[];
}

function requireKey(key: AssetKey, network: Network, where: string): ConcreteKey {
  const resolved = resolveKey(key, network);
  if (!resolved)
    throw new ConfigError(`${where}: no address for ${network}; set one or use { other: SYMBOL }`);
  return resolved;
}

function resolveAddressSource(
  spec: SourceSpec,
  address: string,
  network: Network,
  asset: string,
  where: string,
): ResolvedSource {
  if (!spec.key) {
    throw new ConfigError(
      `${where}: a source with "address" needs a "key", for example { other: ${asset} }`,
    );
  }
  return { label: address, oracleId: null, address, key: requireKey(spec.key, network, where) };
}

function servingOracles(registry: FeedsRegistry, asset: string, network: Network): string[] {
  return Object.keys(registry.assets[asset]?.keys ?? {}).filter(
    (id) => registryKey(registry, asset, id, network) !== null,
  );
}

function resolveRegistrySource(
  registry: FeedsRegistry,
  spec: SourceSpec,
  id: string,
  network: Network,
  asset: string,
  where: string,
): ResolvedSource {
  if (spec.key) {
    throw new ConfigError(
      `${where}: remove "key" from registry source "${id}", it is taken from the registry`,
    );
  }
  const oracle = registry.oracles[id];
  if (!oracle) {
    throw new ConfigError(
      `${where}: unknown oracle "${id}"; registry ids are: ${Object.keys(registry.oracles).join(', ')}`,
    );
  }
  if (!oracle.verified) {
    throw new ConfigError(
      `${where}: oracle "${id}" is not verified in the registry; use its address directly`,
    );
  }
  const address = oracle.contracts[network];
  if (!address) {
    throw new ConfigError(
      `${where}: oracle "${id}" has no contract on ${network}; pick another oracle or network`,
    );
  }
  const key = registryKey(registry, asset, id, network);
  if (!key) {
    const serving = servingOracles(registry, asset, network);
    const hint =
      serving.length > 0
        ? `oracles serving it on ${network}: ${serving.join(', ')}`
        : `no registry oracle serves it on ${network}`;
    throw new ConfigError(`${where}: oracle "${id}" has no key for asset ${asset}; ${hint}`);
  }
  return { label: id, oracleId: id, address, key };
}

export function resolveSource(
  registry: FeedsRegistry,
  network: Network,
  asset: string,
  spec: SourceSpec,
  where = `assets.${asset}.sources`,
): ResolvedSource {
  if (spec.oracle !== undefined && spec.address !== undefined) {
    throw new ConfigError(`${where}: a source has both "oracle" and "address"; keep exactly one`);
  }
  if (spec.address !== undefined)
    return resolveAddressSource(spec, spec.address, network, asset, where);
  if (spec.oracle !== undefined)
    return resolveRegistrySource(registry, spec, spec.oracle, network, asset, where);
  throw new ConfigError(`${where}: a source needs either "oracle" (a registry id) or "address"`);
}

function assertUniqueSources(sources: ResolvedSource[], where: string): void {
  const seen = new Set<string>();
  for (const source of sources) {
    const id = `${source.address}:${'other' in source.key ? 'other' : 'stellar'}:${keyLabel(source.key)}`;
    if (seen.has(id)) {
      throw new ConfigError(
        `${where}.sources: ${source.label} is listed twice with the same key; remove the duplicate`,
      );
    }
    seen.add(id);
  }
}

function resolveMinSources(asset: QuorumAssetConfig, sourceCount: number, where: string): number {
  const minSources = asset.min_sources ?? Math.min(DEFAULT_MIN_SOURCES, sourceCount);
  if (minSources < 1 || minSources > sourceCount) {
    throw new ConfigError(
      `${where}.min_sources: ${minSources} is out of range; use 1 to ${sourceCount} (the number of sources)`,
    );
  }
  return minSources;
}

function resolveAsset(
  registry: FeedsRegistry,
  network: Network,
  symbol: string,
  asset: QuorumAssetConfig,
): ResolvedAsset {
  const where = `assets.${symbol}`;
  if (asset.sources.length > MAX_SOURCES) {
    throw new ConfigError(
      `${where}.sources: ${asset.sources.length} sources but the router allows at most ${MAX_SOURCES}`,
    );
  }
  const sources = asset.sources.map((spec, i) =>
    resolveSource(registry, network, symbol, spec, `${where}.sources[${i}]`),
  );
  assertUniqueSources(sources, where);
  return {
    symbol,
    routerKey: requireKey(asset.key, network, `${where}.key`),
    rules: {
      policy: asset.policy ?? DEFAULT_POLICY,
      min_sources: resolveMinSources(asset, sources.length, where),
      max_age: asset.max_age ?? DEFAULT_MAX_AGE,
      max_deviation_bps: asset.max_deviation_bps ?? DEFAULT_MAX_DEVIATION_BPS,
    },
    sources,
  };
}

function resolveBase(base: QuorumConfig['base'], network: Network): ConcreteKey {
  const configured = base ?? DEFAULT_BASE_SYMBOL;
  return typeof configured === 'string'
    ? otherKey(configured)
    : requireKey(configured, network, 'base');
}

export function resolveConfig(config: QuorumConfig, registry: FeedsRegistry): ResolvedConfig {
  const { network } = config;
  return {
    network,
    base: resolveBase(config.base, network),
    decimals: config.decimals ?? DEFAULT_DECIMALS,
    resolution: config.resolution ?? DEFAULT_RESOLUTION,
    router: config.router ?? null,
    assets: Object.entries(config.assets).map(([symbol, asset]) =>
      resolveAsset(registry, network, symbol, asset),
    ),
  };
}
