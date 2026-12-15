import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { type AssetKey, type RouterAssetConfig, type RouterSource } from '@stellar-price-quorum/types';
import { ConfigError, DecodeError } from './errors.js';
import type { ConcreteKey } from './key.js';

const ASSET_VARIANT = { other: 'Other', stellar: 'Stellar' } as const;

const symbol = (name: string) => xdr.ScVal.scvSymbol(name);

export const scvU32 = (n: number) => xdr.ScVal.scvU32(n);
export const scvU64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: 'u64' });
export const scvI128 = (n: bigint | string) => nativeToScVal(BigInt(n), { type: 'i128' });
export const scvAddress = (address: string) => new Address(address).toScVal();
export const scvBool = (value: boolean) => xdr.ScVal.scvBool(value);
export const scvVec = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);

export function toVariant(value: string): string {
  return value
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

export function fromVariant(name: string): string {
  return name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();
}

export function scvVariant(name: string, payload?: xdr.ScVal): xdr.ScVal {
  return scvVec(payload ? [symbol(name), payload] : [symbol(name)]);
}

export function scvStruct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const entries = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, val]) => new xdr.ScMapEntry({ key: symbol(name), val }));
  return xdr.ScVal.scvMap(entries);
}

export function keyToScVal(key: AssetKey): xdr.ScVal {
  if ('other' in key) return scvVariant(ASSET_VARIANT.other, symbol(key.other));
  if (typeof key.stellar !== 'string') {
    throw new ConfigError(
      'asset key still has per network addresses, resolve it for one network first',
    );
  }
  return scvVariant(ASSET_VARIANT.stellar, scvAddress(key.stellar));
}

export function keyFromNative(value: unknown): ConcreteKey {
  if (Array.isArray(value) && value.length === 2 && typeof value[1] === 'string') {
    if (value[0] === ASSET_VARIANT.other) return { other: value[1] };
    if (value[0] === ASSET_VARIANT.stellar) return { stellar: value[1] };
  }
  throw new DecodeError(`unexpected asset encoding: ${JSON.stringify(value)}`);
}

function routerSourceToScVal(source: RouterSource): xdr.ScVal {
  return scvStruct({
    oracle: scvAddress(source.oracle),
    asset: keyToScVal(source.asset),
    decimals: scvU32(source.decimals),
  });
}

export function routerConfigToScVal(config: RouterAssetConfig): xdr.ScVal {
  return scvStruct({
    sources: scvVec(config.sources.map(routerSourceToScVal)),
    min_sources: scvU32(config.min_sources),
    max_age: scvU64(config.max_age),
    max_deviation_bps: scvU32(config.max_deviation_bps),
    policy: scvVariant(toVariant(config.policy)),
  });
}

export function feedConstructorArgs(
  admin: string,
  base: AssetKey,
  decimals: number,
  resolution: number,
): xdr.ScVal[] {
  return [scvAddress(admin), keyToScVal(base), scvU32(decimals), scvU32(resolution)];
}

export function priceTuple(asset: AssetKey, price: bigint | string, timestamp: number): xdr.ScVal {
  return scvVec([keyToScVal(asset), scvI128(price), scvU64(timestamp)]);
}
