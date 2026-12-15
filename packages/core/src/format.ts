import type { Int128String } from '@stellar-price-quorum/types';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

export function formatPrice(
  price: Int128String,
  decimals: number,
  maxFractionDigits?: number,
): string {
  const value = BigInt(price);
  const abs = value < 0n ? -value : value;
  const scale = 10n ** BigInt(decimals);
  let fraction = decimals === 0 ? '' : (abs % scale).toString().padStart(decimals, '0');
  if (maxFractionDigits !== undefined) fraction = fraction.slice(0, maxFractionDigits);
  fraction = fraction.replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${abs / scale}${fraction ? `.${fraction}` : ''}`;
}

export function formatAge(seconds: number): string {
  if (seconds < 0) return `-${formatAge(-seconds)}`;
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;
  const days = Math.floor(seconds / SECONDS_PER_DAY);
  const hours = Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds % SECONDS_PER_MINUTE}s`;
}
