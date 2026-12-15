import type { FeedsRegistry, Network, Snapshot, SnapshotOracle } from '@stellar-price-quorum/types';
import { ConfigError } from './errors.js';
import { keyLabel } from './key.js';
import { readHistory, readMeta } from './oracle.js';
import { oraclesFor, registryKey } from './registry.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';
import { validateSnapshot } from './schema.js';

const MAX_RECORDS = 32;
const SNAPSHOT_IDS: Record<string, string> = { 'reflector-cex': 'reflector' };

export function snapshotId(oracleId: string): string {
  return SNAPSHOT_IDS[oracleId] ?? oracleId;
}

function assertCapturable(registry: FeedsRegistry, assets: string[], records: number): void {
  if (!Number.isInteger(records) || records < 1 || records > MAX_RECORDS) {
    throw new ConfigError(`records must be an integer from 1 to ${MAX_RECORDS}`);
  }
  const unknown = assets.filter((asset) => !(asset in registry.assets));
  if (unknown.length > 0) {
    throw new ConfigError(
      `unknown asset ${unknown.join(', ')}; registry assets are: ${Object.keys(registry.assets).join(', ')}`,
    );
  }
}

export function capturableOracles(
  registry: FeedsRegistry,
  assets: string[],
  network: Network,
): { id: string; address: string }[] {
  const serving = new Map<string, string>();
  for (const asset of assets) {
    for (const source of oraclesFor(registry, asset, network)) {
      serving.set(source.oracleId, source.address);
    }
  }
  return [...serving].map(([id, address]) => ({ id, address }));
}

async function captureOracle(
  ctx: RpcContext,
  registry: FeedsRegistry,
  oracle: { id: string; address: string },
  assets: string[],
  records: number,
): Promise<SnapshotOracle | null> {
  const meta = await readMeta(ctx, oracle.address);
  const prices: SnapshotOracle['prices'] = {};
  for (const asset of assets) {
    const key = registryKey(registry, asset, oracle.id, ctx.network);
    if (!key) continue;
    const history = await readHistory(ctx, oracle.address, key, records);
    if (history.length > 0) prices[asset] = history;
  }
  if (Object.keys(prices).length === 0) return null;
  return {
    address: oracle.address,
    decimals: meta.decimals,
    resolution: meta.resolution,
    base: keyLabel(meta.base),
    prices,
  };
}

export async function capture(
  ctx: RpcContext,
  registry: FeedsRegistry,
  assets: string[],
  records = 1,
): Promise<Snapshot> {
  assertCapturable(registry, assets, records);
  const candidates = capturableOracles(registry, assets, ctx.network);
  if (candidates.length === 0) {
    throw new ConfigError(`no verified oracle serves ${assets.join(', ')} on ${ctx.network}`);
  }
  const oracles: Snapshot['oracles'] = {};
  for (const candidate of candidates) {
    const captured = await captureOracle(ctx, registry, candidate, assets, records);
    if (captured) oracles[snapshotId(candidate.id)] = captured;
  }
  if (Object.keys(oracles).length === 0) {
    throw new ConfigError('every oracle returned no prices for the requested assets');
  }
  return validateSnapshot({
    version: 1,
    network: ctx.network,
    captured_at: await latestLedgerTime(ctx),
    oracles,
  });
}
