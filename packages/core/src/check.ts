import {
  ConfigError,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  keyLabel,
  oraclesFor,
  usdBase,
  type PolicyName,
  type ResolvedAsset,
  type ResolvedKey,
  type ResolvedSource,
} from './registry.js';
import {
  evaluate,
  type FailReason,
  type Policy,
  type SourceReadingInput,
  type Status,
} from './math.js';
import { readSep40, type Sep40Reading } from './oracle.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';
import type { Network, Registry } from './schema.js';

export type Flag =
  | 'stale'
  | 'missing'
  | 'non_positive'
  | 'future'
  | 'failed'
  | 'diverged'
  | 'insufficient_sources'
  | 'single_source'
  | 'decimals_differ'
  | 'resolution_differs';

export const INFORMATIONAL_FLAGS: ReadonlySet<Flag> = new Set([
  'decimals_differ',
  'resolution_differs',
  'single_source',
]);

export interface CheckTarget {
  symbol: string;
  network: Network;
  outDecimals: number;
  policy: PolicyName;
  minSources: number;
  maxAge: number;
  maxDeviationBps: number;
  sources: ResolvedSource[];
}

export interface CheckReading {
  label: string;
  oracleId: string | null;
  address: string;
  key: string;
  status: Status;
  price: bigint;
  rawPrice: bigint | null;
  decimals: number | null;
  resolution: number | null;
  timestamp: bigint | null;
  age: bigint | null;
  error?: string;
}

export interface CheckResult {
  asset: string;
  network: Network;
  now: bigint;
  outDecimals: number;
  policy: PolicyName;
  minSources: number;
  maxAge: number;
  maxDeviationBps: number;
  readings: CheckReading[];
  healthy: number;
  spreadBps: bigint | null;
  consensus: { price: bigint; timestamp: bigint } | null;
  reason: FailReason | null;
  flags: Flag[];
  ok: boolean;
}

export function targetFromAsset(
  asset: ResolvedAsset,
  network: Network,
  outDecimals: number,
): CheckTarget {
  return {
    symbol: asset.symbol,
    network,
    outDecimals,
    policy: asset.policy,
    minSources: asset.minSources,
    maxAge: asset.maxAge,
    maxDeviationBps: asset.maxDeviationBps,
    sources: asset.sources,
  };
}

export interface DefaultTargetOptions {
  base?: ResolvedKey;
  maxAge?: number;
  maxDeviationBps?: number;
  outDecimals?: number;
}

export function defaultTarget(
  registry: Registry,
  symbol: string,
  network: Network,
  options: DefaultTargetOptions = {},
): CheckTarget {
  const sources = oraclesFor(registry, symbol, network, options.base ?? usdBase());
  if (sources.length === 0) {
    throw new ConfigError(`no verified registry oracle serves ${symbol} on ${network}`);
  }
  return {
    symbol,
    network,
    outDecimals: options.outDecimals ?? 14,
    policy: 'median',
    minSources: Math.min(2, sources.length),
    maxAge: options.maxAge ?? DEFAULT_MAX_AGE,
    maxDeviationBps: options.maxDeviationBps ?? DEFAULT_MAX_DEVIATION_BPS,
    sources,
  };
}

function toInput(r: Sep40Reading): SourceReadingInput {
  if (r.decimals === null || r.priceFailed) {
    return { decimals: r.decimals ?? 0, price: null, timestamp: 0n, state: 'broken' };
  }
  if (r.price === null || r.timestamp === null) {
    return { decimals: r.decimals, price: null, timestamp: 0n, state: 'missing' };
  }
  return { decimals: r.decimals, price: r.price, timestamp: r.timestamp };
}

export function assemble(target: CheckTarget, raw: Sep40Reading[], now: bigint): CheckResult {
  const inputs = raw.map(toInput);
  const result = evaluate(
    {
      outDecimals: target.outDecimals,
      maxAge: BigInt(target.maxAge),
      minSources: target.minSources,
      maxDeviationBps: BigInt(target.maxDeviationBps),
      policy: target.policy as Policy,
    },
    inputs,
    now,
  );
  const readings: CheckReading[] = raw.map((r, i) => {
    const source = target.sources[i]!;
    const evaluated = result.readings[i]!;
    return {
      label: source.label,
      oracleId: source.oracleId,
      address: source.address,
      key: keyLabel(source.key),
      status: evaluated.status,
      price: evaluated.price,
      rawPrice: r.price,
      decimals: r.decimals,
      resolution: r.resolution,
      timestamp: r.timestamp,
      age: r.timestamp === null ? null : now - r.timestamp,
      ...(r.error ? { error: r.error } : {}),
    };
  });
  const flags = new Set<Flag>();
  for (const reading of readings) {
    if (reading.status !== 'ok') flags.add(reading.status);
  }
  if (result.reason === 'insufficient') flags.add('insufficient_sources');
  if (result.reason === 'diverged' || result.reason === 'overflow') flags.add('diverged');
  if (target.sources.length === 1) flags.add('single_source');
  const decimals = new Set(readings.map((r) => r.decimals).filter((d) => d !== null));
  const resolutions = new Set(readings.map((r) => r.resolution).filter((d) => d !== null));
  if (decimals.size > 1) flags.add('decimals_differ');
  if (resolutions.size > 1) flags.add('resolution_differs');
  return {
    asset: target.symbol,
    network: target.network,
    now,
    outDecimals: target.outDecimals,
    policy: target.policy,
    minSources: target.minSources,
    maxAge: target.maxAge,
    maxDeviationBps: target.maxDeviationBps,
    readings,
    healthy: result.healthy,
    spreadBps: result.spreadBps,
    consensus: result.consensus,
    reason: result.reason,
    flags: [...flags],
    ok: result.consensus !== null,
  };
}

export async function check(
  target: CheckTarget,
  ctx: RpcContext,
  options: { now?: bigint } = {},
): Promise<CheckResult> {
  const now = options.now ?? (await latestLedgerTime(ctx));
  const raw = await Promise.all(target.sources.map((s) => readSep40(ctx, s.address, s.key)));
  return assemble(target, raw, now);
}

export function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}
