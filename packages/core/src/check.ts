import {
  ConfigError,
  keyLabel,
  oraclesFor,
  usdBase,
  type ResolvedAsset,
  type ResolvedKey,
  type ResolvedSource,
} from './registry.js';
import { evaluate, type RawReading } from '@price-quorum/eval';
import {
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  FailReason,
  Flag,
  FLAG_INFORMATIONAL,
  ReadState,
  Status,
  type Policy,
} from '@price-quorum/types';
import { readSep40, type Sep40Reading } from './oracle.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';
import type { Network, Registry } from './schema.js';

export type { Flag };

export const INFORMATIONAL_FLAGS: ReadonlySet<Flag> = new Set(FLAG_INFORMATIONAL);

export interface CheckTarget {
  symbol: string;
  network: Network;
  outDecimals: number;
  policy: Policy;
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
  policy: Policy;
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
    outDecimals: options.outDecimals ?? DEFAULT_DECIMALS,
    policy: DEFAULT_POLICY,
    minSources: Math.min(DEFAULT_MIN_SOURCES, sources.length),
    maxAge: options.maxAge ?? DEFAULT_MAX_AGE,
    maxDeviationBps: options.maxDeviationBps ?? DEFAULT_MAX_DEVIATION_BPS,
    sources,
  };
}

function toInput(r: Sep40Reading): RawReading {
  if (r.decimals === null || r.priceFailed) {
    return { decimals: r.decimals ?? 0, price: null, timestamp: 0n, state: ReadState.BROKEN };
  }
  if (r.price === null || r.timestamp === null) {
    return { decimals: r.decimals, price: null, timestamp: 0n, state: ReadState.MISSING };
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
      policy: target.policy,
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
    if (reading.status !== Status.OK) flags.add(reading.status);
  }
  if (result.reason === FailReason.INSUFFICIENT) flags.add(Flag.INSUFFICIENT_SOURCES);
  if (result.reason === FailReason.DIVERGED || result.reason === FailReason.OVERFLOW) {
    flags.add(Flag.DIVERGED);
  }
  if (target.sources.length === 1) flags.add(Flag.SINGLE_SOURCE);
  const decimals = new Set(readings.map((r) => r.decimals).filter((d) => d !== null));
  const resolutions = new Set(readings.map((r) => r.resolution).filter((d) => d !== null));
  if (decimals.size > 1) flags.add(Flag.DECIMALS_DIFFER);
  if (resolutions.size > 1) flags.add(Flag.RESOLUTION_DIFFERS);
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
