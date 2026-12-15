import type { PricePoint } from '@stellar-price-quorum/types';
import { z } from 'zod';
import { DecodeError } from './errors.js';

export const zOnChainPrice = z.object({ price: z.bigint(), timestamp: z.bigint() });

export function decodeWith<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new DecodeError(`unexpected ${what} encoding: ${result.error.message}`);
  return result.data;
}

export function toPricePoint(value: unknown): PricePoint {
  const { price, timestamp } = decodeWith(zOnChainPrice, value, 'PriceData');
  return { price: price.toString(), timestamp: Number(timestamp) };
}
