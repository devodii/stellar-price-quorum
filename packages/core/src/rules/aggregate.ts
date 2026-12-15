import { BPS_SCALE, MAX_SOURCES, Outcome, Policy, Status } from '@stellar-price-quorum/types';
import type { Reading } from './classify.js';
import { fitsI128 } from './normalize.js';

export interface Consensus {
  price: bigint;
  timestamp: bigint;
}

export interface Aggregate {
  consensus: Consensus | null;
  outcome: Outcome;
  healthy: number;
  spreadBps: bigint | null;
}

export interface Rules {
  policy: Policy;
  minSources: number;
  maxDeviationBps: bigint;
}

function middle(sorted: bigint[]): bigint {
  const mid = sorted.length / 2;
  if (sorted.length % 2 === 1) return sorted[Math.floor(mid)]!;
  const low = sorted[mid - 1]!;
  return low + (sorted[mid]! - low) / 2n;
}

function spreadBps(min: bigint, max: bigint): bigint | null {
  const scaled = (max - min) * BigInt(BPS_SCALE);
  return fitsI128(scaled) ? scaled / min : null;
}

export function aggregate(rules: Rules, readings: Reading[]): Aggregate {
  if (readings.length > MAX_SOURCES) throw new RangeError(`at most ${MAX_SOURCES} sources are supported`);
  const healthy = readings.filter((r) => r.status === Status.OK);
  const [first] = healthy;
  if (!first || healthy.length < rules.minSources) {
    return { consensus: null, outcome: Outcome.INSUFFICIENT, healthy: healthy.length, spreadBps: null };
  }
  const count = healthy.length;
  if (rules.policy === Policy.FIRST_HEALTHY) {
    return { consensus: { price: first.price, timestamp: first.timestamp }, outcome: Outcome.OK, healthy: count, spreadBps: null };
  }
  const prices = healthy.map((r) => r.price).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const spread = spreadBps(prices[0]!, prices[count - 1]!);
  if (spread === null || spread > rules.maxDeviationBps) {
    return { consensus: null, outcome: Outcome.DIVERGED, healthy: count, spreadBps: spread };
  }
  const oldest = healthy.reduce((acc, r) => (r.timestamp < acc ? r.timestamp : acc), first.timestamp);
  return { consensus: { price: middle(prices), timestamp: oldest }, outcome: Outcome.OK, healthy: count, spreadBps: spread };
}
