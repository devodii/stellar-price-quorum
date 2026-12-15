import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { capture, formatAge, formatPrice } from '@stellar-price-quorum/core';
import type { Snapshot } from '@stellar-price-quorum/types';
import { CliError, EXIT_OK } from '../errors.js';
import { loadContext, rpcFor, type GlobalOptions } from '../options.js';

const DISPLAY_DIGITS = 8;

export interface SnapshotOptions {
  out: string;
  records: string;
}

export function describeSnapshot(snapshot: Snapshot): string[] {
  return Object.entries(snapshot.oracles).flatMap(([id, oracle]) =>
    Object.entries(oracle.prices).flatMap(([symbol, history]) => {
      const newest = history.at(-1);
      if (!newest) return [];
      const age = formatAge(snapshot.captured_at - newest.timestamp);
      const count = `${history.length} record${history.length === 1 ? '' : 's'}`;
      return [
        `  ${id} ${symbol} ${formatPrice(newest.price, oracle.decimals, DISPLAY_DIGITS)} (${count}, newest ${age} old)`,
      ];
    }),
  );
}

export async function runSnapshot(
  assets: string[],
  options: SnapshotOptions,
  global: GlobalOptions,
): Promise<number> {
  if (assets.length === 0)
    throw new CliError('name at least one asset, for example: quorum snapshot XLM USDC');
  const { registry, network } = loadContext(global);
  const snapshot = await capture(
    rpcFor(network, global),
    registry,
    assets,
    Number(options.records),
  );
  const path = resolve(options.out);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(snapshot, null, 2)}\n`);
  if (global.json) {
    console.log(JSON.stringify({ path, snapshot }, null, 2));
  } else {
    console.log([`wrote ${path}`, ...describeSnapshot(snapshot)].join('\n'));
  }
  return EXIT_OK;
}
