import {
  deployMock,
  DEFAULT_RPC,
  dropMockAsset,
  formatPrice,
  getServer,
  loadRegistry,
  mirrorPrices,
  setMockBroken,
  setMockPrice,
  signerFromEnv,
  type MirrorResult,
  type MockDeployment,
  type RpcContext,
} from '@stellar-price-quorum/core';
import { Network } from '@stellar-price-quorum/types';
import type { Keypair } from '@stellar/stellar-sdk';
import { loadWasm, WASM_FILES } from '../artifacts.js';
import { CliError, EXIT_OK } from '../errors.js';
import { ensureFunded } from '../funding.js';
import { parseWholeNumber, requireTestnet, rpcFor, type GlobalOptions } from '../options.js';
import { table } from '../render.js';

const MAX_DECIMALS = 38;
const MAINNET_RPC_VARIABLE = 'QUORUM_MAINNET_RPC_URL';
const BREAK_STATES = { on: true, off: false } as const;
const DISPLAY_DIGITS = 8;

export interface MockDeployOptions {
  decimals: string;
  resolution: string;
  fund?: boolean;
}

export interface MockSetOptions {
  mock: string;
  age?: string;
}

export interface MockTargetOptions {
  mock: string;
}

interface MockSession {
  ctx: RpcContext;
  signer: Keypair;
}

function openSession(global: GlobalOptions): MockSession {
  requireTestnet(global);
  return { ctx: rpcFor(Network.TESTNET, global), signer: signerFromEnv() };
}

function print(global: GlobalOptions, json: unknown, text: string): void {
  console.log(global.json ? JSON.stringify(json, null, 2) : text);
}

export function describeDeployment(deployment: MockDeployment, decimals: number): string {
  return [
    `deployed mock oracle ${deployment.contractId} (${decimals} decimals)`,
    `  wasm upload tx ${deployment.uploadTx}`,
    `  creation tx    ${deployment.createTx}`,
  ].join('\n');
}

export function describeMirror({ mirrored, decimals, txHash }: MirrorResult, mock: string): string {
  const rows = [
    ['asset', 'source', 'source price', 'mock price'],
    ...mirrored.map((m) => [
      m.asset,
      m.source,
      m.sourcePrice,
      formatPrice(m.price, decimals, DISPLAY_DIGITS),
    ]),
  ];
  return [
    `mirrored ${mirrored.length} prices into ${mock}, tx ${txHash}`,
    ...table(rows).map((l) => `  ${l}`),
  ].join('\n');
}

export function parseBreakState(state: string | undefined): boolean {
  const key = state ?? 'on';
  if (key !== 'on' && key !== 'off') throw new CliError(`state must be on or off, got "${key}"`);
  return BREAK_STATES[key];
}

export async function runMockDeploy(
  options: MockDeployOptions,
  global: GlobalOptions,
): Promise<number> {
  const decimals = parseWholeNumber(options.decimals, '--decimals', 0, MAX_DECIMALS);
  const resolution = parseWholeNumber(options.resolution, '--resolution', 1);
  const { ctx, signer } = openSession(global);
  await ensureFunded(ctx, signer, options.fund === true);
  const deployment = await deployMock(ctx, signer, loadWasm(WASM_FILES.mockOracle), {
    decimals,
    resolution,
  });
  print(global, { ...deployment, decimals, resolution }, describeDeployment(deployment, decimals));
  return EXIT_OK;
}

export async function runMockSet(
  asset: string,
  price: string,
  options: MockSetOptions,
  global: GlobalOptions,
): Promise<number> {
  const ageSeconds =
    options.age === undefined ? undefined : parseWholeNumber(options.age, '--age', 0);
  const { ctx, signer } = openSession(global);
  const { txHash } = await setMockPrice(ctx, signer, {
    mock: options.mock,
    asset,
    price,
    ageSeconds,
  });
  const age = ageSeconds ? `, ${ageSeconds}s old` : '';
  print(
    global,
    { asset, price, ageSeconds: ageSeconds ?? 0, txHash },
    `set ${asset} to ${price}${age}, tx ${txHash}`,
  );
  return EXIT_OK;
}

export async function runMockDrop(
  asset: string,
  options: MockTargetOptions,
  global: GlobalOptions,
): Promise<number> {
  const { ctx, signer } = openSession(global);
  const { txHash } = await dropMockAsset(ctx, signer, { mock: options.mock, asset });
  print(global, { asset, txHash }, `dropped ${asset}, lastprice now returns None, tx ${txHash}`);
  return EXIT_OK;
}

export async function runMockBreak(
  state: string | undefined,
  options: MockTargetOptions,
  global: GlobalOptions,
): Promise<number> {
  const broken = parseBreakState(state);
  const { ctx, signer } = openSession(global);
  const { txHash } = await setMockBroken(ctx, signer, { mock: options.mock, broken });
  print(
    global,
    { broken, txHash },
    `broken mode ${broken ? 'on, every read now traps' : 'off'}, tx ${txHash}`,
  );
  return EXIT_OK;
}

export async function runMockMirror(
  assets: string[],
  options: MockTargetOptions,
  global: GlobalOptions,
): Promise<number> {
  const { ctx, signer } = openSession(global);
  const mainnetUrl = process.env[MAINNET_RPC_VARIABLE] || DEFAULT_RPC[Network.MAINNET];
  const mainnet = getServer(Network.MAINNET, { url: mainnetUrl });
  const result = await mirrorPrices(ctx, mainnet, loadRegistry(), signer, {
    mock: options.mock,
    assets,
  });
  print(global, result, describeMirror(result, options.mock));
  return EXIT_OK;
}
