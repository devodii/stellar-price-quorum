import {
  Status,
  type RouterAssetConfig,
  type RouterSource,
  type SourceReading,
} from '@stellar-price-quorum/types';
import { z } from 'zod';
import type { Keypair } from '@stellar/stellar-sdk';
import { DecodeError } from './errors.js';
import type { ConcreteKey } from './key.js';
import { decodeWith, toPricePoint, zOnChainPrice } from './decode.js';
import { readMeta } from './oracle.js';
import type { ResolvedAsset } from './config.js';
import { fromVariant, keyToScVal, routerConfigToScVal } from './scval.js';
import { simulateRead, type RpcContext } from './rpc.js';
import { invoke } from './transaction.js';

const zOnChainReading = zOnChainPrice.extend({
  oracle: z.string(),
  status: z.union([z.string(), z.tuple([z.string()]).transform(([variant]) => variant)]),
});

function statusFromVariant(variant: string): Status {
  const name = fromVariant(variant);
  const status = Object.values(Status).find((candidate) => candidate === name);
  if (!status) throw new DecodeError(`unknown status variant ${variant}`);
  return status;
}

export function decodeSourceReadings(raw: unknown): SourceReading[] {
  return decodeWith(z.array(zOnChainReading), raw, 'sources_status').map(
    ({ oracle, status, ...point }) => ({
      oracle,
      status: statusFromVariant(status),
      ...toPricePoint(point),
    }),
  );
}

export async function readRouterStatus(
  ctx: RpcContext,
  router: string,
  key: ConcreteKey,
): Promise<SourceReading[]> {
  return decodeSourceReadings(await simulateRead(ctx, router, 'sources_status', [keyToScVal(key)]));
}

async function routerSources(ctx: RpcContext, asset: ResolvedAsset): Promise<RouterSource[]> {
  return Promise.all(
    asset.sources.map(async (source) => ({
      oracle: source.address,
      asset: source.key,
      decimals: (await readMeta(ctx, source.address)).decimals,
    })),
  );
}

export interface ConfiguredAsset {
  asset: string;
  txHash: string;
}

export async function configureRouter(
  ctx: RpcContext,
  signer: Keypair,
  routerId: string,
  assets: ResolvedAsset[],
): Promise<ConfiguredAsset[]> {
  const configured: ConfiguredAsset[] = [];
  for (const asset of assets) {
    const config: RouterAssetConfig = { ...asset.rules, sources: await routerSources(ctx, asset) };
    const result = await invoke(ctx, signer, routerId, 'set_asset', [
      keyToScVal(asset.routerKey),
      routerConfigToScVal(config),
    ]);
    configured.push({ asset: asset.symbol, txHash: result.hash });
  }
  return configured;
}
