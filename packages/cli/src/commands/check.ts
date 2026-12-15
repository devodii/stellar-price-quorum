import {
  check,
  defaultTarget,
  targetFromAsset,
  type CheckTarget,
  type ResolvedConfig,
} from '@stellar-price-quorum/core';
import { CliError, EXIT_CHECK_FAILED, EXIT_OK } from '../errors.js';
import { loadContext, resolveLoaded, rpcFor, type GlobalOptions, type Loaded } from '../options.js';
import { renderCheck } from '../render.js';

function configuredTargets(
  loaded: Loaded,
  resolved: ResolvedConfig,
  assets: string[],
): CheckTarget[] {
  const wanted = assets.length > 0 ? assets : resolved.assets.map((asset) => asset.symbol);
  return wanted.map((symbol) => {
    const configured = resolved.assets.find((asset) => asset.symbol === symbol);
    return configured
      ? targetFromAsset(configured, loaded.network, resolved.decimals)
      : defaultTarget(loaded.registry, symbol, loaded.network, resolved.decimals);
  });
}

export function buildTargets(loaded: Loaded, assets: string[]): CheckTarget[] {
  const resolved = resolveLoaded(loaded);
  if (resolved) return configuredTargets(loaded, resolved, assets);
  if (assets.length === 0)
    throw new CliError('name at least one asset, for example: quorum check XLM');
  return assets.map((symbol) => defaultTarget(loaded.registry, symbol, loaded.network));
}

export async function runCheck(assets: string[], options: GlobalOptions): Promise<number> {
  const loaded = loadContext(options);
  const ctx = rpcFor(loaded.network, options);
  const results = await Promise.all(
    buildTargets(loaded, assets).map((target) => check(target, ctx)),
  );
  console.log(
    options.json ? JSON.stringify(results, null, 2) : results.map(renderCheck).join('\n\n'),
  );
  return results.every((result) => result.consensus !== null) ? EXIT_OK : EXIT_CHECK_FAILED;
}
