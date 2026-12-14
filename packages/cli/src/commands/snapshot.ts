import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { capture, formatAge, formatPrice, jsonReplacer } from '@price-quorum/core';
import { CliError, EXIT_OK } from '../errors.js';
import { loadContext, rpcFor, type GlobalOptions } from '../options.js';

export interface SnapshotOptions {
  out: string;
  records: string;
}

export async function runSnapshot(
  assets: string[],
  options: SnapshotOptions,
  g: GlobalOptions,
): Promise<number> {
  if (assets.length === 0)
    throw new CliError('name at least one asset, for example: quorum snapshot XLM USDC');
  const records = Number(options.records);
  const { registry, network } = loadContext(g);
  const ctx = rpcFor(network, g);
  const snapshot = await capture(ctx, registry, assets, undefined, { records });
  const path = resolve(options.out);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(snapshot, jsonReplacer, 2)}\n`);
  if (g.json) {
    console.log(JSON.stringify({ path, snapshot }, jsonReplacer, 2));
    return EXIT_OK;
  }
  console.log(`wrote ${path}`);
  for (const [id, oracle] of Object.entries(snapshot.oracles)) {
    for (const [symbol, history] of Object.entries(oracle.prices)) {
      const last = history[history.length - 1]!;
      const age = formatAge(snapshot.captured_at - last.timestamp);
      console.log(
        `  ${id} ${symbol} ${formatPrice(BigInt(last.price), oracle.decimals, 8)} (${history.length} record${history.length === 1 ? '' : 's'}, newest ${age} old)`,
      );
    }
  }
  return EXIT_OK;
}
