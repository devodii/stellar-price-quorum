import type { AssetKey, Network, NetworkContracts } from '@stellar-price-quorum/types';

export type ConcreteKey = Exclude<AssetKey, { stellar: NetworkContracts }>;

export function otherKey(symbol: string): ConcreteKey {
  return { other: symbol };
}

export function resolveKey(key: AssetKey, network: Network): ConcreteKey | null {
  if ('other' in key) return key;
  if (typeof key.stellar === 'string') return { stellar: key.stellar };
  const address = key.stellar[network];
  return address === null ? null : { stellar: address };
}

export function keyLabel(key: ConcreteKey): string {
  return 'other' in key ? key.other : key.stellar;
}

export function sameKey(a: ConcreteKey, b: ConcreteKey): boolean {
  return 'other' in a === 'other' in b && keyLabel(a) === keyLabel(b);
}
