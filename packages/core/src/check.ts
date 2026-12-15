import { evaluate } from './rules/index.js';
import {
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  Flag,
  Outcome,
  ReadState,
  Status,
  type EvaluateResponse,
  type FeedsRegistry,
  type Int128String,
  type Network,
  type RawReading,
  type Reading,
} from '@stellar-price-quorum/types';
import { zip3 } from './collections.js';
import type { AssetRules, ResolvedAsset } from './config.js';
import { ConfigError } from './errors.js';
import { readSep40, type Sep40Reading } from './oracle.js';
import { oraclesFor, type ResolvedSource } from './registry.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';

export const INFORMATIONAL_FLAGS: ReadonlySet<Flag> = new Set<Flag>([
  Flag.DECIMALS_DIFFER,
  Flag.RESOLUTION_DIFFERS,
  Flag.SINGLE_SOURCE,
]);

export interface CheckTarget {
  symbol: string;
  network: Network;
  outDecimals: number;
  rules: AssetRules;
  sources: ResolvedSource[];
}

export interface CheckReading extends Pick<Reading, 'status' | 'price'> {
  source: ResolvedSource;
  rawPrice: Int128String | null;
  decimals: number | null;
  resolution: number | null;
  timestamp: number | null;
  age: number | null;
  errors: string[];
}

export interface CheckResult extends Omit<EvaluateResponse, 'readings'> {
  asset: string;
  network: Network;
  now: number;
  outDecimals: number;
  rules: AssetRules;
  readings: CheckReading[];
  flags: Flag[];
}

export function targetFromAsset(
  asset: ResolvedAsset,
  network: Network,
  outDecimals: number,
): CheckTarget {
  return { symbol: asset.symbol, network, outDecimals, rules: asset.rules, sources: asset.sources };
}

export function defaultTarget(
  registry: FeedsRegistry,
  symbol: string,
  network: Network,
  outDecimals: number = DEFAULT_DECIMALS,
): CheckTarget {
  const sources = oraclesFor(registry, symbol, network);
  if (sources.length === 0) {
    throw new ConfigError(`no verified registry oracle serves ${symbol} on ${network}`);
  }
  return {
    symbol,
    network,
    outDecimals,
    rules: {
      policy: DEFAULT_POLICY,
      min_sources: Math.min(DEFAULT_MIN_SOURCES, sources.length),
      max_age: DEFAULT_MAX_AGE,
      max_deviation_bps: DEFAULT_MAX_DEVIATION_BPS,
    },
    sources,
  };
}

export function toRawReading({ meta, last, priceFailed }: Sep40Reading): RawReading {
  const decimals = meta?.decimals ?? 0;
  if (!meta || priceFailed) return { decimals, timestamp: 0, state: ReadState.BROKEN };
  if (!last) return { decimals, timestamp: 0, state: ReadState.MISSING };
  return { decimals, price: last.price, timestamp: last.timestamp };
}

function toCheckReadings(
  target: CheckTarget,
  raw: Sep40Reading[],
  judged: Reading[],
  now: number,
): CheckReading[] {
  return zip3(target.sources, raw, judged).map(([source, read, verdict]) => {
    const timestamp = read.last?.timestamp ?? null;
    return {
      source,
      status: verdict.status,
      price: verdict.price,
      rawPrice: read.last?.price ?? null,
      decimals: read.meta?.decimals ?? null,
      resolution: read.meta?.resolution ?? null,
      timestamp,
      age: timestamp === null ? null : now - timestamp,
      errors: read.errors,
    };
  });
}

function hasMixedValues(values: (number | null)[]): boolean {
  return new Set(values.filter((v) => v !== null)).size > 1;
}

export function collectFlags(
  readings: CheckReading[],
  outcome: Outcome,
  sourceCount: number,
): Flag[] {
  const flags = new Set<Flag>();
  for (const reading of readings) {
    if (reading.status !== Status.OK) flags.add(reading.status);
  }
  if (outcome === Outcome.INSUFFICIENT) flags.add(Flag.INSUFFICIENT_SOURCES);
  if (outcome === Outcome.DIVERGED) flags.add(Flag.DIVERGED);
  if (sourceCount === 1) flags.add(Flag.SINGLE_SOURCE);
  if (hasMixedValues(readings.map((r) => r.decimals))) flags.add(Flag.DECIMALS_DIFFER);
  if (hasMixedValues(readings.map((r) => r.resolution))) flags.add(Flag.RESOLUTION_DIFFERS);
  return [...flags];
}

export function assemble(target: CheckTarget, raw: Sep40Reading[], now: number): CheckResult {
  const { readings: judged, ...evaluation } = evaluate({
    ...target.rules,
    out_decimals: target.outDecimals,
    now,
    sources: raw.map(toRawReading),
  });
  const readings = toCheckReadings(target, raw, judged, now);
  return {
    ...evaluation,
    asset: target.symbol,
    network: target.network,
    now,
    outDecimals: target.outDecimals,
    rules: target.rules,
    readings,
    flags: collectFlags(readings, evaluation.outcome, target.sources.length),
  };
}

export async function check(target: CheckTarget, ctx: RpcContext): Promise<CheckResult> {
  const now = await latestLedgerTime(ctx);
  const raw = await Promise.all(target.sources.map((s) => readSep40(ctx, s.address, s.key)));
  return assemble(target, raw, now);
}
