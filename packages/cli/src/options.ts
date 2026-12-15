import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getServer,
  loadRegistry,
  parseQuorumConfig,
  resolveConfig,
  type ResolvedConfig,
  type RpcContext,
} from '@stellar-price-quorum/core';
import { Network, type FeedsRegistry, type QuorumConfig } from '@stellar-price-quorum/types';
import { CliError } from './errors.js';

const DEFAULT_CONFIG_FILE = 'quorum.yaml';
const NETWORKS: readonly string[] = Object.values(Network);

const isNetwork = (value: string): value is Network => NETWORKS.includes(value);

export interface GlobalOptions {
  network?: string;
  rpc?: string;
  json?: boolean;
  config?: string;
}

export interface Loaded {
  registry: FeedsRegistry;
  configPath: string;
  config: QuorumConfig | null;
  network: Network;
}

export function parseNetwork(value: string | undefined): Network | undefined {
  if (value === undefined) return undefined;
  if (!isNetwork(value)) {
    throw new CliError(`--network must be one of ${NETWORKS.join(', ')}, got "${value}"`);
  }
  return value;
}

function readConfig(configPath: string, explicit: boolean): QuorumConfig | null {
  if (existsSync(configPath)) return parseQuorumConfig(readFileSync(configPath, 'utf8'));
  if (explicit) throw new CliError(`config file ${configPath} does not exist`);
  return null;
}

export function loadContext(options: GlobalOptions): Loaded {
  const configPath = resolve(options.config ?? DEFAULT_CONFIG_FILE);
  const config = readConfig(configPath, options.config !== undefined);
  const network =
    parseNetwork(options.network) ??
    parseNetwork(process.env['QUORUM_NETWORK'] || undefined) ??
    config?.network ??
    Network.MAINNET;
  return { registry: loadRegistry(), configPath, config, network };
}

export function resolveLoaded(loaded: Loaded): ResolvedConfig | null {
  if (!loaded.config) return null;
  return resolveConfig({ ...loaded.config, network: loaded.network }, loaded.registry);
}

export function requireResolved(loaded: Loaded, command: string): ResolvedConfig {
  const resolved = resolveLoaded(loaded);
  if (!resolved)
    throw new CliError(`quorum ${command} needs a quorum.yaml; create one or pass --config`);
  return resolved;
}

export function rpcFor(network: Network, options: GlobalOptions): RpcContext {
  return getServer(network, options.rpc ? { url: options.rpc } : {});
}

export function parseWholeNumber(
  value: string,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || parsed < min || parsed > max) {
    throw new CliError(`${name} must be a whole number from ${min} to ${max}, got "${value}"`);
  }
  return parsed;
}

export function requireTestnet(options: GlobalOptions): void {
  const requested =
    parseNetwork(options.network) ?? parseNetwork(process.env['QUORUM_NETWORK'] || undefined);
  if (requested !== undefined && requested !== Network.TESTNET) {
    throw new CliError(
      `mock oracles only exist on ${Network.TESTNET}, refusing to run on ${requested}`,
    );
  }
}
