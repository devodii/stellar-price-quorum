import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  ConfigError,
  capture,
  check,
  defaultTarget,
  getServer,
  keyLabel,
  loadRegistry,
  oraclesFor,
  oracleBase,
  registryKey,
  resolveConfig,
  setMockPrice,
  signerFromEnv,
} from '@price-quorum/core';
import {
  DEFAULT_BASE_SYMBOL,
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  DEFAULT_RESOLUTION,
  Network,
  Scenario,
  zGetPriceInput,
  zListFeedsInput,
  zMockSetInput,
  zRouterConfigInput,
  zSnapshotInput,
  zTestTemplateInput,
  type QuorumConfig,
  type RouterConfigInput,
} from '@price-quorum/types';
import { createMcpHandler } from 'mcp-handler';
import { stringify } from 'yaml';

const DEFAULT_SNAPSHOT_PATH = 'fixtures/snapshot.json';
const DEFAULT_ORACLE_ARG = 'oracle';

const reply = (summary: string, data: Record<string, unknown>) => ({
  content: [{ type: 'text' as const, text: summary }],
  structuredContent: data,
});

const scenarioStatements = {
  [Scenario.STALE]: (o: string) => `${o}.stale_by(&sym(&env, "XLM"), 7200);`,
  [Scenario.MISSING]: (o: string) => `${o}.drop_asset(&sym(&env, "XLM"));`,
  [Scenario.ZERO]: (o: string) => `${o}.set_zero(&sym(&env, "XLM"));`,
  [Scenario.DIVERGED]: (o: string) => `${o}.skew_bps(&sym(&env, "XLM"), 500);`,
  [Scenario.BROKEN]: (o: string) => `${o}.set_broken(true);`,
} as const satisfies Record<Scenario, (oracle: string) => string>;

export function renderTestTemplate(scenarios: Scenario[], arg: string): string {
  const setup = `use quorum_testkit::{sym, MockOracle};
use soroban_sdk::{testutils::Ledger as _, Env};

fn setup() -> (Env, MockOracle) {
    let env = Env::default();
    env.ledger().set_timestamp(10_000);
    let ${arg} = MockOracle::reflector(&env);
    ${arg}.set_price(&sym(&env, "XLM"), "0.12");
    (env, ${arg})
}`;
  const tests = [...new Set(scenarios)].map(
    (scenario) => `#[test]
fn handles_${scenario}_oracle() {
    let (env, ${arg}) = setup();
    ${scenarioStatements[scenario](arg)}
    todo!("call your contract with {} and assert it handles this failure", ${arg}.address());
}`,
  );
  return [setup, ...tests].join('\n\n');
}

export function buildQuorumConfig(input: RouterConfigInput): QuorumConfig {
  const registry = loadRegistry();
  const assets = Object.fromEntries(
    input.assets.map((asset) => {
      const sources = oraclesFor(registry, asset, input.network).map(({ oracleId }) => ({
        oracle: oracleId,
      }));
      if (sources.length === 0) {
        throw new ConfigError(`no verified oracle serves ${asset} on ${input.network}`);
      }
      return [
        asset,
        {
          key: { other: asset },
          policy: DEFAULT_POLICY,
          min_sources: Math.min(input.min_sources ?? DEFAULT_MIN_SOURCES, sources.length),
          max_age: input.max_age ?? DEFAULT_MAX_AGE,
          max_deviation_bps: input.max_deviation_bps ?? DEFAULT_MAX_DEVIATION_BPS,
          sources,
        },
      ];
    }),
  );
  const config: QuorumConfig = {
    version: 1,
    network: input.network,
    base: DEFAULT_BASE_SYMBOL,
    decimals: DEFAULT_DECIMALS,
    resolution: DEFAULT_RESOLUTION,
    router: null,
    assets,
  };
  resolveConfig(config, registry);
  return config;
}

export const handler = createMcpHandler((server) => {
  server.registerTool(
    'list_feeds',
    {
      description:
        'List verified SEP-40 oracles with address, decimals, base, resolution and the key for an asset',
      inputSchema: zListFeedsInput,
    },
    ({ asset, network }) => {
      const registry = loadRegistry();
      const feeds = Object.entries(registry.oracles).flatMap(([id, oracle]) => {
        const address = oracle.contracts[network];
        const base = oracleBase(oracle, network);
        const key = asset === undefined ? null : registryKey(registry, asset, id, network);
        if (!oracle.verified || !address || !base || (asset !== undefined && !key)) return [];
        return [
          {
            id,
            name: oracle.name,
            address,
            decimals: oracle.decimals,
            resolution: oracle.resolution,
            base: keyLabel(base),
            key,
          },
        ];
      });
      return reply(`${feeds.length} verified oracle(s) on ${network}`, { feeds });
    },
  );

  server.registerTool(
    'get_price',
    {
      description:
        'Read an asset from every verified oracle and report each price, age, status, spread and consensus',
      inputSchema: zGetPriceInput,
    },
    async ({ asset, network }) => {
      const result = await check(defaultTarget(loadRegistry(), asset, network), getServer(network));
      const summary = result.consensus
        ? `${asset} consensus ${result.consensus.price} with ${result.outDecimals} decimals`
        : `${asset} has no consensus: ${result.outcome}`;
      return reply(summary, { ...result });
    },
  );

  server.registerTool(
    'snapshot',
    {
      description: 'Capture real oracle prices into a fixture file the quorum-testkit can load',
      inputSchema: zSnapshotInput,
    },
    async ({ assets, network, out_path = DEFAULT_SNAPSHOT_PATH }) => {
      const captured = await capture(getServer(network), loadRegistry(), assets);
      const path = resolve(out_path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${JSON.stringify(captured, null, 2)}\n`);
      const oracles = Object.keys(captured.oracles);
      return reply(`wrote ${path} with ${oracles.join(', ')}`, { path, oracles });
    },
  );

  server.registerTool(
    'test_template',
    {
      description: 'Generate Rust test code using quorum-testkit for oracle failure scenarios',
      inputSchema: zTestTemplateInput,
    },
    ({ scenarios, oracle_arg_name = DEFAULT_ORACLE_ARG }) =>
      reply(`rust tests for ${scenarios.join(', ')}`, {
        code: renderTestTemplate(scenarios, oracle_arg_name),
      }),
  );

  server.registerTool(
    'router_config',
    {
      description: 'Generate a quorum.yaml that routes assets across the verified oracles that serve them',
      inputSchema: zRouterConfigInput,
    },
    (input) =>
      reply(`quorum.yaml for ${input.assets.join(', ')} on ${input.network}`, {
        yaml: stringify(buildQuorumConfig(input)),
      }),
  );

  server.registerTool(
    'mock_set',
    {
      description: 'Set a price on a testnet mock oracle. Testnet only, needs QUORUM_SECRET_KEY',
      inputSchema: zMockSetInput,
    },
    async ({ mock_address, asset, price, age_seconds }) => {
      const { txHash } = await setMockPrice(getServer(Network.TESTNET), signerFromEnv(), {
        mock: mock_address,
        asset,
        price,
        ...(age_seconds === undefined ? {} : { ageSeconds: age_seconds }),
      });
      return reply(`set ${asset} to ${price} on ${mock_address}, tx ${txHash}`, { tx_hash: txHash });
    },
  );
});
