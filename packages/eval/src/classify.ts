import { FUTURE_TOLERANCE, type Status } from '@price-quorum/types';
import { normalize } from './normalize.js';

export interface Classified {
  status: Status;
  price: bigint;
}

export function classify(
  price: bigint,
  timestamp: bigint,
  sourceDecimals: number,
  outDecimals: number,
  now: bigint,
  maxAge: bigint,
): Classified {
  const rejected = (status: Status): Classified => ({ status, price: 0n });
  if (price <= 0n) return rejected('non_positive');
  if (timestamp > now + BigInt(FUTURE_TOLERANCE)) return rejected('future');
  if (now > timestamp && now - timestamp > maxAge) return rejected('stale');
  const normalised = normalize(price, sourceDecimals, outDecimals);
  if (normalised === null) return rejected('failed');
  if (normalised <= 0n) return rejected('non_positive');
  return { status: 'ok', price: normalised };
}

export interface RawReading {
  decimals: number;
  price: bigint | null;
  timestamp: bigint;
  state?: 'missing' | 'broken';
}

export interface Reading {
  status: Status;
  price: bigint;
  timestamp: bigint;
}

export function classifyRaw(
  raw: RawReading,
  outDecimals: number,
  now: bigint,
  maxAge: bigint,
): Reading {
  if (raw.state === 'broken') return { status: 'failed', price: 0n, timestamp: 0n };
  if (raw.state === 'missing' || raw.price === null) {
    return { status: 'missing', price: 0n, timestamp: 0n };
  }
  const { status, price } = classify(
    raw.price,
    raw.timestamp,
    raw.decimals,
    outDecimals,
    now,
    maxAge,
  );
  return { status, price, timestamp: raw.timestamp };
}
