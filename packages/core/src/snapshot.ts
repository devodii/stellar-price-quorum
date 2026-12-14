import {
  ConfigError,
  keyLabel,
  oraclesFor,
  registryKey,
  usdBase,
  type ResolvedKey,
} from './registry.js';
import { readHistory, readMeta } from './oracle.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';
import {
  formatZodError,
  SnapshotSchema,
  type Network,
  type Registry,
  type Snapshot,
} from './schema.js';

export const SNAPSHOT_IDS: Record<string, string> = { 'reflector-cex': 'reflector' };

export function snapshotId(oracleId: string): string {
  return SNAPSHOT_IDS[oracleId] ?? oracleId;
}

export function parseSnapshot(text: string): Snapshot {
  const result = SnapshotSchema.safeParse(JSON.parse(text));
  if (!result.success) throw new ConfigError(formatZodError(result.error, 'snapshot'));
  return result.data;
}

export interface CaptureOptions {
  records?: number;
  base?: ResolvedKey;
  now?: bigint;
}

export async function capture(
  ctx: RpcContext,
  registry: Registry,
  assets: string[],
  oracleIds?: string[],
  options: CaptureOptions = {},
): Promise<Snapshot> {
  const network: Network = ctx.network;
  const records = options.records ?? 1;
  if (!Number.isInteger(records) || records < 1 || records > 32) {
    throw new ConfigError('records must be an integer from 1 to 32');
  }
  for (const asset of assets) {
    if (!(asset in registry.assets)) {
      throw new ConfigError(
        `unknown asset ${asset}; registry assets are: ${Object.keys(registry.assets).join(', ')}`,
      );
    }
  }
  const base = options.base ?? usdBase();
  const candidates = new Map<string, { address: string }>();
  for (const [id, oracle] of Object.entries(registry.oracles)) {
    if (oracleIds && !oracleIds.includes(id)) continue;
    if (!oracle.verified) continue;
    const address = oracle.contracts[network];
    if (!address) continue;
    const serves = assets.some((a) =>
      oraclesFor(registry, a, network, base).some((s) => s.oracleId === id),
    );
    if (serves) candidates.set(id, { address });
  }
  if (oracleIds) {
    for (const id of oracleIds) {
      if (!candidates.has(id)) {
        throw new ConfigError(
          `oracle ${id} is unknown, unverified, has no ${network} contract, or serves none of ${assets.join(', ')} in base USD`,
        );
      }
    }
  }
  if (candidates.size === 0) {
    throw new ConfigError(`no verified oracle serves ${assets.join(', ')} on ${network}`);
  }
  const captured = options.now ?? (await latestLedgerTime(ctx));
  const oracles: Snapshot['oracles'] = {};
  for (const [id, { address }] of candidates) {
    const name = snapshotId(id);
    if (name in oracles) throw new ConfigError(`two registry oracles map to snapshot id ${name}`);
    const meta = await readMeta(ctx, address);
    const prices: Snapshot['oracles'][string]['prices'] = {};
    for (const asset of assets) {
      const key = registryKey(registry, asset, id, network);
      if (!key) continue;
      const history = await readHistory(ctx, address, key, records);
      if (history.length === 0) continue;
      prices[asset] = history.map((h) => ({
        price: h.price.toString(),
        timestamp: Number(h.timestamp),
      }));
    }
    if (Object.keys(prices).length === 0) continue;
    oracles[name] = {
      address,
      decimals: meta.decimals,
      resolution: meta.resolution,
      base: keyLabel(meta.base),
      prices,
    };
  }
  if (Object.keys(oracles).length === 0) {
    throw new ConfigError('every oracle returned no prices for the requested assets');
  }
  return SnapshotSchema.parse({ version: 1, network, captured_at: Number(captured), oracles });
}
