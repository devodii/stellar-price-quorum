import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Keypair } from '@stellar/stellar-sdk';
import {
  configureRouter,
  createContract,
  errorMessage,
  feedConstructorArgs,
  fundWithFriendbot,
  invoke,
  keyToScVal,
  latestLedgerTime,
  otherKey,
  parseSnapshot,
  priceTuple,
  readLastPrice,
  readRouterStatus,
  scvAddress,
  scvI128,
  scvU64,
  scvVec,
  uploadWasm,
  type ResolvedAsset,
  type RpcContext,
} from '@stellar-price-quorum/core';
import {
  DEFAULT_BASE_SYMBOL,
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_POLICY,
  DEFAULT_RESOLUTION,
  Status,
  type Snapshot,
} from '@stellar-price-quorum/types';
import { loadWasm, WASM_FILES } from '../../artifacts.js';
import { findDivergedEvent, readConsumerValue } from './chain.js';
import {
  ASSETS,
  CONSUMER_AMOUNT,
  MOCKS,
  OBSERVED_ASSET,
  priceOf,
  SKEW_PERCENT,
  STALE_SECONDS,
  seedPrices,
  skewedPrice,
  snapshotOrigin,
  type MockPlan,
  type PriceBook,
} from './plan.js';
import { observationLines, priceBookLine, type Observation, type Receipt } from './report.js';
import type { StepLog } from './step.js';

const SNAPSHOT_PATH = fileURLToPath(
  new URL('../../../../../fixtures/snapshot.json', import.meta.url),
);

const BASE = otherKey(DEFAULT_BASE_SYMBOL);
const OBSERVED_KEY = otherKey(OBSERVED_ASSET);

export interface DemoEnv {
  ctx: RpcContext;
  signer: Keypair;
  receipts: Receipt[];
}

export interface DeployedMock {
  plan: MockPlan;
  id: string;
  prices: PriceBook;
}

export interface Deployment {
  mocks: DeployedMock[];
  router: string;
  consumer: string;
}

const admin = (env: DemoEnv) => env.signer.publicKey();

function record(env: DemoEnv, what: string, kind: Receipt['kind'], id: string): void {
  env.receipts.push({ what, kind, id });
}

export function loadSnapshot(): Snapshot {
  return parseSnapshot(readFileSync(SNAPSHOT_PATH, 'utf8'));
}

export async function fundAccount(env: DemoEnv, log: StepLog): Promise<void> {
  await fundWithFriendbot(admin(env));
  log.headline(`funded throwaway account ${admin(env)} with friendbot (key stays in memory)`);
}

export async function deployMocks(env: DemoEnv, log: StepLog): Promise<DeployedMock[]> {
  const upload = await uploadWasm(env.ctx, env.signer, loadWasm(WASM_FILES.mockOracle));
  record(env, 'mock oracle wasm upload', 'tx', upload.txHash);
  const mocks: DeployedMock[] = [];
  for (const plan of MOCKS) {
    const args = feedConstructorArgs(admin(env), BASE, plan.decimals, DEFAULT_RESOLUTION);
    const created = await createContract(env.ctx, env.signer, upload.hash, args);
    record(
      env,
      `${plan.label} contract (${plan.decimals} decimals)`,
      'contract',
      created.contractId,
    );
    record(env, `${plan.label} creation`, 'tx', created.txHash);
    mocks.push({ plan, id: created.contractId, prices: {} });
  }
  log.headline(
    `deployed ${mocks.map((m) => `${m.plan.label} (${m.plan.decimals} decimals) ${m.id}`).join(', ')}`,
  );
  return mocks;
}

export async function seedMocks(
  env: DemoEnv,
  mocks: DeployedMock[],
  snapshot: Snapshot,
  log: StepLog,
): Promise<DeployedMock[]> {
  const now = await latestLedgerTime(env.ctx);
  const seeded: DeployedMock[] = [];
  for (const mock of mocks) {
    const prices = seedPrices(snapshot, mock.plan);
    const updates = ASSETS.map((symbol) =>
      priceTuple(otherKey(symbol), priceOf(prices, symbol), now),
    );
    const result = await invoke(env.ctx, env.signer, mock.id, 'set_prices', [scvVec(updates)]);
    record(env, `${mock.plan.label} seeded`, 'tx', result.hash);
    seeded.push({ ...mock, prices });
  }
  log.headline(`seeded ${ASSETS.join(' and ')} on all three mocks, ${snapshotOrigin(snapshot)}`);
  for (const mock of seeded)
    log.detail(priceBookLine(mock.plan.label, mock.plan.decimals, mock.prices));
  return seeded;
}

function routerAssets(mocks: DeployedMock[]): ResolvedAsset[] {
  return ASSETS.map((symbol) => ({
    symbol,
    routerKey: otherKey(symbol),
    rules: {
      policy: DEFAULT_POLICY,
      min_sources: DEFAULT_MIN_SOURCES,
      max_age: DEFAULT_MAX_AGE,
      max_deviation_bps: DEFAULT_MAX_DEVIATION_BPS,
    },
    sources: mocks.map((mock) => ({
      label: mock.plan.label,
      oracleId: null,
      address: mock.id,
      key: otherKey(symbol),
    })),
  }));
}

