import {
  formatAge,
  formatPrice,
  INFORMATIONAL_FLAGS,
  type CheckReading,
  type CheckResult,
} from '@stellar-price-quorum/core';
import { Outcome, Status, type SourceReading } from '@stellar-price-quorum/types';

const DISPLAY_DIGITS = 8;
const LONG_ID = 20;
const ERROR_PREVIEW = 60;
const NONE = '-';

export function table(rows: string[][]): string[] {
  const [header] = rows;
  if (!header) return [];
  const widths = header.map((_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? '').length)),
  );
  return rows.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join('  ')
      .trimEnd(),
  );
}

export function shortId(id: string): string {
  return id.length > LONG_ID ? `${id.slice(0, 8)}...${id.slice(-6)}` : id;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function readingStatus(reading: CheckReading): string {
  const [error] = reading.errors;
  return reading.status === Status.FAILED && error
    ? `failed (${error.slice(0, ERROR_PREVIEW)})`
    : reading.status;
}

function readingRow(reading: CheckReading): string[] {
  const price =
    reading.rawPrice === null || reading.decimals === null
      ? NONE
      : formatPrice(reading.rawPrice, reading.decimals, DISPLAY_DIGITS);
  return [
    shortId(reading.source.label),
    price,
    reading.age === null ? NONE : formatAge(reading.age),
    readingStatus(reading),
  ];
}

function describeFailure(result: CheckResult): string {
  if (result.outcome === Outcome.INSUFFICIENT) {
    return `${plural(result.healthy, 'healthy source')}, need ${result.rules.min_sources}`;
  }
  if (result.spread_bps === null) return 'price spread overflows 128 bit arithmetic';
  return `healthy sources differ by more than ${result.rules.max_deviation_bps} bps`;
}

function verdict(result: CheckResult): string {
  const spread = result.spread_bps === null ? 'n/a' : `${result.spread_bps} bps`;
  if (!result.consensus) return `no consensus: ${describeFailure(result)}, spread ${spread}`;
  const price = formatPrice(result.consensus.price, result.outDecimals, DISPLAY_DIGITS);
  const age = formatAge(result.now - result.consensus.timestamp);
  return `consensus ${price} (oldest healthy age ${age}), spread ${spread}`;
}

export function renderCheck(result: CheckResult): string {
  const { policy, min_sources, max_age, max_deviation_bps } = result.rules;
  const lines = [
    `${result.asset} on ${result.network}  (${policy}, min ${plural(min_sources, 'source')}, max age ${formatAge(max_age)}, max deviation ${max_deviation_bps} bps)`,
    ...table([['oracle', 'price', 'age', 'status'], ...result.readings.map(readingRow)]).map(
      (line) => `  ${line}`,
    ),
    `  ${verdict(result)}`,
  ];
  const blocking = result.flags.filter((flag) => !INFORMATIONAL_FLAGS.has(flag));
  const notes = result.flags.filter((flag) => INFORMATIONAL_FLAGS.has(flag));
  if (blocking.length > 0) lines.push(`  flags: ${blocking.join(', ')}`);
  if (notes.length > 0) lines.push(`  notes: ${notes.join(', ')}`);
  return lines.join('\n');
}

export function statusRows(
  readings: SourceReading[],
  labels: string[],
  decimals: number,
  now: number,
): string[][] {
  return [
    ['source', 'status', 'price', 'age'],
    ...readings.map((reading, i) => [
      labels[i] ?? shortId(reading.oracle),
      reading.status,
      reading.status === Status.OK ? formatPrice(reading.price, decimals, DISPLAY_DIGITS) : NONE,
      reading.timestamp === 0 ? NONE : formatAge(now - reading.timestamp),
    ]),
  ];
}
