import { Keypair } from '@stellar/stellar-sdk';
import { FRIENDBOT_URL } from '@stellar-price-quorum/core';
import { Network } from '@stellar-price-quorum/types';
import { CliError, EXIT_ERROR, EXIT_OK } from '../../errors.js';
import { rpcFor, type GlobalOptions } from '../../options.js';
import { OBSERVED_ASSET, STALE_SECONDS } from './plan.js';
import { summaryLines, type Receipt } from './report.js';
import {
  deployConsumer,
  deployMocks,
  deployRouter,
  expectDiverged,
  expectHealthy,
  expectStale,
  fundAccount,
  loadSnapshot,
  makeStale,
  observe,
  reportDivergence,
  seedMocks,
  skewPrice,
  type DemoEnv,
  type Deployment,
} from './steps.js';
import { createStepRunner, DemoStepError } from './step.js';

async function walkThrough(env: DemoEnv): Promise<void> {
  const step = createStepRunner(env.ctx.url);
  await step('fund a throwaway account', (log) => fundAccount(env, log), FRIENDBOT_URL);
  const deployed = await step('deploy three mock oracles', (log) => deployMocks(env, log));
  const mocks = await step('seed the mocks from the snapshot', (log) =>
    seedMocks(env, deployed, loadSnapshot(), log),
  );
  const router = await step('deploy and configure the router', (log) =>
    deployRouter(env, mocks, log),
  );
  const consumer = await step('deploy the example consumer', (log) =>
    deployConsumer(env, router, log),
  );
  const deployment: Deployment = { mocks, router, consumer };
  const [first, second] = mocks;
  if (!first || !second) throw new CliError('the demo needs at least two mocks');

  await step(`read ${OBSERVED_ASSET} through the consumer`, async (log) =>
    expectHealthy(
      await observe(
        env,
        deployment,
        `read ${OBSERVED_ASSET} through the consumer with all three sources healthy`,
        log,
      ),
    ),
  );
  await step(`make ${first.plan.label} stale`, async (log) => {
    await makeStale(env, first);
    const headline = `${first.plan.label} ${OBSERVED_ASSET} timestamp set ${STALE_SECONDS / 3600} hours back, read again`;
    expectStale(await observe(env, deployment, headline, log));
  });
  await step(`skew ${second.plan.label}`, async (log) => {
    await skewPrice(env, second);
    expectDiverged(
      await observe(
        env,
        deployment,
        `${second.plan.label} ${OBSERVED_ASSET} raised, read again`,
        log,
      ),
    );
  });
  await step('report the divergence on chain', (log) => reportDivergence(env, router, log));
}

export async function runDemo(options: GlobalOptions): Promise<number> {
  if (options.network && options.network !== Network.TESTNET) {
    throw new CliError('the demo only runs on testnet');
  }
  const receipts: Receipt[] = [];
  const env: DemoEnv = {
    ctx: rpcFor(Network.TESTNET, options),
    signer: Keypair.random(),
    receipts,
  };
  try {
    await walkThrough(env);
  } catch (error) {
    if (!(error instanceof DemoStepError)) throw error;
    console.error(`✗ ${error.message} [${error.where}]`);
    return EXIT_ERROR;
  }
  console.log(['', 'summary', ...summaryLines(receipts)].join('\n'));
  return EXIT_OK;
}
