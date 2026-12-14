import { formatAge, formatPrice, INFORMATIONAL_FLAGS, type CheckResult } from '@price-quorum/core';
import { FailReason, Status } from '@price-quorum/types';

const DISPLAY_DIGITS = 8;

export function table(rows: string[][]): string[] {
  if (rows.length === 0) return [];
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  return rows.map((r) =>
    r
      .map((cell, c) => cell.padEnd(widths[c]!))
      .join('  ')
      .trimEnd(),
  );
}

export function renderCheck(result: CheckResult): string {
  const lines: string[] = [];
  lines.push(
    `${result.asset} on ${result.network}  (${result.policy}, min ${result.minSources} source${result.minSources === 1 ? '' : 's'}, max age ${formatAge(result.maxAge)}, max deviation ${result.maxDeviationBps} bps)`,
  );
  const rows: string[][] = [['oracle', 'price', 'age', 'status']];
  for (const r of result.readings) {
    rows.push([
      r.label.length > 20 ? `${r.label.slice(0, 8)}...${r.label.slice(-6)}` : r.label,
      r.rawPrice === null || r.decimals === null
        ? '-'
        : formatPrice(r.rawPrice, r.decimals, DISPLAY_DIGITS),
      r.age === null ? '-' : formatAge(r.age),
      r.error && r.status === Status.FAILED ? `failed (${r.error.slice(0, 60)})` : r.status,
    ]);
  }
  for (const line of table(rows)) lines.push(`  ${line}`);
  const spread = result.spreadBps === null ? 'n/a' : `${result.spreadBps} bps`;
  if (result.consensus) {
    const price = formatPrice(result.consensus.price, result.outDecimals, DISPLAY_DIGITS);
    const age = formatAge(result.now - result.consensus.timestamp);
    lines.push(`  consensus ${price} (oldest healthy age ${age}), spread ${spread}`);
  } else {
    lines.push(`  no consensus: ${describeReason(result)}, spread ${spread}`);
  }
  const blocking = result.flags.filter((f) => !INFORMATIONAL_FLAGS.has(f));
  const info = result.flags.filter((f) => INFORMATIONAL_FLAGS.has(f));
  if (blocking.length > 0) lines.push(`  flags: ${blocking.join(', ')}`);
  if (info.length > 0) lines.push(`  notes: ${info.join(', ')}`);
  return lines.join('\n');
}

function describeReason(result: CheckResult): string {
  switch (result.reason) {
    case FailReason.INSUFFICIENT:
      return `${result.healthy} healthy source${result.healthy === 1 ? '' : 's'}, need ${result.minSources}`;
    case FailReason.DIVERGED:
      return `healthy sources differ by more than ${result.maxDeviationBps} bps`;
    case FailReason.OVERFLOW:
      return 'price spread overflows 128 bit arithmetic';
    default:
      return 'unknown';
  }
}
