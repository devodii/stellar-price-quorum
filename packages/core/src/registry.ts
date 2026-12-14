import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BASE_SYMBOL,
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  DEFAULT_RESOLUTION,
  MAX_SOURCES,
  type Policy,
} from '@price-quorum/types';
import { parse } from 'yaml';
import {
  formatZodError,
  QuorumConfigSchema,
  RegistrySchema,
  type Key,
  type Network,
  type OracleEntry,
  type QuorumConfig,
  type Registry,
  type SourceSpec,
} from './schema.js';

export class ConfigError extends Error {}

export type ResolvedKey = { kind: 'other'; symbol: string } | { kind: 'stellar'; address: string };

export interface ResolvedSource {
  label: string;
  oracleId: string | null;
  address: string;
  key: ResolvedKey;
}

export interface ResolvedAsset {
  symbol: string;
  routerKey: ResolvedKey;
  policy: Policy;
  minSources: number;
  maxAge: number;
  maxDeviationBps: number;
  sources: ResolvedSource[];
}

export interface ResolvedConfig {
  network: Network;
  base: ResolvedKey;
  decimals: number;
  resolution: number;
  router: string | null;
  assets: ResolvedAsset[];
}

export function defaultRegistryPath(): string {
  return fileURLToPath(new URL('../../../registry/feeds.yaml', import.meta.url));
}

export function parseRegistry(text: string): Registry {
  const result = RegistrySchema.safeParse(parse(text));
  if (!result.success) throw new ConfigError(formatZodError(result.error, 'registry'));
  return result.data;
}

export function loadRegistry(path: string = defaultRegistryPath()): Registry {
  return parseRegistry(readFileSync(path, 'utf8'));
}

export function parseQuorumConfig(text: string): QuorumConfig {
  const result = QuorumConfigSchema.safeParse(parse(text));
  if (!result.success) throw new ConfigError(formatZodError(result.error, 'quorum.yaml'));
  return result.data;
}

export function resolveKey(key: Key, network: Network): ResolvedKey | null {
  if ('other' in key) return { kind: 'other', symbol: key.other };
  if (typeof key.stellar === 'string') return { kind: 'stellar', address: key.stellar };
  const address = key.stellar[network];
  return address === null ? null : { kind: 'stellar', address };
}

export function keyLabel(key: ResolvedKey): string {
  return key.kind === 'other' ? key.symbol : key.address;
}

export function sameKey(a: ResolvedKey, b: ResolvedKey): boolean {
  return keyLabel(a) === keyLabel(b) && a.kind === b.kind;
}

export function oracleBase(oracle: OracleEntry, network: Network): ResolvedKey | null {
  return resolveKey(oracle.base, network);
}

export function oracleAddress(
  registry: Registry,
  oracleId: string,
  network: Network,
): string | null {
  return registry.oracles[oracleId]?.contracts[network] ?? null;
}

export function registryKey(
  registry: Registry,
  asset: string,
  oracleId: string,
  network: Network,
): ResolvedKey | null {
  const key = registry.assets[asset]?.keys[oracleId];
  return key ? resolveKey(key, network) : null;
}

export function usdBase(): ResolvedKey {
  return { kind: 'other', symbol: DEFAULT_BASE_SYMBOL };
}

export function oraclesFor(
  registry: Registry,
  asset: string,
  network: Network,
  base: ResolvedKey = usdBase(),
): ResolvedSource[] {
  const out: ResolvedSource[] = [];
  for (const [id, oracle] of Object.entries(registry.oracles)) {
    if (!oracle.verified) continue;
    const address = oracle.contracts[network];
    if (!address) continue;
    const oBase = oracleBase(oracle, network);
    if (!oBase || !sameKey(oBase, base)) continue;
    const key = registryKey(registry, asset, id, network);
    if (!key) continue;
    out.push({ label: id, oracleId: id, address, key });
  }
  return out;
}

