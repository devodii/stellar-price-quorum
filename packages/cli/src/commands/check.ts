import {
  check,
  defaultTarget,
  jsonReplacer,
  resolveConfig,
  targetFromAsset,
  type CheckResult,
  type CheckTarget,
} from '@price-quorum/core';
import { EXIT_CHECK_FAILED, EXIT_OK, CliError } from '../errors.js';
import { loadContext, rpcFor, type GlobalOptions } from '../options.js';
import { renderCheck } from '../render.js';

export async function runCheck(assets: string[], g: GlobalOptions): Promise<number> {
  const loaded = loadContext(g);
  const { registry, network, config } = loaded;
  const targets: CheckTarget[] = [];

  if (config) {
    const resolved = resolveConfig({ ...config, network }, registry);
    const wanted = assets.length > 0 ? assets : resolved.assets.map((a) => a.symbol);
    for (const symbol of wanted) {
      const configured = resolved.assets.find((a) => a.symbol === symbol);
      targets.push(
        configured
          ? targetFromAsset(configured, network, resolved.decimals)
          : defaultTarget(registry, symbol, network, { outDecimals: resolved.decimals }),
      );
    }
  } else {
    if (assets.length === 0) {
      throw new CliError('name at least one asset, for example: quorum check XLM');
    }
    for (const symbol of assets) targets.push(defaultTarget(registry, symbol, network));
  }

  const ctx = rpcFor(network, g);
  const results: CheckResult[] = [];
  for (const target of targets) results.push(await check(target, ctx));

  if (g.json) {
    console.log(JSON.stringify(results, jsonReplacer, 2));
  } else {
    console.log(results.map(renderCheck).join('\n\n'));
  }
  return results.every((r) => r.ok) ? EXIT_OK : EXIT_CHECK_FAILED;
}
