import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ConfigError,
  getServer,
  loadRegistry,
  NETWORKS,
  parseQuorumConfig,
  resolveConfig,
  type QuorumConfig,
  type Registry,
  type ResolvedConfig,
  type RpcContext,
} from '@price-quorum/core';
import { Network } from '@price-quorum/types';
import { CliError } from './errors.js';

export interface GlobalOptions {
  network?: string;
  rpc?: string;
  json?: boolean;
  config?: string;
}

export interface Loaded {
  registry: Registry;
  configPath: string;
  config: QuorumConfig | null;
  network: Network;
}

export function parseNetwork(value: string | undefined): Network | undefined {
  if (value === undefined) return undefined;
  if (!(NETWORKS as readonly string[]).includes(value)) {
    throw new CliError(`--network must be one of ${NETWORKS.join(', ')}, got "${value}"`);
  }
  return value as Network;
}

export function loadContext(g: GlobalOptions): Loaded {
  const registry = loadRegistry();
  const configPath = resolve(g.config ?? 'quorum.yaml');
  let config: QuorumConfig | null = null;
  if (existsSync(configPath)) {
    config = parseQuorumConfig(readFileSync(configPath, 'utf8'));
  } else if (g.config) {
    throw new CliError(`config file ${configPath} does not exist`);
  }
  const network =
    parseNetwork(g.network) ??
    parseNetwork(process.env['QUORUM_NETWORK']) ??
    config?.network ??
    Network.MAINNET;
  return { registry, configPath, config, network };
}

export function resolveLoaded(loaded: Loaded): ResolvedConfig {
  if (!loaded.config) throw new CliError('no quorum.yaml found; create one or pass --config');
  return resolveConfig({ ...loaded.config, network: loaded.network }, loaded.registry);
}

export function rpcFor(network: Network, g: GlobalOptions): RpcContext {
  return getServer(network, g.rpc ? { url: g.rpc } : {});
}

export function toCliError(error: unknown): CliError {
  if (error instanceof CliError) return error;
  if (error instanceof ConfigError) return new CliError(error.message);
  if (error instanceof Error) return new CliError(error.message);
  return new CliError(String(error));
}
