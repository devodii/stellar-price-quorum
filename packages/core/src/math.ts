export const I128_MAX = (1n << 127n) - 1n;
export const I128_MIN = -(1n << 127n);
export const FUTURE_TOLERANCE = 60n;

export type Status = 'ok' | 'stale' | 'missing' | 'non_positive' | 'future' | 'failed';
export type Policy = 'median' | 'first_healthy';

export interface SourceReadingInput {
  decimals: number;
  price: bigint | null;
  timestamp: bigint;
  state?: 'missing' | 'broken';
}

export interface EvalConfig {
  outDecimals: number;
  maxAge: bigint;
  minSources: number;
  maxDeviationBps: bigint;
  policy: Policy;
}

export interface EvalReading {
  status: Status;
  price: bigint;
  timestamp: bigint;
}

export type FailReason = 'insufficient' | 'diverged' | 'overflow';

export interface EvalResult {
  readings: EvalReading[];
  healthy: number;
  consensus: { price: bigint; timestamp: bigint } | null;
  reason: FailReason | null;
  spreadBps: bigint | null;
}

const fitsI128 = (v: bigint) => v >= I128_MIN && v <= I128_MAX;

export function normalize(price: bigint, fromDecimals: number, toDecimals: number): bigint | null {
  if (fromDecimals === toDecimals) return price;
  if (fromDecimals < toDecimals) {
    const factor = 10n ** BigInt(toDecimals - fromDecimals);
    if (!fitsI128(factor)) return null;
    const scaled = price * factor;
    return fitsI128(scaled) ? scaled : null;
  }
  const factor = 10n ** BigInt(fromDecimals - toDecimals);
  return price / factor;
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
  const scaled = (max - min) * 10000n;
  if (!fitsI128(scaled)) return null;
  return scaled / min;
}

export function classify(
  input: SourceReadingInput,
  now: bigint,
  maxAge: bigint,
  outDecimals: number,
): EvalReading {
  const fail = (status: Status, timestamp = 0n): EvalReading => ({ status, price: 0n, timestamp });
  if (input.state === 'broken') return fail('failed');
  if (input.state === 'missing' || input.price === null) return fail('missing');
  const { price, timestamp } = input;
  if (price <= 0n) return fail('non_positive', timestamp);
  if (timestamp > now + FUTURE_TOLERANCE) return fail('future', timestamp);
  if (now > timestamp && now - timestamp > maxAge) return fail('stale', timestamp);
  const normalised = normalize(price, input.decimals, outDecimals);
  if (normalised === null) return fail('failed', timestamp);
  if (normalised <= 0n) return fail('non_positive', timestamp);
  return { status: 'ok', price: normalised, timestamp };
}

export function evaluate(
  config: EvalConfig,
  inputs: SourceReadingInput[],
  now: bigint,
): EvalResult {
  const readings = inputs.map((i) => classify(i, now, config.maxAge, config.outDecimals));
  const healthy = readings.filter((r) => r.status === 'ok');
  const base = { readings, healthy: healthy.length };
  if (healthy.length < config.minSources || healthy.length === 0) {
    return { ...base, consensus: null, reason: 'insufficient', spreadBps: null };
  }
  const first = healthy[0]!;
  if (config.policy === 'first_healthy') {
    return {
      ...base,
      consensus: { price: first.price, timestamp: first.timestamp },
      reason: null,
      spreadBps: null,
    };
  }
  const prices = healthy.map((r) => r.price);
  const spread = deviationBps(prices);
  if (spread === null) return { ...base, consensus: null, reason: 'overflow', spreadBps: null };
  if (spread > config.maxDeviationBps) {
    return { ...base, consensus: null, reason: 'diverged', spreadBps: spread };
  }
  const oldest = healthy.reduce(
    (acc, r) => (r.timestamp < acc ? r.timestamp : acc),
    first.timestamp,
  );
  return {
    ...base,
    consensus: { price: median(prices), timestamp: oldest },
    reason: null,
    spreadBps: spread,
  };
}
