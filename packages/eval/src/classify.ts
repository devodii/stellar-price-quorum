import { FUTURE_TOLERANCE, ReadState, Status } from '@price-quorum/types';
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
  if (price <= 0n) return rejected(Status.NON_POSITIVE);
  if (timestamp > now + BigInt(FUTURE_TOLERANCE)) return rejected(Status.FUTURE);
  if (now > timestamp && now - timestamp > maxAge) return rejected(Status.STALE);
  const normalised = normalize(price, sourceDecimals, outDecimals);
  if (normalised === null) return rejected(Status.FAILED);
  if (normalised <= 0n) return rejected(Status.NON_POSITIVE);
  return { status: Status.OK, price: normalised };
}

export interface RawReading {
  decimals: number;
  price: bigint | null;
  timestamp: bigint;
  state?: ReadState;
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
  if (raw.state === ReadState.BROKEN) return { status: Status.FAILED, price: 0n, timestamp: 0n };
  if (raw.state === ReadState.MISSING || raw.price === null) {
    return { status: Status.MISSING, price: 0n, timestamp: 0n };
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
