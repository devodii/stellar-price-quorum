export function formatPrice(price: bigint, decimals: number, maxFractionDigits?: number): string {
  const negative = price < 0n;
  const abs = negative ? -price : price;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  let frac = decimals === 0 ? '' : (abs % scale).toString().padStart(decimals, '0');
  if (maxFractionDigits !== undefined && frac.length > maxFractionDigits) {
    frac = frac.slice(0, maxFractionDigits);
  }
  frac = frac.replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

export function formatAge(seconds: number | bigint): string {
  let s = Number(seconds);
  if (s < 0) return `-${formatAge(-s)}`;
  if (s < 60) return `${s}s`;
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}