export function resolveSource(
  registry: Registry,
  network: Network,
  assetSymbol: string,
  spec: SourceSpec,
  where = `assets.${assetSymbol}.sources`,
): ResolvedSource {
  const hasOracle = spec.oracle !== undefined;
  const hasAddress = spec.address !== undefined;
  if (hasOracle && hasAddress) {
    throw new ConfigError(`${where}: a source has both "oracle" and "address"; keep exactly one`);
  }
  if (!hasOracle && !hasAddress) {
    throw new ConfigError(`${where}: a source needs either "oracle" (a registry id) or "address"`);
  }
  if (hasAddress) {
    if (!spec.key) {
      throw new ConfigError(
        `${where}: a source with "address" needs a "key", for example { other: ${assetSymbol} }`,
      );
    }
    const key = resolveKey(spec.key, network);
    if (!key) {
      throw new ConfigError(
        `${where}: key has no address for ${network}; set one or use another source`,
      );
    }
    return { label: spec.address!, oracleId: null, address: spec.address!, key };
  }
  if (spec.key) {
    throw new ConfigError(
      `${where}: remove "key" from registry source "${spec.oracle}", it is taken from the registry`,
    );
  }
  const id = spec.oracle!;
  const oracle = registry.oracles[id];
  if (!oracle) {
    const known = Object.keys(registry.oracles).join(', ');
    throw new ConfigError(`${where}: unknown oracle "${id}"; registry ids are: ${known}`);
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
  const key = registryKey(registry, assetSymbol, id, network);
  if (!key) {
    const serving = Object.keys(registry.assets[assetSymbol]?.keys ?? {}).filter(
      (o) => registryKey(registry, assetSymbol, o, network) !== null,
    );
    const hint =
      serving.length > 0
        ? `oracles serving it on ${network}: ${serving.join(', ')}`
        : `no registry oracle serves it on ${network}`;
    throw new ConfigError(`${where}: oracle "${id}" has no key for asset ${assetSymbol}; ${hint}`);
  }
  return { label: id, oracleId: id, address, key };
}

export function resolveConfig(config: QuorumConfig, registry: Registry): ResolvedConfig {
  const network = config.network;
  const assets: ResolvedAsset[] = [];
  const configuredBase = config.base ?? DEFAULT_BASE_SYMBOL;
  let base: ResolvedKey;
  if (typeof configuredBase === 'string') {
    base = { kind: 'other', symbol: configuredBase };
  } else {
    const resolved = resolveKey(configuredBase, network);
    if (!resolved) throw new ConfigError(`base: no address for ${network}`);
    base = resolved;
  }
  for (const [symbol, asset] of Object.entries(config.assets)) {
    const at = `assets.${symbol}`;
    if (asset.sources.length > MAX_SOURCES) {
      throw new ConfigError(
        `${at}.sources: ${asset.sources.length} sources but the router allows at most ${MAX_SOURCES}`,
      );
    }
    const sources = asset.sources.map((s, i) =>
      resolveSource(registry, network, symbol, s, `${at}.sources[${i}]`),
    );
    const seen = new Set<string>();
    for (const s of sources) {
      const id = `${s.address}:${s.key.kind}:${keyLabel(s.key)}`;
      if (seen.has(id)) {
        throw new ConfigError(
          `${at}.sources: ${s.label} is listed twice with the same key; remove the duplicate`,
        );
      }
      seen.add(id);
    }
    const minSources = asset.min_sources ?? Math.min(DEFAULT_MIN_SOURCES, sources.length);
    if (minSources < 1 || minSources > sources.length) {
      throw new ConfigError(
        `${at}.min_sources: ${minSources} is out of range; use 1 to ${sources.length} (the number of sources)`,
      );
    }
    const routerKey = resolveKey(asset.key, network);
    if (!routerKey) {
      throw new ConfigError(
        `${at}.key: no address for ${network}; set one or use { other: SYMBOL }`,
      );
    }
    assets.push({
      symbol,
      routerKey,
      policy: asset.policy ?? DEFAULT_POLICY,
      minSources,
      maxAge: asset.max_age ?? DEFAULT_MAX_AGE,
      maxDeviationBps: asset.max_deviation_bps ?? DEFAULT_MAX_DEVIATION_BPS,
      sources,
    });
  }
  return {
    network,
    base,
    decimals: config.decimals ?? DEFAULT_DECIMALS,
    resolution: config.resolution ?? DEFAULT_RESOLUTION,
    router: config.router ?? null,
    assets,
  };
}
