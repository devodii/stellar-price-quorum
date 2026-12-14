import { createHash } from 'node:crypto';
import {
  Address,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { keyToScVal } from './oracle.js';
import { POLICY_VARIANT, type Policy } from '@price-quorum/types';
import type { ResolvedAsset, ResolvedKey } from './registry.js';
import { FRIENDBOT_URL, NetworkError, SimulationError, sleep, type RpcContext } from './rpc.js';

export const WASM_FILES = {
  mockOracle: 'quorum_mock_oracle.wasm',
  router: 'quorum_router.wasm',
  exampleConsumer: 'quorum_example_consumer.wasm',
} as const;

export class DeployError extends Error {}

export interface TxResult {
  hash: string;
  ledger: number;
  returnValue: xdr.ScVal | undefined;
}

const symbol = (s: string) => xdr.ScVal.scvSymbol(s);

export function scvStruct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const entries = Object.keys(fields)
    .sort()
    .map((k) => new xdr.ScMapEntry({ key: symbol(k), val: fields[k]! }));
  return xdr.ScVal.scvMap(entries);
}

export const scvU32 = (n: number) => xdr.ScVal.scvU32(n);
export const scvU64 = (n: bigint | number) => nativeToScVal(BigInt(n), { type: 'u64' });
export const scvI128 = (n: bigint) => nativeToScVal(n, { type: 'i128' });
export const scvAddress = (a: string) => new Address(a).toScVal();
export const scvBool = (b: boolean) => xdr.ScVal.scvBool(b);

export function policyToScVal(policy: Policy): xdr.ScVal {
  return xdr.ScVal.scvVec([symbol(POLICY_VARIANT[policy])]);
}

export interface RouterSourceInput {
  oracle: string;
  key: ResolvedKey;
  decimals: number;
}

export interface RouterAssetConfigInput {
  sources: RouterSourceInput[];
  minSources: number;
  maxAge: number;
  maxDeviationBps: number;
  policy: Policy;
}

export function assetConfigToScVal(config: RouterAssetConfigInput): xdr.ScVal {
  const sources = config.sources.map((s) =>
    scvStruct({
      oracle: scvAddress(s.oracle),
      asset: keyToScVal(s.key),
      decimals: scvU32(s.decimals),
    }),
  );
  return scvStruct({
    sources: xdr.ScVal.scvVec(sources),
    min_sources: scvU32(config.minSources),
    max_age: scvU64(config.maxAge),
    max_deviation_bps: scvU32(config.maxDeviationBps),
    policy: policyToScVal(config.policy),
  });
}

export function wasmHash(wasm: Uint8Array): Buffer {
  return createHash('sha256').update(wasm).digest();
}

export async function fundWithFriendbot(publicKey: string, url = FRIENDBOT_URL): Promise<void> {
  let last = 'unknown error';
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`${url}?addr=${encodeURIComponent(publicKey)}`);
      if (res.ok) return;
      const body = await res.text();
      if (res.status === 400 && body.includes('createAccountAlreadyExist')) return;
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = (error as Error).message;
    }
    await sleep(1000 * 2 ** i);
  }
  throw new NetworkError(`friendbot ${url} failed: ${last}`);
}

const RETRYABLE_SEND = new Set(['TRY_AGAIN_LATER']);

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function submit(
  ctx: RpcContext,
  signer: Keypair,
  operation: xdr.Operation,
  options: { attempts?: number } = {},
): Promise<TxResult> {
  const attempts = options.attempts ?? 4;
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const account = await ctx.server.getAccount(signer.publicKey());
      const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: ctx.passphrase })
        .addOperation(operation)
        .setTimeout(60)
        .build();
      const sim = await ctx.server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);
      const prepared = rpc.assembleTransaction(tx, sim).build();
      prepared.sign(signer);
      const sent = await ctx.server.sendTransaction(prepared);
      if (sent.status === 'ERROR') {
        throw new DeployError(
          `transaction rejected: ${sent.errorResult ? sent.errorResult.toXDR('base64') : 'no detail'}`,
        );
      }
      if (RETRYABLE_SEND.has(sent.status)) throw new NetworkError(`send returned ${sent.status}`);
      const done = await ctx.server.pollTransaction(sent.hash, { attempts: 30 });
      if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return { hash: sent.hash, ledger: done.ledger, returnValue: done.returnValue };
      }
      if (done.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new DeployError(`transaction ${sent.hash} failed on chain`);
      }
      throw new NetworkError(`transaction ${sent.hash} not confirmed in time`);
    } catch (error) {
      last = error;
      if (error instanceof SimulationError || error instanceof DeployError) break;
      if (i < attempts - 1) await sleep(1000 * 2 ** i);
    }
  }
  throw new DeployError(describeFailure(last));
}

export async function uploadWasm(
  ctx: RpcContext,
  signer: Keypair,
  wasm: Uint8Array,
): Promise<{ hash: Buffer; txHash: string }> {
  const result = await submit(ctx, signer, Operation.uploadContractWasm({ wasm }));
  return { hash: wasmHash(wasm), txHash: result.hash };
}

export async function createContract(
  ctx: RpcContext,
  signer: Keypair,
  hash: Uint8Array,
  constructorArgs: xdr.ScVal[],
): Promise<{ contractId: string; txHash: string }> {
  const result = await submit(
    ctx,
    signer,
    Operation.createCustomContract({
      address: new Address(signer.publicKey()),
      wasmHash: hash,
      constructorArgs,
      salt: Keypair.random().rawPublicKey(),
    }),
  );
  if (!result.returnValue) throw new DeployError('contract creation returned no address');
  return { contractId: Address.fromScVal(result.returnValue).toString(), txHash: result.hash };
}

export async function invoke(
  ctx: RpcContext,
  signer: Keypair,
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<TxResult> {
  return submit(
    ctx,
    signer,
    Operation.invokeContractFunction({ contract: contractId, function: fn, args }),
  );
}

export interface RouterDeployment {
  baseKey: ResolvedKey;
  decimals: number;
  resolution: number;
}

export function routerConstructorArgs(admin: string, d: RouterDeployment): xdr.ScVal[] {
  return [scvAddress(admin), keyToScVal(d.baseKey), scvU32(d.decimals), scvU32(d.resolution)];
}

export function mockConstructorArgs(
  admin: string,
  baseKey: ResolvedKey,
  decimals: number,
  resolution: number,
): xdr.ScVal[] {
  return [scvAddress(admin), keyToScVal(baseKey), scvU32(decimals), scvU32(resolution)];
}

export async function configureRouter(
  ctx: RpcContext,
  signer: Keypair,
  routerId: string,
  assets: ResolvedAsset[],
  decimalsOf: (address: string) => Promise<number>,
): Promise<{ asset: string; txHash: string }[]> {
  const out: { asset: string; txHash: string }[] = [];
  for (const asset of assets) {
    const sources: RouterSourceInput[] = [];
    for (const s of asset.sources) {
      sources.push({ oracle: s.address, key: s.key, decimals: await decimalsOf(s.address) });
    }
    const config: RouterAssetConfigInput = {
      sources,
      minSources: asset.minSources,
      maxAge: asset.maxAge,
      maxDeviationBps: asset.maxDeviationBps,
      policy: asset.policy,
    };
    const result = await invoke(ctx, signer, routerId, 'set_asset', [
      keyToScVal(asset.routerKey),
      assetConfigToScVal(config),
    ]);
    out.push({ asset: asset.symbol, txHash: result.hash });
  }
  return out;
}
