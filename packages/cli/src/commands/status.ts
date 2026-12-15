import { latestLedgerTime, readRouterStatus, type ResolvedAsset } from '@stellar-price-quorum/core';
import { Status, type Network, type SourceReading } from '@stellar-price-quorum/types';
import { CliError, EXIT_CHECK_FAILED, EXIT_OK } from '../errors.js';
import { loadContext, requireResolved, rpcFor, type GlobalOptions } from '../options.js';
import { shortId, statusRows, table } from '../render.js';

export interface AssetStatus {
  asset: string;
  healthy: number;
  minSources: number;
  readings: SourceReading[];
}

export function summarizeStatus(asset: ResolvedAsset, readings: SourceReading[]): AssetStatus {
  return {
    asset: asset.symbol,
    healthy: readings.filter((reading) => reading.status === Status.OK).length,
    minSources: asset.rules.min_sources,
    readings,
  };
}

export function renderStatus(
  summary: AssetStatus,
  network: Network,
  router: string,
  decimals: number,
  now: number,
): string {
  const labels = summary.readings.map((reading) => shortId(reading.oracle));
  const rows = statusRows(summary.readings, labels, decimals, now);
  return [
    `${summary.asset} on ${network}  router ${router}`,
    ...table(rows).map((line) => `  ${line}`),
    `  ${summary.healthy} of ${summary.readings.length} healthy, need ${summary.minSources}`,
  ].join('\n');
}

export async function runStatus(assets: string[], options: GlobalOptions): Promise<number> {
  const loaded = loadContext(options);
  const resolved = requireResolved(loaded, 'status');
  const { router } = resolved;
  if (!router) throw new CliError('quorum.yaml has no router address yet; run quorum deploy first');
  const ctx = rpcFor(loaded.network, options);
  const now = await latestLedgerTime(ctx);
  const wanted = assets.length > 0 ? assets : resolved.assets.map((asset) => asset.symbol);
  const summaries: AssetStatus[] = [];
  for (const symbol of wanted) {
    const asset = resolved.assets.find((candidate) => candidate.symbol === symbol);
    if (!asset) throw new CliError(`asset ${symbol} is not in quorum.yaml`);
    summaries.push(summarizeStatus(asset, await readRouterStatus(ctx, router, asset.routerKey)));
  }
  const output = options.json
    ? JSON.stringify(summaries, null, 2)
    : summaries
        .map((s) => renderStatus(s, loaded.network, router, resolved.decimals, now))
        .join('\n\n');
  console.log(output);
  return summaries.every((s) => s.healthy >= s.minSources) ? EXIT_OK : EXIT_CHECK_FAILED;
}
