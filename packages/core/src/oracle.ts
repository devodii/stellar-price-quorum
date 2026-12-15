import { xdr } from '@stellar/stellar-sdk';
import type { PricePoint } from '@stellar-price-quorum/types';
import { toPricePoint } from './decode.js';
import { DecodeError, errorMessage } from './errors.js';
import type { ConcreteKey } from './key.js';
import { keyFromNative, keyToScVal } from './scval.js';
import { simulateRead, type RpcContext } from './rpc.js';

export interface OracleMeta {
  decimals: number;
  resolution: number;
  base: ConcreteKey;
}

export interface Sep40Reading {
  meta: OracleMeta | null;
  last: PricePoint | null;
  priceFailed: boolean;
  errors: string[];
}

function toOptionalPricePoint(value: unknown): PricePoint | null {
  return value === null || value === undefined ? null : toPricePoint(value);
}

export async function readMeta(ctx: RpcContext, contractId: string): Promise<OracleMeta> {
  const [decimals, resolution, base] = await Promise.all([
    simulateRead(ctx, contractId, 'decimals'),
    simulateRead(ctx, contractId, 'resolution'),
    simulateRead(ctx, contractId, 'base'),
  ]);
  if (typeof decimals !== 'number' || typeof resolution !== 'number') {
    throw new DecodeError('decimals or resolution did not return a number');
  }
  return { decimals, resolution, base: keyFromNative(base) };
}

export async function readLastPrice(
  ctx: RpcContext,
  contractId: string,
  key: ConcreteKey,
): Promise<PricePoint | null> {
  return toOptionalPricePoint(await simulateRead(ctx, contractId, 'lastprice', [keyToScVal(key)]));
}

export async function readSep40(
  ctx: RpcContext,
  contractId: string,
  key: ConcreteKey,
): Promise<Sep40Reading> {
  const [meta, last] = await Promise.allSettled([
    readMeta(ctx, contractId),
    readLastPrice(ctx, contractId, key),
  ]);
  const errors: string[] = [];
  if (meta.status === 'rejected') errors.push(`metadata: ${errorMessage(meta.reason)}`);
  if (last.status === 'rejected') errors.push(`lastprice: ${errorMessage(last.reason)}`);
  return {
    meta: meta.status === 'fulfilled' ? meta.value : null,
    last: last.status === 'fulfilled' ? last.value : null,
    priceFailed: last.status === 'rejected',
    errors,
  };
}

export async function readHistory(
  ctx: RpcContext,
  contractId: string,
  key: ConcreteKey,
  records: number,
): Promise<PricePoint[]> {
  if (records === 1) {
    const last = await readLastPrice(ctx, contractId, key);
    return last ? [last] : [];
  }
  const value = await simulateRead(ctx, contractId, 'prices', [
    keyToScVal(key),
    xdr.ScVal.scvU32(records),
  ]);
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new DecodeError('prices did not return a list');
  return value.slice(0, records).map(toPricePoint).reverse();
}
