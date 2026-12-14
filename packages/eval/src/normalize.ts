const I128_MAX = (1n << 127n) - 1n;
const I128_MIN = -(1n << 127n);

export const fitsI128 = (value: bigint): boolean => value >= I128_MIN && value <= I128_MAX;

export function normalize(price: bigint, from: number, to: number): bigint | null {
  if (from === to) return price;
  const factor = 10n ** BigInt(Math.abs(from - to));
  if (!fitsI128(factor)) return null;
  if (to < from) return price / factor;
  const scaled = price * factor;
  return fitsI128(scaled) ? scaled : null;
}
