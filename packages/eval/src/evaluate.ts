import { BPS_SCALE, Outcome, Policy, Status, type FailReason } from '@price-quorum/types';
import { classifyRaw, type RawReading, type Reading } from './classify.js';
import { fitsI128 } from './normalize.js';

export interface Consensus {
  price: bigint;
  timestamp: bigint;
}

export interface Evaluation {
  consensus: Consensus | null;
  outcome: Outcome;
  healthy: number;
  spreadBps: bigint | null;
}

export function median(prices: bigint[]): bigint {
  if (prices.length === 0) throw new Error('median of empty list');
  const sorted = [...prices].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const n = sorted.length;
  if (n % 2 === 1) return sorted[(n - 1) / 2]!;
  const a = sorted[n / 2 - 1]!;
  const b = sorted[n / 2]!;
  return a + (b - a) / 2n;
}

export function deviationBps(prices: bigint[]): bigint | null {
  if (prices.length === 0) throw new Error('deviation of empty list');
  let min = prices[0]!;
  let max = prices[0]!;
  for (const p of prices) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  if (min <= 0n) throw new Error('deviation requires positive prices');
  const scaled = (max - min) * BigInt(BPS_SCALE);
  return fitsI128(scaled) ? scaled / min : null;
}

export function evaluateReadings(
  policy: Policy,
  minSources: number,
  maxDeviationBps: bigint,
  readings: Reading[],
): Evaluation {
  const healthy = readings.filter((r) => r.status === Status.OK);
  const count = healthy.length;
  if (count === 0 || count < minSources) {
    return { consensus: null, outcome: Outcome.INSUFFICIENT, healthy: count, spreadBps: null };
  }
  const first = healthy[0]!;
  if (policy === Policy.FIRST_HEALTHY) {
    return {
      consensus: { price: first.price, timestamp: first.timestamp },
      outcome: Outcome.OK,
      healthy: count,
      spreadBps: null,
    };
  }
  const prices = healthy.map((r) => r.price);
  const spread = deviationBps(prices);
  if (spread === null || spread > maxDeviationBps) {
    return { consensus: null, outcome: Outcome.DIVERGED, healthy: count, spreadBps: spread };
  }
  const oldest = healthy.reduce(
    (acc, r) => (r.timestamp < acc ? r.timestamp : acc),
    first.timestamp,
  );
  return {
    consensus: { price: median(prices), timestamp: oldest },
    outcome: Outcome.OK,
    healthy: count,
    spreadBps: spread,
  };
}

export interface EvalConfig {
  outDecimals: number;
  maxAge: bigint;
  minSources: number;
  maxDeviationBps: bigint;
  policy: Policy;
}

export interface EvalResult extends Evaluation {
  readings: Reading[];
  reason: FailReason | null;
}

export function evaluate(config: EvalConfig, raws: RawReading[], now: bigint): EvalResult {
  const readings = raws.map((r) => classifyRaw(r, config.outDecimals, now, config.maxAge));
  const evaluation = evaluateReadings(
    config.policy,
    config.minSources,
    config.maxDeviationBps,
    readings,
  );
  const reason: FailReason | null = evaluation.outcome === Outcome.OK ? null : evaluation.outcome;
  return { ...evaluation, readings, reason };
}
