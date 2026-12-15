import { FUTURE_TOLERANCE, ReadState, Status } from '@stellar-price-quorum/types';
import { normalize } from './normalize.js';

export interface Read {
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

const rejected = (status: Status, timestamp = 0n): Reading => ({ status, price: 0n, timestamp });

export function classify(read: Read, outDecimals: number, now: bigint, maxAge: bigint): Reading {
  if (read.state === ReadState.BROKEN) return rejected(Status.FAILED);
  if (read.state === ReadState.MISSING || read.price === null) return rejected(Status.MISSING);
  const { price, timestamp } = read;
  if (price <= 0n) return rejected(Status.NON_POSITIVE, timestamp);
  if (timestamp > now + BigInt(FUTURE_TOLERANCE)) return rejected(Status.FUTURE, timestamp);
  if (now > timestamp && now - timestamp > maxAge) return rejected(Status.STALE, timestamp);
  const scaled = normalize(price, read.decimals, outDecimals);
  if (scaled === null) return rejected(Status.FAILED, timestamp);
  if (scaled <= 0n) return rejected(Status.NON_POSITIVE, timestamp);
  return { status: Status.OK, price: scaled, timestamp };
}
