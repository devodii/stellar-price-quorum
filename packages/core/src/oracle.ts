import { Address, xdr } from '@stellar/stellar-sdk';
import { keyLabel, type ResolvedKey } from './registry.js';
import { simulateRead, type RpcContext } from './rpc.js';

export function keyToScVal(key: ResolvedKey): xdr.ScVal {
  return key.kind === 'other'
    ? xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(key.symbol)])
    : xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(key.address).toScVal()]);
}

export function keyFromNative(value: unknown): ResolvedKey {
  if (Array.isArray(value) && value.length === 2) {
    const [tag, payload] = value as [unknown, unknown];
    if (tag === 'Other' && typeof payload === 'string') return { kind: 'other', symbol: payload };
    if (tag === 'Stellar' && typeof payload === 'string')
      return { kind: 'stellar', address: payload };
  }
  throw new Error(`unexpected asset encoding: ${JSON.stringify(value)}`);
}

export interface PriceRecord {
  price: bigint;
  timestamp: bigint;
}

function toRecord(value: unknown): PriceRecord {
  const v = value as { price?: unknown; timestamp?: unknown };
  if (typeof v?.price !== 'bigint' || typeof v?.timestamp !== 'bigint') {
    throw new Error(
      `unexpected PriceData encoding: ${JSON.stringify(value, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))}`,
    );
  }
  return { price: v.price, timestamp: v.timestamp };
}

export interface OracleMeta {
  decimals: number;
  resolution: number;
  base: ResolvedKey;
}

export interface Sep40Reading {
  contractId: string;
  key: ResolvedKey;
  price: bigint | null;
  timestamp: bigint | null;
  decimals: number | null;
  resolution: number | null;
  base: string | null;
  priceFailed: boolean;
  error?: string;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function readMeta(ctx: RpcContext, contractId: string): Promise<OracleMeta> {
  const [decimals, resolution, base] = await Promise.all([
    simulateRead(ctx, contractId, 'decimals'),
    simulateRead(ctx, contractId, 'resolution'),
    simulateRead(ctx, contractId, 'base'),
  ]);
  if (typeof decimals !== 'number' || typeof resolution !== 'number') {
    throw new Error('decimals or resolution did not return a number');
  }
  return { decimals, resolution, base: keyFromNative(base) };
}

export async function readSep40(
  ctx: RpcContext,
  contractId: string,
  key: ResolvedKey,
): Promise<Sep40Reading> {
  const out: Sep40Reading = {
    contractId,
    key,
    price: null,
    timestamp: null,
    decimals: null,
    resolution: null,
    base: null,
    priceFailed: false,
  };
  const errors: string[] = [];
  const [meta, last] = await Promise.allSettled([
    readMeta(ctx, contractId),
    simulateRead(ctx, contractId, 'lastprice', [keyToScVal(key)]),
  ]);
  if (meta.status === 'fulfilled') {
    out.decimals = meta.value.decimals;
    out.resolution = meta.value.resolution;
    out.base = keyLabel(meta.value.base);
  } else {
    errors.push(`metadata: ${message(meta.reason)}`);
  }
  if (last.status === 'fulfilled') {
    if (last.value !== null && last.value !== undefined) {
      try {
        const record = toRecord(last.value);
        out.price = record.price;
        out.timestamp = record.timestamp;
      } catch (e) {
        errors.push(message(e));
      }
    }
  } else {
    out.priceFailed = true;
    errors.push(`lastprice: ${message(last.reason)}`);
  }
  if (errors.length > 0) out.error = errors.join('; ');
  return out;
}

export async function readHistory(
  ctx: RpcContext,
  contractId: string,
  key: ResolvedKey,
  records: number,
): Promise<PriceRecord[]> {
  if (records === 1) {
    const last = await simulateRead(ctx, contractId, 'lastprice', [keyToScVal(key)]);
    return last === null || last === undefined ? [] : [toRecord(last)];
  }
  const value = await simulateRead(ctx, contractId, 'prices', [
    keyToScVal(key),
    xdr.ScVal.scvU32(records),
  ]);
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('prices did not return a list');
  return value.slice(0, records).map(toRecord).reverse();
}
