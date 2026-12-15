import type { Keypair, xdr } from '@stellar/stellar-sdk';
import { normalize } from './rules/index.js';
import {
  DEFAULT_BASE_SYMBOL,
  Network,
  type FeedsRegistry,
  type Int128String,
  type MockSetInput,
} from '@stellar-price-quorum/types';
import { ConfigError } from './errors.js';
import { otherKey } from './key.js';
import { readMeta, readSep40 } from './oracle.js';
import { oraclesFor, type RegistrySource } from './registry.js';
import { latestLedgerTime, type RpcContext } from './rpc.js';
import { parseContractId } from './schema.js';
import {
  feedConstructorArgs,
  keyToScVal,
  priceTuple,
  scvBool,
  scvI128,
  scvU64,
  scvVec,
} from './scval.js';
import { createContract, invoke, uploadWasm } from './transaction.js';

const I128_BOUND = 1n << 127n;
const PLAIN_DECIMAL = /^(?<whole>\d+)(?:\.(?<fraction>\d+))?$/;

export interface MockPriceRequest {
  mock: MockSetInput['mock_address'];
  asset: MockSetInput['asset'];
  price: MockSetInput['price'];
  ageSeconds?: MockSetInput['age_seconds'];
}

export interface MockDeployment {
  contractId: string;
  uploadTx: string;
  createTx: string;
}

export interface MirroredPrice {
  asset: string;
  source: string;
  sourcePrice: Int128String;
  price: Int128String;
}

export interface MirrorResult {
  mirrored: MirroredPrice[];
  decimals: number;
  txHash: string;
}

export interface MirrorRequest {
  mock: MockSetInput['mock_address'];
  assets: string[];
}

export function assertTestnet(ctx: RpcContext): void {
  if (ctx.network !== Network.TESTNET) {
    throw new ConfigError(
      `mock oracles only exist on ${Network.TESTNET}, refusing to touch ${ctx.network}`,
    );
  }
}

export function scaleDecimal(input: string, decimals: number): Int128String {
  const { whole, fraction = '' } = PLAIN_DECIMAL.exec(input)?.groups ?? {};
  if (whole === undefined)
    throw new ConfigError(`price "${input}" is not a plain decimal like 0.2513`);
  if (/[^0]/.test(fraction.slice(decimals))) {
    throw new ConfigError(
      `price "${input}" has more decimals than the ${decimals} this oracle keeps`,
    );
  }
  const scaled = BigInt(`${whole}${fraction.slice(0, decimals).padEnd(decimals, '0')}`);
  if (scaled >= I128_BOUND) throw new ConfigError(`price "${input}" does not fit in an i128`);
  return scaled.toString();
}

export function recordTimestamp(now: number, ageSeconds = 0): number {
  if (!Number.isInteger(ageSeconds) || ageSeconds < 0 || ageSeconds > now) {
    throw new ConfigError(
      `age must be a whole number of seconds between 0 and ${now}, got ${ageSeconds}`,
    );
  }
  return now - ageSeconds;
}

export function scaleToMock(price: Int128String, from: number, to: number): Int128String {
  const scaled = normalize({ price, from, to }).price;
  if (scaled === null || BigInt(scaled) <= 0n) {
    throw new ConfigError(`price ${price} cannot be scaled from ${from} to ${to} decimals`);
  }
  return scaled;
}

export function mirrorSource(registry: FeedsRegistry, asset: string): RegistrySource {
  const [first] = oraclesFor(registry, asset, Network.MAINNET);
  if (!first) throw new ConfigError(`no verified USD oracle serves ${asset} on ${Network.MAINNET}`);
  return first;
}

export function setPriceArgs(asset: string, price: Int128String, timestamp: number): xdr.ScVal[] {
  return [keyToScVal(otherKey(asset)), scvI128(price), scvU64(timestamp)];
}

async function mockDecimals(ctx: RpcContext, mock: string): Promise<number> {
  return (await readMeta(ctx, parseContractId(mock, 'mock address'))).decimals;
}

export async function deployMock(
  ctx: RpcContext,
  signer: Keypair,
  wasm: Uint8Array,
  options: { decimals: number; resolution: number },
): Promise<MockDeployment> {
  assertTestnet(ctx);
  const upload = await uploadWasm(ctx, signer, wasm);
  const args = feedConstructorArgs(
    signer.publicKey(),
    otherKey(DEFAULT_BASE_SYMBOL),
    options.decimals,
    options.resolution,
  );
  const created = await createContract(ctx, signer, upload.hash, args);
  return { contractId: created.contractId, uploadTx: upload.txHash, createTx: created.txHash };
}

export async function setMockPrice(
  ctx: RpcContext,
  signer: Keypair,
  request: MockPriceRequest,
): Promise<{ txHash: string }> {
  assertTestnet(ctx);
  const mock = parseContractId(request.mock, 'mock address');
  const price = scaleDecimal(request.price, await mockDecimals(ctx, mock));
  const timestamp = recordTimestamp(await latestLedgerTime(ctx), request.ageSeconds);
  const result = await invoke(
    ctx,
    signer,
    mock,
    'set_price',
    setPriceArgs(request.asset, price, timestamp),
  );
  return { txHash: result.hash };
}

export async function dropMockAsset(
  ctx: RpcContext,
  signer: Keypair,
  request: { mock: string; asset: string },
): Promise<{ txHash: string }> {
  assertTestnet(ctx);
  const mock = parseContractId(request.mock, 'mock address');
  const result = await invoke(ctx, signer, mock, 'remove_asset', [
    keyToScVal(otherKey(request.asset)),
  ]);
  return { txHash: result.hash };
}

export async function setMockBroken(
  ctx: RpcContext,
  signer: Keypair,
  request: { mock: string; broken: boolean },
): Promise<{ txHash: string }> {
  assertTestnet(ctx);
  const mock = parseContractId(request.mock, 'mock address');
  const result = await invoke(ctx, signer, mock, 'set_broken', [scvBool(request.broken)]);
  return { txHash: result.hash };
}

async function readMainnetPrice(
  mainnet: RpcContext,
  registry: FeedsRegistry,
  asset: string,
  mockDecimalsValue: number,
): Promise<MirroredPrice> {
  const source = mirrorSource(registry, asset);
  const { meta, last, errors } = await readSep40(mainnet, source.address, source.key);
  if (!meta || !last) {
    const why = errors.length > 0 ? errors.join('; ') : 'the oracle has no price';
    throw new ConfigError(`${source.label} gave no ${asset} price on ${mainnet.network}: ${why}`);
  }
  return {
    asset,
    source: source.label,
    sourcePrice: last.price,
    price: scaleToMock(last.price, meta.decimals, mockDecimalsValue),
  };
}

export async function mirrorPrices(
  ctx: RpcContext,
  mainnet: RpcContext,
  registry: FeedsRegistry,
  signer: Keypair,
  request: MirrorRequest,
): Promise<MirrorResult> {
  assertTestnet(ctx);
  const mock = parseContractId(request.mock, 'mock address');
  const decimals = await mockDecimals(ctx, mock);
  const mirrored = await Promise.all(
    request.assets.map((asset) => readMainnetPrice(mainnet, registry, asset, decimals)),
  );
  const now = await latestLedgerTime(ctx);
  const updates = mirrored.map((m) => priceTuple(otherKey(m.asset), m.price, now));
  const result = await invoke(ctx, signer, mock, 'set_prices', [scvVec(updates)]);
  return { mirrored, decimals, txHash: result.hash };
}
