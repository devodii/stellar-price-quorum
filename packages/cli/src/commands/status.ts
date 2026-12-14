import {
  formatAge,
  formatPrice,
  jsonReplacer,
  keyToScVal,
  latestLedgerTime,
  resolveConfig,
  simulateRead,
} from '@price-quorum/core';
import { CliError, EXIT_CHECK_FAILED, EXIT_OK } from '../errors.js';
import { loadContext, rpcFor, type GlobalOptions } from '../options.js';
import { table } from '../render.js';

interface RouterReading {
  oracle: string;
  status: string;
  price: bigint;
  timestamp: bigint;
}

function decodeReadings(value: unknown): RouterReading[] {
  if (!Array.isArray(value))
    throw new CliError('router returned an unexpected sources_status result');
  return value.map((entry) => {
    const e = entry as { oracle: string; status: unknown; price: bigint; timestamp: bigint };
    const status = Array.isArray(e.status) ? String(e.status[0]) : String(e.status);
    return { oracle: e.oracle, status, price: e.price, timestamp: e.timestamp };
  });
}

export async function runStatus(assets: string[], g: GlobalOptions): Promise<number> {
  const loaded = loadContext(g);
  if (!loaded.config) throw new CliError('quorum status needs a quorum.yaml');
  const resolved = resolveConfig({ ...loaded.config, network: loaded.network }, loaded.registry);
  if (!resolved.router)
    throw new CliError('quorum.yaml has no router address yet; run quorum deploy first');
  const ctx = rpcFor(loaded.network, g);
  const now = await latestLedgerTime(ctx);
  const wanted = assets.length > 0 ? assets : resolved.assets.map((a) => a.symbol);
  const output: Record<string, unknown>[] = [];
  let failed = false;

  for (const symbol of wanted) {
    const asset = resolved.assets.find((a) => a.symbol === symbol);
    if (!asset) throw new CliError(`asset ${symbol} is not in quorum.yaml`);
    const raw = await simulateRead(ctx, resolved.router, 'sources_status', [
      keyToScVal(asset.routerKey),
    ]);
    const readings = decodeReadings(raw);
    const healthy = readings.filter((r) => r.status === 'Ok').length;
    if (healthy < asset.minSources) failed = true;
    output.push({ asset: symbol, healthy, minSources: asset.minSources, readings });
    if (!g.json) {
      console.log(`${symbol} on ${loaded.network}  router ${resolved.router}`);
      const rows = [['oracle', 'status', 'price', 'age']];
      for (const r of readings) {
        rows.push([
          `${r.oracle.slice(0, 8)}...${r.oracle.slice(-6)}`,
          r.status,
          r.status === 'Ok' ? formatPrice(r.price, resolved.decimals, 8) : '-',
          r.timestamp === 0n ? '-' : formatAge(now - r.timestamp),
        ]);
      }
      for (const line of table(rows)) console.log(`  ${line}`);
      console.log(`  ${healthy} of ${readings.length} healthy, need ${asset.minSources}\n`);
    }
  }
  if (g.json) console.log(JSON.stringify(output, jsonReplacer, 2));
  return failed ? EXIT_CHECK_FAILED : EXIT_OK;
}