export async function deployRouter(
  env: DemoEnv,
  mocks: DeployedMock[],
  log: StepLog,
): Promise<string> {
  const upload = await uploadWasm(env.ctx, env.signer, loadWasm(WASM_FILES.router));
  record(env, 'router wasm upload', 'tx', upload.txHash);
  const args = feedConstructorArgs(admin(env), BASE, DEFAULT_DECIMALS, DEFAULT_RESOLUTION);
  const created = await createContract(env.ctx, env.signer, upload.hash, args);
  record(env, 'router contract', 'contract', created.contractId);
  record(env, 'router creation', 'tx', created.txHash);
  const configured = await configureRouter(
    env.ctx,
    env.signer,
    created.contractId,
    routerAssets(mocks),
  );
  for (const { asset, txHash } of configured)
    record(env, `router set_asset ${asset}`, 'tx', txHash);
  log.headline(
    `deployed router ${created.contractId}, ${ASSETS.join(' and ')} on three sources, ${DEFAULT_POLICY}, min ${DEFAULT_MIN_SOURCES}, max age ${DEFAULT_MAX_AGE}s, max deviation ${DEFAULT_MAX_DEVIATION_BPS} bps`,
  );
  return created.contractId;
}

export async function deployConsumer(env: DemoEnv, router: string, log: StepLog): Promise<string> {
  const upload = await uploadWasm(env.ctx, env.signer, loadWasm(WASM_FILES.exampleConsumer));
  record(env, 'consumer wasm upload', 'tx', upload.txHash);
  const args = [scvAddress(admin(env)), scvAddress(router)];
  const created = await createContract(env.ctx, env.signer, upload.hash, args);
  record(env, 'consumer contract', 'contract', created.contractId);
  record(env, 'consumer creation', 'tx', created.txHash);
  log.headline(`deployed example consumer ${created.contractId} pointing at the router`);
  return created.contractId;
}

export async function observe(
  env: DemoEnv,
  deployment: Deployment,
  headline: string,
  log: StepLog,
): Promise<Observation> {
  const { ctx } = env;
  const observation: Observation = {
    readings: await readRouterStatus(ctx, deployment.router, OBSERVED_KEY),
    last: await readLastPrice(ctx, deployment.router, OBSERVED_KEY),
    value: await readConsumerValue(ctx, deployment.consumer, OBSERVED_KEY, CONSUMER_AMOUNT),
  };
  const labels = deployment.mocks.map((mock) => mock.plan.label);
  log.headline(headline);
  for (const line of observationLines(
    observation,
    labels,
    DEFAULT_DECIMALS,
    await latestLedgerTime(ctx),
  )) {
    log.detail(line);
  }
  return observation;
}

export async function makeStale(env: DemoEnv, mock: DeployedMock): Promise<void> {
  const now = await latestLedgerTime(env.ctx);
  const args = [keyToScVal(OBSERVED_KEY), scvU64(now - STALE_SECONDS)];
  const result = await invoke(env.ctx, env.signer, mock.id, 'set_latest_timestamp', args);
  record(env, `${mock.plan.label} set two hours stale`, 'tx', result.hash);
}

export async function skewPrice(env: DemoEnv, mock: DeployedMock): Promise<void> {
  const now = await latestLedgerTime(env.ctx);
  const price = skewedPrice(priceOf(mock.prices, OBSERVED_ASSET), SKEW_PERCENT);
  const args = [keyToScVal(OBSERVED_KEY), scvI128(price), scvU64(now)];
  const result = await invoke(env.ctx, env.signer, mock.id, 'set_price', args);
  record(env, `${mock.plan.label} skewed +${SKEW_PERCENT}%`, 'tx', result.hash);
}

export async function reportDivergence(env: DemoEnv, router: string, log: StepLog): Promise<void> {
  const result = await invoke(env.ctx, env.signer, router, 'report', [keyToScVal(OBSERVED_KEY)]);
  record(env, 'router report (diverged)', 'tx', result.hash);
  const outcome = await divergedEventOutcome(env.ctx, router, result.ledger);
  log.headline(`called report on the router, tx ${result.hash}, ${outcome}`);
}

async function divergedEventOutcome(
  ctx: RpcContext,
  router: string,
  ledger: number,
): Promise<string> {
  try {
    return (await findDivergedEvent(ctx, router, ledger))
      ? 'diverged event found on chain'
      : 'transaction confirmed, no diverged event in the RPC response';
  } catch (error) {
    return `transaction confirmed, events could not be read back: ${errorMessage(error)}`;
  }
}

export function expectHealthy(observation: Observation): void {
  if (!observation.value.ok || !observation.last)
    throw new Error('expected a price with three healthy sources');
}

export function expectStale(observation: Observation): void {
  if (observation.readings[0]?.status !== Status.STALE || !observation.value.ok) {
    throw new Error('expected mock-a stale and a price from the other two sources');
  }
}

export function expectDiverged(observation: Observation): void {
  const { last, value } = observation;
  if (last !== null || value.ok) {
    throw new Error('expected the router to return None and the consumer PriceUnavailable');
  }
}
