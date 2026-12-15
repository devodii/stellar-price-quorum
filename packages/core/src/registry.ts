import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BASE_SYMBOL,
  type FeedsRegistry,
  type Network,
  type OracleEntry,
} from '@stellar-price-quorum/types';
import { otherKey, resolveKey, sameKey, type ConcreteKey } from './key.js';
import { parseRegistry } from './schema.js';

export interface ResolvedSource {
  label: string;
  oracleId: string | null;
  address: string;
  key: ConcreteKey;
}

export type RegistrySource = ResolvedSource & { oracleId: string };

const defaultBase: ConcreteKey = otherKey(DEFAULT_BASE_SYMBOL);

export function loadRegistry(
  path: string = fileURLToPath(new URL('../registry/feeds.yaml', import.meta.url)),
): FeedsRegistry {
  return parseRegistry(readFileSync(path, 'utf8'));
}

export function oracleBase(oracle: OracleEntry, network: Network): ConcreteKey | null {
  return resolveKey(oracle.base, network);
}

export function registryKey(
  registry: FeedsRegistry,
  asset: string,
  oracleId: string,
  network: Network,
): ConcreteKey | null {
  const key = registry.assets[asset]?.keys[oracleId];
  return key ? resolveKey(key, network) : null;
}

function sourceFromRegistry(
  registry: FeedsRegistry,
  oracleId: string,
  asset: string,
  network: Network,
  base: ConcreteKey,
): RegistrySource | null {
  const oracle = registry.oracles[oracleId];
  const address = oracle?.contracts[network];
  if (!oracle?.verified || !address) return null;
  const oracleBaseKey = oracleBase(oracle, network);
  if (!oracleBaseKey || !sameKey(oracleBaseKey, base)) return null;
  const key = registryKey(registry, asset, oracleId, network);
  return key ? { label: oracleId, oracleId, address, key } : null;
}

export function oraclesFor(
  registry: FeedsRegistry,
  asset: string,
  network: Network,
  base: ConcreteKey = defaultBase,
): RegistrySource[] {
  return Object.keys(registry.oracles)
    .map((id) => sourceFromRegistry(registry, id, asset, network, base))
    .filter((source): source is RegistrySource => source !== null);
}
