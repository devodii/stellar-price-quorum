import { createHash } from 'node:crypto';
import { Address, Keypair, Operation, rpc, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { DeployError, errorMessage, NetworkError, SimulationError } from './errors.js';
import { withRetry, type RpcContext } from './rpc.js';

const TRANSACTION_FEE = '100';
const TRANSACTION_TIMEOUT_SECONDS = 60;
const CONFIRMATION_ATTEMPTS = 30;
const SUBMIT_ATTEMPTS = 4;
const SEND_RETRY_STATUS = 'TRY_AGAIN_LATER';

export interface TxResult {
  hash: string;
  ledger: number;
  returnValue: xdr.ScVal | undefined;
}

export function wasmHash(wasm: Uint8Array): Buffer {
  return createHash('sha256').update(wasm).digest();
}

async function loadAccount(ctx: RpcContext, publicKey: string) {
  try {
    return await ctx.server.getAccount(publicKey);
  } catch (error) {
    throw new NetworkError(
      `${ctx.url}: could not load account ${publicKey}: ${errorMessage(error)}`,
    );
  }
}

async function sendOnce(
  ctx: RpcContext,
  signer: Keypair,
  operation: xdr.Operation,
): Promise<TxResult> {
  const account = await loadAccount(ctx, signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: TRANSACTION_FEE,
    networkPassphrase: ctx.passphrase,
  })
    .addOperation(operation)
    .setTimeout(TRANSACTION_TIMEOUT_SECONDS)
    .build();
  const simulation = await ctx.server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulation)) throw new SimulationError(simulation.error);
  const prepared = rpc.assembleTransaction(tx, simulation).build();
  prepared.sign(signer);
  const sent = await ctx.server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    const detail = sent.errorResult ? sent.errorResult.toXDR('base64') : 'no detail';
    throw new DeployError(`transaction rejected: ${detail}`);
  }
  if (sent.status === SEND_RETRY_STATUS) throw new NetworkError(`send returned ${sent.status}`);
  const done = await ctx.server.pollTransaction(sent.hash, { attempts: CONFIRMATION_ATTEMPTS });
  if (done.status === rpc.Api.GetTransactionStatus.FAILED) {
    throw new DeployError(`transaction ${sent.hash} failed on chain`);
  }
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new NetworkError(`transaction ${sent.hash} not confirmed in time`);
  }
  return { hash: sent.hash, ledger: done.ledger, returnValue: done.returnValue };
}

export async function submit(
  ctx: RpcContext,
  signer: Keypair,
  operation: xdr.Operation,
  options: { attempts?: number } = {},
): Promise<TxResult> {
  try {
    return await withRetry(() => sendOnce(ctx, signer, operation), {
      attempts: options.attempts ?? SUBMIT_ATTEMPTS,
      baseDelayMs: 1000,
      isRetryable: (error) => !(error instanceof SimulationError || error instanceof DeployError),
    });
  } catch (error) {
    throw error instanceof DeployError ? error : new DeployError(errorMessage(error));
  }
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
