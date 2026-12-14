import { STATUS_FROM_VARIANT, type Status } from '@price-quorum/types';
import { keyToScVal } from './oracle.js';
import type { ResolvedKey } from './registry.js';
import { simulateRead, type RpcContext } from './rpc.js';

export interface RouterSourceReading {
  oracle: string;
  status: Status;
  price: bigint;
  timestamp: bigint;
}

function variantName(value: unknown): string {
  return Array.isArray(value) ? String(value[0]) : String(value);
}

export function decodeSourceReadings(raw: unknown): RouterSourceReading[] {
  if (!Array.isArray(raw)) throw new Error('router returned an unexpected sources_status result');
  return raw.map((entry) => {
    const e = entry as { oracle: string; status: unknown; price: bigint; timestamp: bigint };
    const variant = variantName(e.status);
    if (!(variant in STATUS_FROM_VARIANT)) throw new Error(`unknown status variant ${variant}`);
    return {
      oracle: e.oracle,
      status: STATUS_FROM_VARIANT[variant as keyof typeof STATUS_FROM_VARIANT],
      price: e.price,
      timestamp: e.timestamp,
    };
  });
}

export async function readRouterStatus(
  ctx: RpcContext,
  router: string,
  key: ResolvedKey,
): Promise<RouterSourceReading[]> {
  return decodeSourceReadings(await simulateRead(ctx, router, 'sources_status', [keyToScVal(key)]));
}
