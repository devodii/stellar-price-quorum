export const I128_MAX = (1n << 127n) - 1n;
export const I128_MIN = -(1n << 127n);

export const fitsI128 = (v: bigint): boolean => v >= I128_MIN && v <= I128_MAX;

export function normalize(price: bigint, from: number, to: number): bigint | null {
  if (from === to) return price;
  const factor = 10n ** BigInt(Math.abs(from - to));
  if (!fitsI128(factor)) return null;
  if (to > from) {
    const scaled = price * factor;
    return fitsI128(scaled) ? scaled : null;
  }
  return price / factor;
}
